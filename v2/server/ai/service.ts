// The AI service (Phase 2): one place every AI request goes through. In order, it checks: the switches (the service
// and the task), who may ask, the input, the golfer's daily allowance and the club's daily spending stop; reads only
// what the golfer may see; asks the provider with a time limit and one retry for a passing problem; checks the
// answer; and logs the request (counts only, never content). Errors come back in plain words, never the provider's.
import type { Sql } from '../compete';
import { AiProviderError, type AiProvider } from './provider';
import { AUDIO_MODEL, type AudioInput, type Transcriber } from './audio';
import { AiInputError, AiOutputError, CLUB_DAY_MICRO_USD, costMicroUsd, TASKS } from './tasks';

export class AiError extends Error {
  constructor(public code: 'forbidden' | 'invalid' | 'state' | 'server', msg: string) { super(msg); }
}

export interface AiDeps { service: Sql; asUser: Sql; authUid: string; provider: AiProvider; transcribe?: Transcriber; now(): string; clock?(): number }
interface Member { id: string; club_id: string; role: string }

const day = (iso: string) => iso.slice(0, 10);

async function featureOn(d: AiDeps, ...ids: string[]) {
  const rows = await d.service.q<{ id: string; enabled: boolean }>('select id, enabled from press.features where id = any($1::text[])', [ids]);
  return ids.every((id) => rows.some((r) => r.id === id && r.enabled));
}

/** What is on for this golfer, and how much of today's allowance is left (for the app; reads only). */
export async function aiStatus(d: AiDeps) {
  const me = await member(d);
  const on = await d.service.q<{ id: string; enabled: boolean }>(`select id, enabled from press.features where id like 'ai%'`);
  const used = await usedToday(d, me.id);
  const service = on.some((r) => r.id === 'ai' && r.enabled);
  return {
    tasks: Object.values(TASKS).filter((t) => !t.ownerOnly || me.role === 'owner').map((t) => ({
      id: t.id, on: service && t.available && on.some((r) => r.id === t.feature && r.enabled), left: Math.max(0, t.perMemberPerDay - (used[t.id] ?? 0)),
    })),
  };
}

async function member(d: AiDeps): Promise<Member> {
  const m = (await d.service.q<Member>(`select m.id, m.club_id, m.role from press.members m where m.auth_user_id = $1 and m.status = 'active'`, [d.authUid]))[0];
  if (!m) throw new AiError('forbidden', 'Members only.');
  return m;
}

async function usedToday(d: AiDeps, memberId: string) {
  const rows = await d.service.q<{ task: string; n: number }>(`select task, count(*)::int n from press.ai_usage where member_id = $1 and at >= $2::date group by task`, [memberId, day(d.now())]);
  return Object.fromEntries(rows.map((r) => [r.task, r.n])) as Record<string, number>;
}

async function log(d: AiDeps, memberId: string, task: string, model: string, status: string, inTok = 0, outTok = 0, ms = 0) {
  await d.service.q('insert into press.ai_usage (member_id, task, model, status, input_tokens, output_tokens, cost_micro_usd, ms) values ($1, $2, $3, $4, $5, $6, $7, $8)',
    [memberId, task, model, status, inTok, outTok, costMicroUsd(model, inTok, outTok), ms]);
}

export const PLAIN: Record<string, string> = {
  timeout: 'That took too long. Try again in a moment.',
  rate_limited: 'Too many requests just now. Try again in a minute.',
  overloaded: 'The AI service is busy. Try again in a moment.',
  not_configured: 'The AI service is not set up yet.',
  refused: 'The AI service would not answer that.',
  bad_request: 'The AI service could not take that request.',
  other: 'The AI service did not answer. Try again later.',
};
const STATUS_OF: Record<string, string> = { timeout: 'timeout', rate_limited: 'rate_limited', overloaded: 'provider_error', not_configured: 'not_configured', refused: 'refused', bad_request: 'provider_error', other: 'provider_error' };

