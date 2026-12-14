// ServerBackend: the shared database is the record (spec §18). Every change is first checked and applied to the
// copy on this phone (so the golfer sees it at once and a wrong tap is refused at once), then queued in the outbox
// and sent in order. With no signal the queue waits; a change the server refuses is set aside with its reason,
// never dropped silently. Resending is safe: every function on the server ignores a request id it has seen.
import { formatById } from '../domain/games/registry';
import { startRound as buildRound, RoundError, type Round, type RoundDraft } from '../domain/round/round';
import type { Course, Me, NewCourseCard, PressBackend, RoundCommand, RoundListItem, SyncState } from './backend';
import type { ImportDraft, ImportedRound, IndexEntry } from '../domain/history/history';
import { upsertNote, type JournalNote } from '../domain/journal/journal';
import type { CourseGeometryView } from '../domain/courses/rangefinder';
import { feedItem, orderFeed, type FeedItem } from '../domain/feed/feed';
import type { KV } from './kv';
import type { PastRound } from '../domain/ghost/ghost';
import { applyCommand } from './local';
import { Outbox, type Queued, type SendResult } from './outbox';
import { RpcError, type Rpc } from './rpc';
import type { GuestLinks } from './guest';
import type { LiveStarter } from './live';

export type SyncCommand = RoundCommand | { type: 'start'; requestId: string; draft: RoundDraft } | { type: 'note'; requestId: string; note: JournalNote };

const SCORE_FIELDS = ['gross', 'putts', 'penalties', 'bunkerShots', 'teeDirection', 'teeOutcome'] as const;

export class ServerBackend implements PressBackend {
  readonly outbox: Outbox<SyncCommand>;
  private listeners = new Map<string, Set<(r: Round) => void>>();
  private chain: Promise<unknown> = Promise.resolve();
  private profile: Me | null = null;

  constructor(private rpc: Rpc, private kv: KV, private opts: { pollMs?: number; now?: () => string; live?: LiveStarter; livePollMs?: number } = {}) {
    this.outbox = new Outbox<SyncCommand>(kv, 'sync:');
  }

