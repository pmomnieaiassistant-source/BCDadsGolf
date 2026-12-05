// The HTTP door for the `ai` server function: the same checked door as `compete` (address, sign-in, body, shape).
import { BadRequest, door, DoorError, str, type HttpEnv } from '../http';
import type { AiProvider } from './provider';
import { AiError, aiStatus, runAi } from './service';

export type AiCommand = { action: 'status' } | { action: 'run'; task: string; input: unknown };

export function parseAi(b: unknown): AiCommand {
  const x = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  if (x.action === 'status') return { action: 'status' };
  if (x.action === 'run') {
    const input = x.input ?? {};
    if (typeof input !== 'object' || Array.isArray(input) || JSON.stringify(input).length > 2000) throw new BadRequest('The request is not valid.');
    return { action: 'run', task: str(x.task, 'The task', 20), input };
  }
  throw new BadRequest('Send a command.');
}

export function handleAi(req: Request, env: HttpEnv & { provider: AiProvider }): Promise<Response> {
  return door(req, env, 'ai', parseAi, async (c, cmd) => {
    const d = { ...c, provider: env.provider };
    try { return cmd.action === 'status' ? await aiStatus(d) : await runAi(d, cmd.task, cmd.input); }
    catch (e) { if (e instanceof AiError) throw new DoorError(e.code, e.message); throw e; }
  });
}
