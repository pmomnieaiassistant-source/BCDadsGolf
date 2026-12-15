// The app's side of the AI service (`ai` server function). The server decides everything: who may ask, which
// features are switched on, how many requests are left today. The app only asks, shows the answer, and saves what the
// golfer keeps through the round's own score commands (src/domain/scan/scan.ts).
import { createContext, useContext } from 'react';
import type { CardRead } from '../domain/courses/editor';
import type { ScanResult } from '../domain/scan/scan';
import { RpcError } from './rpc';

export interface AiTaskStatus { on: boolean; left: number }
/** A fact the golfer wrote in their notes, with the words that say it (the server drops any fact without them). */
export interface NoteFact { hole: number | null; kind: string; value: string; certainty: 'stated' | 'inferred'; intended: boolean; quote: string }
export interface NotesReading { facts: NoteFact[]; questions: string[]; summary: string; dropped: number }
export interface RoundRecap { title: string; text: string; private?: true }
/** The AI's count of the strokes the golfer's notes describe, each shot with their own words (server: reviewFrom). */
export interface ReviewShot { quote: string; what: string; club: string | null; strokes: number }
export interface ReviewHole { hole: number; shots: ReviewShot[]; total: number; putts: number | null; penalties: number | null; complete: boolean }
export interface RoundReview { holes: ReviewHole[]; moves: Array<{ noteId: string; hole: number; why: string }>; questions: string[]; dropped: number }
export interface CardPhoto { mediaType: 'image/jpeg'; data: string }

export interface AiPort {
  /** What is switched on for this golfer, by task. Null when the service cannot be reached (not set up, no signal). */
  status(): Promise<Record<string, AiTaskStatus> | null>;
  /** Read a photo of the paper card. Nothing is saved by this call. */
  scan(roundId: string, photo: CardPhoto): Promise<ScanResult>;
  /** Turn scores said out loud (as text) into reads to check. Nothing is saved by this call. */
  voice(roundId: string, hole: number | null, text: string): Promise<ScanResult>;
  transcribe?(roundId:string,clip:Blob):Promise<string>;
  /** Read a photo of a printed course scorecard, to fill in Add a course. Nothing is saved by this call. */
  readCourse(photo: CardPhoto): Promise<CardRead>;
  /** Read this golfer's own notes on a round: what they wrote down, as facts with their words. Nothing is changed. */
  notes(roundId: string): Promise<NotesReading>;
  /** Count the strokes this golfer's own notes describe on each hole, for Check my round. Nothing is changed. */
  review?(roundId: string, moves: Array<{ noteId: string; hole: number }>): Promise<RoundReview>;
  /** A short recap of a round from the scores this golfer may see. Nothing is saved by this call. */
  recap(roundId: string, personal?: boolean): Promise<RoundRecap>;
}

export const AiCtx = createContext<AiPort | null>(null);
export const useAi = () => useContext(AiCtx);

