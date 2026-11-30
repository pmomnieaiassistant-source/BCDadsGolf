// Supabase Edge Function: the AI assistant for ideas.
// Secrets it needs (set by the deploy workflow, never in the repo): ANTHROPIC_API_KEY.
// Supabase supplies SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY itself.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handle } from './handler.ts';
import type { Deps } from './handler.ts';
import type { Bundle } from './logic.ts';
import { BLUEPRINT_URL, makeBlueprintLoader } from './blueprint.ts';
const SCAN_SAMPLE_URL = BLUEPRINT_URL.replace('BLUEPRINT.md', 'selftest-scorecard.png');
import { makeClaude } from './claude.ts';
import { holeNumbersInPlay } from './notes.ts';

const env = (k: string, d = ''): string => Deno.env.get(k) ?? d;
const num = (k: string, d: number): number => { const n = Number(env(k)); return Number.isFinite(n) && n > 0 ? n : d; };

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
const MODEL = env('AI_MODEL', 'claude-haiku-5-5'); // Haiku is the proven default; try Sonnet with the self-test's model option first
const loadBlueprint = makeBlueprintLoader((url, init) => fetch(url, init), () => Date.now());
// The advisor: a stronger model the main one may consult once for strategic direction. 'off' (or empty) turns it off.
const ADVISOR_RAW = env('AI_ADVISOR', 'claude-opus-5-5').trim();
const ADVISOR: string | null = ['', 'off', 'none'].includes(ADVISOR_RAW.toLowerCase()) ? null : ADVISOR_RAW;
// Brainstorm may search the web for inspiration. AI_WEB_SEARCH=off turns it off.
// Scorecards are read by a stronger model than the idea assistant (better at reading photos). AI_SCAN_MODEL overrides it.
const SCAN_MODEL = env('AI_SCAN_MODEL', 'claude-sonnet-5-5').trim();
const WEB_SEARCH = env('AI_WEB_SEARCH', 'on').trim().toLowerCase() !== 'off';
const claude = makeClaude({ apiKey: () => env('ANTHROPIC_API_KEY'), model: MODEL, advisor: ADVISOR, fetchFn: (url, init) => fetch(url, init) });