export async function runAi(d: AiDeps, taskId: string, rawInput: unknown) {
  const task = TASKS[taskId];
  if (!task) throw new AiError('invalid', 'Unknown request.');
  const me = await member(d);
  if (task.ownerOnly && me.role !== 'owner') throw new AiError('forbidden', 'Only the owner can do this.');
  if (!task.available) throw new AiError('state', 'This is not built yet.');
  if (!(await featureOn(d, 'ai', task.feature))) throw new AiError('state', 'This is switched off.');
  let input;
  try { input = task.parseInput(rawInput); } catch (e) { throw new AiError('invalid', e instanceof AiInputError ? e.message : 'That request is not valid.'); }
  if (((await usedToday(d, me.id))[task.id] ?? 0) >= task.perMemberPerDay) throw new AiError('state', 'That is all for today. Try again tomorrow.');
  const spent = Number((await d.service.q<{ c: string }>(`select coalesce(sum(u.cost_micro_usd), 0) c from press.ai_usage u join press.members m on m.id = u.member_id where m.club_id = $1 and u.at >= $2::date`, [me.club_id, day(d.now())]))[0]!.c);
  if (spent >= CLUB_DAY_MICRO_USD) throw new AiError('state', 'The club’s AI allowance for today is used up. Try again tomorrow.');

  let g;
  try { g = await task.gather(d.asUser, input); }
  catch (e) {
    if (e instanceof AiInputError) throw new AiError('invalid', e.message);
    const pg = e as { code?: string; message?: string };
    if (pg.code === 'P0001') throw new AiError('invalid', 'That round is not available.');
    throw e;
  }

  const clock = d.clock ?? (() => Date.now());
  const started = clock();
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), task.timeoutMs);
    try {
      const reply = await d.provider.complete({ model: task.model, system: g.system, user: g.user, maxTokens: task.maxTokens, schema: task.schema, ...(g.images ? { images: g.images } : {}) }, ctl.signal);
      let out;
      try {
        if (reply.stop === 'max_tokens') throw new AiOutputError('cut');
        out = task.check(reply.json, g);
      } catch (e) {
        if (!(e instanceof AiOutputError)) throw e;
        await log(d, me.id, task.id, task.model, 'invalid_output', reply.inputTokens, reply.outputTokens, clock() - started);
        throw new AiError('server', 'The answer did not come back in a form the app can trust, so it is not shown. Try again.');
      }
      await log(d, me.id, task.id, task.model, 'ok', reply.inputTokens, reply.outputTokens, clock() - started);
      return { task: task.id, model: task.model, output: out };
    } catch (e) {
      if (!(e instanceof AiProviderError)) throw e;
      if (e.retry && attempt === 0) continue;
      await log(d, me.id, task.id, task.model, STATUS_OF[e.kind] ?? 'provider_error', 0, 0, clock() - started);
      throw new AiError(e.kind === 'not_configured' ? 'state' : 'server', PLAIN[e.kind] ?? PLAIN.other!);
    } finally { clearTimeout(timer); }
  }
}

/** Audio shares the existing voice feature, member quota and club spending cap. No audio or transcript is stored in usage logs. */
export async function runTranscription(d:AiDeps,roundId:string,audio:AudioInput){
 const me=await member(d);
 if(!d.transcribe)throw new AiError('state','Audio transcription is not configured yet. Keep your recording and try later.');
 if(!await featureOn(d,'ai','ai_voice'))throw new AiError('state','Voice transcription is switched off.');
 const card=await d.asUser.q<{s:{participants:{kind:string;memberId:string|null}[]}}>('select press.round_state($1) s',[roundId]);
 if(!card[0]?.s?.participants.some(p=>p.kind==='member'&&p.memberId===me.id))throw new AiError('forbidden','Only a golfer in this round may transcribe a private note.');
 const count=(await usedToday(d,me.id)).voice??0;
 if(count>=TASKS.voice!.perMemberPerDay)throw new AiError('state','That is all for today. Keep your recording and try tomorrow.');
 const spent=Number((await d.service.q<{c:string}>('select coalesce(sum(u.cost_micro_usd),0) c from press.ai_usage u join press.members m on m.id=u.member_id where m.club_id=$1 and u.at >= $2::date',[me.club_id,day(d.now())]))[0]!.c);
 // Use a conservative two-cent estimate per bounded recording, including failed attempts.
 const reserve=20_000;
 if(spent+reserve>CLUB_DAY_MICRO_USD)throw new AiError('state','The club’s AI allowance is used up today.');
 const started=Date.now(),ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),45_000);
 let status='provider_error';
 try{const text=await d.transcribe(audio,ctl.signal);status='ok';return {task:'transcribe',model:AUDIO_MODEL,output:{text}};}
 catch(e){if(e instanceof AiProviderError){status=STATUS_OF[e.kind]??'provider_error';throw new AiError(e.kind==='not_configured'?'state':'server',PLAIN[e.kind]??PLAIN.other!);}throw new AiError('server','Audio transcription failed. Your recording can be retried.');}
 finally{clearTimeout(timer);await d.service.q('insert into press.ai_usage (member_id,task,model,status,input_tokens,output_tokens,cost_micro_usd,ms) values ($1,$2,$3,$4,0,0,$5,$6)',[me.id,'voice',AUDIO_MODEL,status,reserve,Date.now()-started]);}
}
