// The HTTP door for the `ai` server function: the same checked door as `compete` (address, sign-in, body, shape).
// Its body may be larger, for one card photo, which is checked here before any rule sees it.
import { BadRequest, door, DoorError, str, type HttpEnv } from '../http';
import type { AiProvider, ImageType } from './provider';
import { AiError, aiStatus, runAi, runTranscription } from './service';
import { checkAudio,type AudioInput,type Transcriber } from './audio';

export type AiCommand = { action:'transcribe';roundId:string;audio:AudioInput } | { action: 'status' } | { action: 'run'; task: string; input: unknown };

/** A card photo arrives as base64 inside the request: about 2 MB at most (the app sends a ~1600 px JPEG, ~300 KB). */
export const IMAGE_MAX_B64 = 2_000_000;
export const AI_MAX_BODY = IMAGE_MAX_B64 + 64 * 1024;
const IMAGE_START: Record<ImageType, string> = { 'image/jpeg': '/9j/', 'image/png': 'iVBORw0KGgo', 'image/webp': 'UklGR' };

/** A picture's shape: a known type, base64 only, within the size limit, and its first bytes match the type. */
export function checkImage(v: unknown): { mediaType: ImageType; data: string } {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const t = o.mediaType as ImageType, d = o.data;
  if (!(t in IMAGE_START) || typeof d !== 'string' || !d.startsWith(IMAGE_START[t])) throw new BadRequest('Send a photo (JPEG, PNG or WebP).');
  if (d.length > IMAGE_MAX_B64) throw new BadRequest('That photo is too large.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(d)) throw new BadRequest('Send a photo (JPEG, PNG or WebP).');
  return { mediaType: t, data: d };
}

export function parseAi(b: unknown): AiCommand {
  const x = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  if (x.action === 'status') return { action: 'status' };
  if(x.action==='transcribe'){
    if(typeof x.roundId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x.roundId))throw new BadRequest('Pick a round.');
    try{return {action:'transcribe',roundId:x.roundId,audio:checkAudio(x.audio)};}catch{throw new BadRequest('Invalid or oversized audio recording.');}
  }
  if (x.action === 'run') {
    const raw = x.input ?? {};
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequest('The request is not valid.');
    // A photo is checked on its own; everything else in the request stays small.
    const { image, ...rest } = raw as Record<string, unknown>;
    if (JSON.stringify(rest).length > 2000) throw new BadRequest('The request is not valid.');
    return { action: 'run', task: str(x.task, 'The task', 20), input: image === undefined ? rest : { ...rest, image: checkImage(image) } };
  }
  throw new BadRequest('Send a command.');
}

export function handleAi(req: Request, env: HttpEnv & { provider: AiProvider; transcribe?: Transcriber }): Promise<Response> {
  return door(req, env, 'ai', parseAi, async (c, cmd) => {
    const d = { ...c, provider: env.provider, ...(env.transcribe?{transcribe:env.transcribe}:{}) };
    try { return cmd.action === 'status' ? await aiStatus(d) : cmd.action==='transcribe'?await runTranscription(d,cmd.roundId,cmd.audio):await runAi(d, cmd.task, cmd.input); }
    catch (e) { if (e instanceof AiError) throw new DoorError(e.code, e.message); throw e; }
  }, { maxBody: AI_MAX_BODY });
}