export function remoteAi(cfg: { url: string; publishableKey: string; token(): Promise<string | null>; fetch?: typeof fetch }): AiPort {
  const call = async (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    let res: Response;
    try {
      res = await (cfg.fetch ?? fetch)(`${cfg.url.replace(/\/$/, '')}/functions/v1/ai`, { method: 'POST', headers: { apikey: cfg.publishableKey, authorization: `Bearer ${(await cfg.token()) ?? ''}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new RpcError('network', 'No signal. Try again when you are connected.', true); }
    const j = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string } } & Record<string, unknown>;
    if (res.ok) return j;
    if (res.status === 404 && !j.error) throw new RpcError('network', 'This is not set up yet.', false);
    throw new RpcError(j.error?.code === 'forbidden' ? 'forbidden' : res.status >= 500 ? 'server' : 'invalid', j.error?.message ?? 'That was not accepted.', res.status >= 500);
  };
  return {
    async status() {
      try {
        const j = (await call({ action: 'status' })) as { tasks?: Array<{ id: string; on: boolean; left: number }> };
        return Object.fromEntries((j.tasks ?? []).map((t) => [t.id, { on: t.on, left: t.left }]));
      } catch (e) { if (e instanceof RpcError && e.code === 'network') return null; throw e; }
    },
    async scan(roundId, photo) {
      const j = (await call({ action: 'run', task: 'scan', input: { roundId, image: photo } })) as { output?: ScanResult };
      if (!j.output || !Array.isArray(j.output.reads)) throw new RpcError('server', 'The answer did not come back in a form the app can trust. Try again.', true);
      return j.output;
    },
    async readCourse(photo) {
      const j = (await call({ action: 'run', task: 'course', input: { image: photo } })) as { output?: CardRead };
      if (!j.output || !Array.isArray(j.output.holes) || !Array.isArray(j.output.tees)) throw new RpcError('server', 'The answer did not come back in a form the app can trust. Try again.', true);
      return j.output;
    },
    async notes(roundId) {
      const j = (await call({ action: 'run', task: 'notes', input: { roundId } })) as { output?: NotesReading };
      if (!j.output || !Array.isArray(j.output.facts) || typeof j.output.summary !== 'string') throw new RpcError('server', 'The answer did not come back in a form the app can trust. Try again.', true);
      return j.output;
    },
    async review(roundId, moves) {
      const j = (await call({ action: 'run', task: 'review', input: { roundId, moves: moves.slice(0, 30) } })) as { output?: RoundReview };
      if (!j.output || !Array.isArray(j.output.holes) || !Array.isArray(j.output.moves)) throw new RpcError('server', 'The answer did not come back in a form the app can trust. Try again.', true);
      return j.output;
    },
    async recap(roundId, personal=false) {
      const j = (await call({ action: 'run', task: 'recap', input: { roundId, ...(personal?{personal:true}:{}) } })) as { output?: RoundRecap };
      if (!j.output || typeof j.output.title !== 'string' || typeof j.output.text !== 'string') throw new RpcError('server', 'The answer did not come back in a form the app can trust. Try again.', true);
      if(!personal&&j.output.private===true)throw new RpcError('server','Private recap cannot be shown in the shareable view.',false);
      if(personal&&j.output.private!==true)throw new RpcError('server','Private recap service has not been upgraded yet.',false);
      return j.output;
    },
    async transcribe(roundId,clip) {
      const mediaType=clip.type.split(';')[0]?.toLowerCase();
      if(!mediaType||!['audio/mp4','audio/webm','audio/wav','audio/mpeg','audio/ogg'].includes(mediaType))throw Error('This recording format cannot be transcribed. Play the recording back or type your note.');
      if(!clip.size||clip.size>1425000)throw Error('The recording is empty or too large. Make a shorter clip.');
      const data=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();reader.onerror=()=>reject(Error('Could not read your recording.'));reader.onload=()=>resolve(String(reader.result).split(',')[1]??'');reader.readAsDataURL(clip);
      });
      const j=await call({action:'transcribe',roundId,audio:{mediaType,data}}) as {output?:{text?:unknown}};
      if(typeof j.output?.text!=='string'||!j.output.text.trim())throw Error('No transcript returned. Your audio is kept for retry.');
      return j.output.text.trim();
    },
    async voice(roundId, hole, text) {
      const j = (await call({ action: 'run', task: 'voice', input: { roundId, hole, text } })) as { output?: ScanResult };
      if (!j.output || !Array.isArray(j.output.reads)) throw new RpcError('server', 'The answer did not come back in a form the app can trust. Try again.', true);
      return j.output;
    },
  };
}

/** A stand-in for the design lab and the walk-through: answers from a script, after a short wait. */
export class FakeAi implements AiPort {
  constructor(private answer: (roundId: string) => ScanResult | Error, private left = 20, private waitMs = 300, private said?: (roundId: string, hole: number | null, text: string) => ScanResult | Error) {}
  async status() { return { scan: { on: true, left: this.left }, ...(this.said ? { voice: { on: true, left: this.left } } : {}), ...(this.course ? { course: { on: true, left: this.left } } : {}), ...(this.reading ? { notes: { on: true, left: this.left } } : {}), ...(this.recapped ? { recap: { on: true, left: this.left } } : {}), ...(this.reviewed ? { review: { on: true, left: this.left } } : {}) }; }
  /** The design lab's answers for notes and recaps. */
  reading?: NotesReading;
  recapped?: RoundRecap;
  /** The walk-through's answer for Check my round's closer look. */
  reviewed?: RoundReview;
  async review() { await new Promise((r) => setTimeout(r, this.waitMs)); if (!this.reviewed) throw new Error('This is switched off.'); return structuredClone(this.reviewed); }
  async notes() { await new Promise((r) => setTimeout(r, this.waitMs)); if (!this.reading) throw new Error('This is switched off.'); return structuredClone(this.reading); }
  async recap() { await new Promise((r) => setTimeout(r, this.waitMs)); if (!this.recapped) throw new Error('This is switched off.'); return structuredClone(this.recapped); }
  /** The design lab's printed card, read. */
  course?: CardRead;
  async readCourse() {
    await new Promise((r) => setTimeout(r, this.waitMs));
    if (!this.course) throw new Error('This is switched off.');
    return structuredClone(this.course);
  }
  async voice(roundId: string, hole: number | null, text: string) {
    await new Promise((r) => setTimeout(r, this.waitMs));
    const a = this.said ? this.said(roundId, hole, text) : new Error('This is switched off.');
    if (a instanceof Error) throw a;
    return a;
  }
  async scan(roundId: string) {
    await new Promise((r) => setTimeout(r, this.waitMs));
    if (this.left <= 0) throw new RpcError('invalid', 'That is all for today. Try again tomorrow.', false);
    this.left -= 1;
    const a = this.answer(roundId);
    if (a instanceof Error) throw a;
    return a;
  }
}

/** Shrink a phone photo before it is sent: long edge 1568 px (what the model reads without resizing), JPEG. */
export async function cardPhoto(file: Blob, maxEdge = 1568): Promise<CardPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('Pick a photo of the card.');
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('That photo could not be opened. Try another.'); });
  const k = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * k); canvas.height = Math.round(bmp.height * k);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const url = canvas.toDataURL('image/jpeg', 0.82);
  return { mediaType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
}