const deps: Deps = {
  limits: { cooldownSec: num('AI_COOLDOWN_SEC', 90), memberHourly: num('AI_MEMBER_HOURLY', 30), dailyCap: num('AI_DAILY_CAP', 300) },
  now: () => new Date(),
  loadBlueprint,
  agentKey: env('AGENT_KEY'),
  model: MODEL,
  advisor: ADVISOR,
  webSearch: WEB_SEARCH,
  scanModel: SCAN_MODEL,
  // The self-test's made-up scorecard, a public file in the repo (no member data). Plain GET, like the blueprint.
  async loadScanSample() {
    const res = await fetch(SCAN_SAMPLE_URL, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { data: btoa(bin), mediaType: 'image/png' };
  },
  log: (event, data) => console.log(JSON.stringify({ fn: 'ai-assist', event, ...data })),

  async getUserId(token) {
    const { data, error } = await db.auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  },

  async getMember(userId) {
    const { data } = await db.from('members').select('is_admin').eq('id', userId).maybeSingle();
    return data ? { isAdmin: !!data.is_admin } : null;
  },

  async loadBundle(ideaId): Promise<Bundle | null> {
    const { data: idea } = await db.from('ideas')
      .select('id,title,body,status,summary,open_questions,answered_qa,spec,ai_updated_at,ready_by,author_id,author:members!author_id(name)')
      .eq('id', ideaId).maybeSingle();
    if (!idea) return null;
    const { data: comments } = await db.from('comments')
      .select('id,parent_id,is_ai,kind,body,author_id,created_at,author:members!author_id(name)')
      .eq('idea_id', ideaId).order('created_at', { ascending: true }).limit(200);
    const { data: polls } = await db.from('polls')
      .select('question,poll_options(id,label),poll_votes(option_id,voter_id)')
      .eq('idea_id', ideaId).order('created_at', { ascending: true });
    const { data: others } = await db.from('ideas').select('title,status').neq('id', ideaId).is('archived_at', null).order('created_at', { ascending: false }).limit(40);
    // deno-lint-ignore no-explicit-any
    const nameOf = (a: any) => (Array.isArray(a) ? a[0]?.name : a?.name) || '';
    return {
      idea: { ...idea, author_name: nameOf(idea.author) },
      board: (others || []).map((o: { title: string; status: string }) => ({ title: o.title, status: o.status })),
      // deno-lint-ignore no-explicit-any
      comments: (comments || []).map((c: any) => ({ ...c, author_name: nameOf(c.author) })),
      // deno-lint-ignore no-explicit-any
      polls: (polls || []).map((p: any) => ({
        question: p.question,
        // deno-lint-ignore no-explicit-any
        options: (p.poll_options || []).map((o: any) => ({ label: o.label, votes: (p.poll_votes || []).filter((v: any) => v.option_id === o.id).length })),
        // deno-lint-ignore no-explicit-any
        voters: (p.poll_votes || []).map((v: any) => v.voter_id),
      })),
    };
  },

  async latestHumanCommentAt(ideaId) {
    const { data } = await db.from('comments').select('created_at').eq('idea_id', ideaId).eq('is_ai', false)
      .order('created_at', { ascending: false }).limit(1);
    return data && data[0] ? data[0].created_at : null;
  },

  async usage(ideaId, memberId, sinceHour, sinceDay) {
    const last = ideaId ? await db.from('ai_runs').select('created_at').eq('idea_id', ideaId).order('created_at', { ascending: false }).limit(1) : { data: null };
    const hour = await db.from('ai_runs').select('id', { count: 'exact', head: true }).eq('member_id', memberId).gte('created_at', sinceHour);
    const day = await db.from('ai_runs').select('id', { count: 'exact', head: true }).gte('created_at', sinceDay);
    // Brainstorm runs have no idea; they count toward the same limits and have their own, smaller hourly limit.
    // Brainstorms and scans have their own, smaller limits. Older brainstorm runs (from before runs had a kind) have no idea and no kind.
    const kindHour = (q: any) => q.eq('member_id', memberId).gte('created_at', sinceHour);
    const bHour = await kindHour(db.from('ai_runs').select('id', { count: 'exact', head: true }).or('kind.eq.brainstorm,and(kind.is.null,idea_id.is.null)'));
    const bLast = await db.from('ai_runs').select('created_at').eq('member_id', memberId).or('kind.eq.brainstorm,and(kind.is.null,idea_id.is.null)').order('created_at', { ascending: false }).limit(1);
    const sHour = await kindHour(db.from('ai_runs').select('id', { count: 'exact', head: true }).eq('kind', 'scan'));
    const sLast = await db.from('ai_runs').select('created_at').eq('member_id', memberId).eq('kind', 'scan').order('created_at', { ascending: false }).limit(1);
    const cHour = await kindHour(db.from('ai_runs').select('id', { count: 'exact', head: true }).eq('kind', 'notes'));
    const cLast = await db.from('ai_runs').select('created_at').eq('member_id', memberId).eq('kind', 'notes').order('created_at', { ascending: false }).limit(1);
    const first = (r: any) => (r.data && r.data[0] ? r.data[0].created_at : null);
    return { notesHour: cHour.count || 0, notesLast: first(cLast), ideaLast: first(last), memberHour: hour.count || 0, dayTotal: day.count || 0, brainstormHour: bHour.count || 0, brainstormLast: first(bLast), scanHour: sHour.count || 0, scanLast: first(sLast) };
  },

  // Notes: the round's holes and this member's own entries (only for a player in the round), and saving the private note.
  async loadNotesContext(userId, roundId) {
    const { data: rp } = await db.from('round_players').select('member_id').eq('round_id', roundId).eq('member_id', userId).maybeSingle();
    if (!rp) return null;
    const { data: round } = await db.from('rounds').select('id,status,holes_played,start_hole,course_id,tee_id,hole_pars,hole_si,course:courses(name),tee:tees(name)').eq('id', roundId).maybeSingle();
    if (!round) return null;
    const [h, y, sc] = await Promise.all([
      db.from('holes').select('number,par,stroke_index').eq('course_id', round.course_id).order('number'),
      db.from('hole_yards').select('number,yards').eq('tee_id', round.tee_id),
      db.from('hole_scores').select('hole_number,strokes,putts,tee_result,penalties,gir_override').eq('round_id', roundId).eq('member_id', userId),
    ]);
    const inPlay = holeNumbersInPlay(round.holes_played, round.start_hole);
    // deno-lint-ignore no-explicit-any
    const yards = new Map<number, number>((y.data || []).map((r: any) => [r.number, r.yards]));
    // deno-lint-ignore no-explicit-any
    const nameOf = (a: any) => (Array.isArray(a) ? a[0]?.name : a?.name) || '';
    const mine: Record<number, { strokes: number | null; putts: number | null; tee_result: string | null; penalties: number | null; gir_override: boolean | null }> = {};
    // deno-lint-ignore no-explicit-any
    for (const r of (sc.data || []) as any[]) mine[r.hole_number] = { strokes: r.strokes, putts: r.putts, tee_result: r.tee_result, penalties: r.penalties, gir_override: r.gir_override };
    return {
      course_name: nameOf(round.course), tee_name: nameOf(round.tee), status: round.status,
      // deno-lint-ignore no-explicit-any
      holes: ((h.data || []) as any[]).filter((r) => inPlay.includes(r.number)).sort((a, b) => inPlay.indexOf(a.number) - inPlay.indexOf(b.number))
        .map((r) => ({ number: r.number, par: Number(round.hole_pars?.[r.number] ?? r.par), stroke_index: Number(round.hole_si?.[r.number] ?? r.stroke_index), yards: yards.get(r.number) ?? null })), // this round's own pars (a 4/5, or a hole playing differently today)
      mine,
    };
  },

  async saveNote(row) {
    const { data, error } = await db.from('round_notes').insert(row).select('id').single();
    if (error) throw error;
    return data ? data.id : null;
  },

  async recordRun(row) {
    const { data } = await db.from('ai_runs').insert(row).select('id').single();
    return data ? data.id : null;
  },

  async finishRun(runId, ok, inputTokens, outputTokens) {
    if (!runId) return;
    await db.from('ai_runs').update({ ok, input_tokens: inputTokens, output_tokens: outputTokens }).eq('id', runId);
  },

  callClaude: (system, user, tool, model, advisor, opts) => claude(system, user, tool, model, advisor, opts),

  async loadBoard() {
    const { data } = await db.from('ideas').select('title,status,summary').is('archived_at', null).order('created_at', { ascending: false }).limit(60);
    return (data || []).map((o: { title: string; status: string; summary: string | null }) => ({ title: o.title, status: o.status, summary: o.summary }));
  },

  async loadFeatures() {
    const { data } = await db.from('features').select('name,description,version').order('created_at', { ascending: false }).limit(40);
    return (data || []).map((f: { name: string; description: string; version: string | null }) => ({ name: f.name, description: f.description, version: f.version }));
  },

  // A scorecard photo from the photos bucket (the handler has already checked it is the caller's own).
  async loadPhoto(path) {
    const { data, error } = await db.storage.from('photos').download(path);
    if (error || !data) return null;
    const buf = new Uint8Array(await data.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { data: btoa(bin), mediaType: data.type || 'image/jpeg', bytes: buf.length };
  },

  async save(ideaId, plan) {
    // Comments first, then the idea's update, so the "last updated" time is after the questions it asked.
    if (plan.newComments.length) {
      const { error } = await db.from('comments').insert(plan.newComments);
      if (error) throw error;
    }
    const { error } = await db.from('ideas').update(plan.ideaPatch).eq('id', ideaId);
    if (error) throw error;
  },
};

Deno.serve((req) => handle(req, deps));