  private now() { return this.opts.now?.() ?? new Date().toISOString(); }
  private serial<T>(f: () => Promise<T>): Promise<T> {
    const next = this.chain.then(f, f);
    this.chain = next.catch(() => undefined);
    return next;
  }
  /** Read from the server, falling back to the last copy on this phone when there is no signal. */
  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    try {
      const v = await load();
      await this.kv.set(key, JSON.stringify(v));
      return v;
    } catch (e) {
      const raw = e instanceof RpcError && e.retry ? await this.kv.get(key) : null;
      if (raw) return JSON.parse(raw) as T;
      throw e;
    }
  }

  async me(): Promise<Me> {
    if (this.profile) return this.profile;
    const p = await this.cached('me', () => this.rpc.call<Me>('my_profile'));
    this.profile = { id: p.id, name: p.name, index: p.index == null ? null : Number(p.index), role: p.role };
    return this.profile;
  }

  async saveMe(p: Partial<Pick<Me, 'name' | 'index'>>) {
    if (p.name !== undefined) await this.rpc.call('set_display_name', { p_name: p.name });
    if (p.index !== undefined && p.index !== null) await this.rpc.call('set_my_index', { p_index: p.index });
    this.profile = null;
    return this.me();
  }

  async members(): Promise<Me[]> {
    const ms = await this.cached('members', () => this.rpc.call<Me[]>('club_members'));
    return ms.map((m) => ({ ...m, index: m.index == null ? null : Number(m.index) }));
  }

  async ghostPool(): Promise<PastRound[]> {
    const rs = await this.rpc.call<PastRound[]>('ghost_rounds_all');
    return rs.map((r) => ({
      ...r, playDate: String(r.playDate).slice(0, 10), indexAtPlay: r.indexAtPlay == null ? null : Number(r.indexAtPlay), statsCoverage: Number(r.statsCoverage),
      tee: r.tee ? { ...r.tee, rating: Number(r.tee.rating), slope: Number(r.tee.slope), par: Number(r.tee.par) } : null,
    }));
  }

  async courses(): Promise<Course[]> {
    const cs = await this.cached('courses', () => this.rpc.call<Course[]>('course_library'));
    return cs.map((c) => ({ ...c, tees: c.tees.map((t) => ({ ...t, tee: { ...t.tee, rating: Number(t.tee.rating), slope: Number(t.tee.slope), par: Number(t.tee.par) } })) }));
  }

  async rounds(): Promise<RoundListItem[]> {
    type Row = { id: string; course_name: string; tee_name: string | null; play_date: string; status: Round['status']; players: string[]; holes: number; scored: number };
    const rows = await this.cached('rounds', () => this.rpc.call<Row[]>('my_rounds', { p_limit: 100 }));
    const list: RoundListItem[] = rows.map((r) => ({ id: r.id, courseName: r.course_name, teeName: r.tee_name, playDate: String(r.play_date).slice(0, 10), status: r.status, players: r.players, holes: r.holes, scored: r.scored }));
    // Rounds started with no signal are not on the server yet; show them too.
    for (const q of await this.outbox.pending()) {
      if (q.command.type !== 'start' || list.some((x) => x.id === q.roundId)) continue;
      const r = await this.local(q.roundId);
      if (r) list.unshift({ id: r.id, courseName: r.layout.courseName, teeName: r.layout.tee?.name ?? null, playDate: r.playDate, status: r.status, players: r.participants.map((p) => p.name), holes: r.holes.length, scored: 0 });
    }
    return list;
  }

  private async local(id: string) { const raw = await this.kv.get(`round:${id}`); return raw ? (JSON.parse(raw) as Round) : null; }
  private async keep(r: Round) { await this.kv.set(`round:${r.id}`, JSON.stringify(r)); this.emit(r); }

  async round(id: string): Promise<Round | null> {
    const waiting = (await this.outbox.pending()).some((q) => q.roundId === id);
    if (waiting) return this.local(id); // the phone's copy includes changes the server has not seen yet
    try {
      const r = await this.rpc.call<Round>('round_state', { p_round: id });
      await this.kv.set(`round:${id}`, JSON.stringify(r));
      return r;
    } catch (e) {
      if (e instanceof RpcError && e.retry) return this.local(id);
      if (e instanceof RpcError && e.code === 'invalid') return null;
      throw e;
    }
  }

  startRound(d: RoundDraft) {
    return this.serial(async () => {
      const existing = await this.local(d.id);
      if (existing) return existing;
      const me = await this.me();
      if (d.createdBy !== me.id) throw new RoundError('forbidden', 'You can only start your own rounds.');
      const r = buildRound(d); // the same checks as the server, so a bad setup is refused here first
      await this.keep(r);
      await this.outbox.enqueue(d.id, { type: 'start', requestId: d.id, draft: d }, this.now());
      await this.flushNow();
      return (await this.local(d.id))!;
    });
  }

  command(roundId: string, c: RoundCommand) {
    return this.serial(async () => {
      // Start from the latest card (another phone may have changed it); with changes waiting or no signal, the phone's copy.
      const r = await this.round(roundId);
      if (!r) throw new RoundError('missing', 'That round is not on this phone.');
      const me = await this.me();
      const next = applyCommand(r, me.id, c); // refuses a wrong tap at once, with the same words as the server
      if (next === r) return r;
      await this.keep(next);
      // Send what the rules produced (for example the checked game settings), not the raw tap. A score carries what
      // this phone saw before, so the server can tell a change made on top of another phone's newer score.
      const sent: RoundCommand = c.type === 'addGame' ? { ...c, settings: next.games.find((g) => g.id === c.gameId)!.settings }
        : c.type === 'score' ? { ...c, before: beforeOf(r, c) } : c;
      await this.outbox.enqueue(roundId, sent, this.now());
      await this.flushNow();
      return (await this.local(roundId))!;
    });
  }

  /** Needs a signal: the library is shared, so a card is checked by the server before anyone can play it. */
  async addCourse(c: NewCourseCard): Promise<Course> {
    const res = await this.rpc.call<{ courseId: string }>('save_course_card', { p_course: c.courseId ?? null, p_name: c.name, p_place: c.place, p_tee: c.teeName, p_holes: c.holes, p_rating: c.rating, p_slope: c.slope });
    const found = (await this.courses()).find((x) => x.id === res.courseId);
    if (!found) throw new RpcError('server', 'The course was saved but could not be read back. Try again in a moment.', true);
    return found;
  }

  async imports(): Promise<ImportedRound[]> {
    const xs = await this.cached('imports', () => this.rpc.call<ImportedRound[]>('my_imports'));
    return xs.map((x) => ({ ...x, playDate: String(x.playDate).slice(0, 10), indexAtPlay: x.indexAtPlay == null ? null : Number(x.indexAtPlay) }));
  }
  async saveImport(d: ImportDraft): Promise<ImportedRound> {
    const { holes: _ignored, ...rest } = d; // the server copies the card from the library itself
    void _ignored;
    const x = await this.rpc.call<ImportedRound>('save_import', { p: rest });
    return { ...x, playDate: String(x.playDate).slice(0, 10), indexAtPlay: x.indexAtPlay == null ? null : Number(x.indexAtPlay) };
  }
  async removeImport(id: string) { await this.rpc.call('remove_import', { p_id: id }); }

  async indexHistory(): Promise<IndexEntry[]> {
    const xs = await this.cached('hcp', () => this.rpc.call<IndexEntry[]>('my_index_history'));
    return xs.map((x) => ({ ...x, index: Number(x.index), effectiveOn: String(x.effectiveOn).slice(0, 10) }));
  }

  async feed(): Promise<FeedItem[]> {
    const xs = await this.rpc.call<Array<{ updatedAt: string; round: Round }>>('club_feed', { p_limit: 30 });
    return orderFeed(xs.map((x) => feedItem(x.round, x.updatedAt)).filter((x) => x !== null));
  }

  /** Notes are written on the course, often with no signal: kept on the phone and sent with the round's other changes. */
  /** Accepted greens only ('waiting' proposals are left behind). Switched off, not found or never loaded: null. */
  async greens(courseId: string): Promise<CourseGeometryView | null> {
    try {
      return await this.cached(`greens:${courseId}`, async () => {
        const v = await this.rpc.call<CourseGeometryView>('course_geometry_view', { p_course: courseId });
        return { courseId: v.courseId, holes: v.holes.map((h) => ({ hole: h.hole, body: h.body })) };
      });
    } catch { return null; }
  }
  async journal(roundId: string): Promise<JournalNote[]> {
    const key = `journal:${roundId}`;
    if ((await this.outbox.pending()).some((q) => q.roundId === roundId && q.command.type === 'note')) return JSON.parse((await this.kv.get(key)) ?? '[]') as JournalNote[];
    return this.cached(key, () => this.rpc.call<JournalNote[]>('my_journal', { p_round: roundId }));
  }
  saveNote(n: JournalNote) {
    return this.serial(async () => {
      const key = `journal:${n.roundId}`;
      const next = upsertNote(JSON.parse((await this.kv.get(key)) ?? '[]') as JournalNote[], n);
      await this.kv.set(key, JSON.stringify(next));
      await this.outbox.enqueue(n.roundId, { type: 'note', requestId: `note:${n.id}:${n.updatedAt}`, note: n }, this.now());
      await this.flushNow();
      return next;
    });
  }

  /** Send everything waiting, in order. Call when the app comes back online or to the front. */
  sync() { return this.serial(() => this.flushNow()); }

  async syncState(): Promise<SyncState> {
    return {
      pending: (await this.outbox.pending()).length,
      rejected: (await this.outbox.rejected()).map((x) => ({
        seq: x.seq, roundId: x.roundId, code: x.code, reason: x.reason,
        ...(x.command.type === 'score' ? { holeId: x.command.holeId, participantId: x.command.participantId, mine: x.command.patch.gross ?? null } : {}),
      })),
    };
  }

  /** Settle a refused change. "mine": send it again on top of the card as it is now; "theirs": let it go. */
  resolve(seq: number, keep: 'mine' | 'theirs') {
    return this.serial(async () => {
      const x = (await this.outbox.rejected()).find((q) => q.seq === seq);
      if (!x) return;
      await this.outbox.dismiss(seq);
      if (keep === 'theirs' || x.command.type !== 'score') {
        try { await this.keep(await this.rpc.call<Round>('round_state', { p_round: x.roundId })); } catch { /* no signal: the copy refreshes later */ }
        return;
      }
      const c = x.command;
      const card = await this.rpc.call<Round>('round_state', { p_round: x.roundId }); // needs a signal: the choice is made against the card
      const again = { ...c, requestId: `${c.requestId.slice(0, 60)}:keep:${seq}`, before: beforeOf(card, c) };
      await this.keep(applyCommand(card, (await this.me()).id, { ...again, before: undefined }));
      await this.outbox.enqueue(x.roundId, again, this.now());
      await this.flushNow();
    });
  }

  /**
   * Sign-out: remove everything this phone remembers for the account (profile, club, courses, rounds, notes), except
   * changes not yet sent and the rounds they belong to, so nothing typed on the course is lost. They are sent the
   * next time this account signs in on this phone. Returns how many changes were kept.
   */
  forget() {
    return this.serial(async () => {
      const waiting = [...(await this.outbox.pending()), ...(await this.outbox.rejected())];
      const keepRounds = new Set(waiting.map((q) => q.roundId));
      for (const k of await this.kv.keys('')) {
        if (k.startsWith('sync:')) continue;
        const id = /^(?:round|journal):(.+)$/.exec(k)?.[1];
        if (id && keepRounds.has(id)) continue;
        await this.kv.del(k);
      }
      this.profile = null;
      return { kept: waiting.length };
    });
  }

  private async flushNow() {
    const touched = new Set((await this.outbox.pending()).map((q) => q.roundId));
    const res = await this.outbox.flush((q) => this.send(q));
    // Once a round has nothing waiting, the server's copy is the truth (it includes everyone else's changes).
    const still = new Set((await this.outbox.pending()).map((q) => q.roundId));
    for (const id of touched) {
      if (still.has(id)) continue;
      try { const r = await this.rpc.call<Round>('round_state', { p_round: id }); await this.keep(r); } catch { /* keep the local copy */ }
    }
    return res;
  }

  private async send(q: Queued<SyncCommand>): Promise<SendResult> {
    try {
      await this.rpc.call(...toCall(q.roundId, q.command));
      return { ok: true };
    } catch (e) {
      if (e instanceof RpcError) return { ok: false, retry: e.retry, code: e.code, reason: e.message };
      throw e;
    }
  }

  watch(roundId: string, cb: (r: Round) => void) {
    const set = this.listeners.get(roundId) ?? new Set();
    set.add(cb); this.listeners.set(roundId, set);
    // Other phones in the round: a live ping from the server says "newer version", and a slower check every few seconds
    // stays as the safety net (with no live connection it is the only way, as before).
    let last = -1, busy = false, again = false, liveOn = false;
    const check = async () => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        do {
          again = false;
          if ((await this.outbox.pending()).some((x) => x.roundId === roundId)) { void this.sync(); continue; }
          try {
            const r = await this.rpc.call<Round>('round_state', { p_round: roundId });
            if (r.revision !== last) { last = r.revision; const mine = await this.local(roundId); if (!mine || mine.revision !== r.revision || JSON.stringify(mine.scores) !== JSON.stringify(r.scores)) await this.keep(r); }
          } catch { /* no signal: try again next tick */ }
        } while (again);
      } finally { busy = false; }
    };
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const stopLive = this.opts.live?.(roundId, () => { if (visible()) void check(); }, (c) => { liveOn = c; });
    let lastCheck = 0;
    const timer = setInterval(() => {
      if (!visible()) return;
      const every = liveOn ? (this.opts.livePollMs ?? 20000) : (this.opts.pollMs ?? 5000);
      if (Date.now() - lastCheck < every - 50) return;
      lastCheck = Date.now(); void check();
    }, Math.min(this.opts.pollMs ?? 5000, 1000));
    return () => { set.delete(cb); clearInterval(timer); stopLive?.(); };
  }

  private emit(r: Round) { this.listeners.get(r.id)?.forEach((f) => f(r)); }

  guestLinks(roundId: string) { return this.rpc.call<GuestLinks>('guest_link_list', { p_round: roundId }); }
  makeGuestLink(roundId: string, pid: string) { return this.rpc.call<string>('guest_link_create', { p_round: roundId, p_pid: pid }); }
  async stopGuestLink(roundId: string, pid: string) { await this.rpc.call('guest_link_stop', { p_round: roundId, p_pid: pid }); }
}

/** The database function and named arguments for one queued change. */
export function toCall(roundId: string, c: SyncCommand): [string, Record<string, unknown>] {
  switch (c.type) {
    case 'start': {
      const d = c.draft;
      return ['start_round', { p: {
        id: d.id, layout_id: d.layout.layoutId, scope: d.scope, par_choices: d.parChoices ?? {}, play_date: d.playDate, time_zone: d.timeZone, visibility: d.visibility ?? 'private',
        players: d.players.map((p) => p.kind === 'member' ? { pid: p.id, kind: 'member', member_id: p.memberId }
          : p.kind === 'guest' ? { pid: p.id, kind: 'guest', name: p.name, index: p.index }
          : p.ghost?.sim ? { pid: p.id, kind: 'ghost', ghost_sim: { ...p.ghost.sim, gross: p.ghost.gross }, ...(p.ghost.strokes ? { ghost_strokes: p.ghost.strokes } : {}) }
          : { pid: p.id, kind: 'ghost', ...(p.ghost?.source === 'import_holes' ? { ghost_past: p.ghost.roundId } : { ghost_round: p.ghost?.roundId, ghost_member: p.ghost?.ownerId }),
              // From other tees or another course: which hole it played for each hole here. The scores come from its round, on the server.
              ...(p.ghost?.map ? { ghost_map: p.ghost.map } : {}),
              ...(p.ghost?.strokes ? { ghost_strokes: p.ghost.strokes } : {}), ...(p.ghost ? { ghost_draw: { policy: p.ghost.policy, seed: p.ghost.seed } } : {}) }),
        games: (d.games ?? []).map((g) => ({ game_id: g.id, format_id: g.formatId, ruleset: formatById(g.formatId)?.rulesetVersion ?? g.formatId, settings: g.settings ?? {}, player_ids: g.playerIds, ...(g.holeIds ? { hole_ids: g.holeIds } : {}) })),
      } }];
    }
    case 'score': {
      const patch: Record<string, unknown> = {};
      for (const k of SCORE_FIELDS) if (k in c.patch) patch[k] = c.patch[k];
      if (c.patch.gir && c.patch.gir.source === 'explicit') patch.gir = { value: c.patch.gir.value };
      if (c.patch.gir && c.patch.gir.source !== 'explicit') patch.gir = { value: null };
      // With "before", a change made on top of another phone's newer value is refused as a conflict (the golfer then
      // chooses). Every change is kept in the round's audit on the server.
      const before: Record<string, unknown> = {};
      for (const k of SCORE_FIELDS) if (c.before && k in c.before && k in patch) before[k] = c.before[k];
      return ['set_score', { p_round: roundId, p_pid: c.participantId, p_hole: c.holeId, p_patch: patch, p_request: c.requestId, p_expected: null, ...(c.before ? { p_before: before } : {}) }];
    }
    case 'par': return ['choose_par', { p_round: roundId, p_hole: c.holeId, p_par: c.par, p_request: c.requestId }];
    case 'addGame': return ['add_game', { p_round: roundId, p_game: c.gameId, p_format: c.formatId, p_ruleset: formatById(c.formatId)?.rulesetVersion ?? c.formatId, p_settings: c.settings ?? {}, p_players: c.playerIds, p_holes: c.holeIds ?? null, p_request: c.requestId }];
    case 'gameEvent': return ['add_game_event', { p_round: roundId, p_game: c.gameId, p_event: c.event, p_request: c.requestId }];
    case 'status': return ['set_round_status', { p_round: roundId, p_status: c.status, p_request: c.requestId }];
    case 'note': return c.note.location && c.note.text.trim()
      ? ['save_journal_note_location', { p_id: c.note.id, p_round: roundId, p_hole: c.note.holeId, p_body: c.note.text, p_location: c.note.location }]
      : ['save_journal_note', { p_id: c.note.id, p_round: roundId, p_hole: c.note.holeId, p_body: c.note.text }];
  }
}

/** What a round's card held, before a score change, for each field the change touches. */
export function beforeOf(r: Round, c: Extract<RoundCommand, { type: 'score' }>): Record<string, unknown> {
  const prev = r.scores[c.participantId]?.[c.holeId];
  const out: Record<string, unknown> = {};
  for (const k of SCORE_FIELDS) {
    if (!(k in c.patch)) continue;
    const v = prev?.[k];
    out[k] = v === undefined ? (k === 'teeDirection' || k === 'teeOutcome' ? 'unknown' : null) : v;
  }
  return out;
}
