// Edge function entry for `ai` (Deno). Bundle with `npm run build:edge` (dist-edge/ai/index.js). Deploying it needs
// the owner's approval, and every AI switch in press.features starts off, so deploying alone sends nothing anywhere.
// Settings: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_DB_URL (from the platform), PRESS_APP_ORIGINS, and the
// secret ANTHROPIC_API_KEY saved by the owner in the platform's function secrets. The key is read here, handed to the
// SDK client, and never logged, returned or written anywhere else.
import Anthropic from 'npm:@anthropic-ai/sdk@1.11.0';
import { supabaseVerifier } from '../http';
import { anthropicProvider } from '../ai/anthropic';
import { handleAi } from '../ai/http';
import { notConfigured } from '../ai/provider';
import { openAiTranscriber } from '../ai/audio';
import { allowedOrigins, getPool, publishableKey, setting } from './pg';

declare const Deno: { serve(h: (r: Request) => Response | Promise<Response>): void; env: { get(k: string): string | undefined } };

const key = Deno.env.get('ANTHROPIC_API_KEY');
const audioKey=Deno.env.get('OPENAI_API_KEY');
// The service retries once itself (server/ai/service.ts) and keeps its own time limit per task.
const provider = key ? anthropicProvider(new Anthropic({ apiKey: key, maxRetries: 0, timeout: 60_000 })) : notConfigured;

Deno.serve((req) => handleAi(req, {
  pool: getPool(2),
  verifyToken: supabaseVerifier(setting('SUPABASE_URL'), publishableKey()),
  allowedOrigins: allowedOrigins(),
  provider,
  ...(audioKey?{transcribe:openAiTranscriber(audioKey)}:{}),
  log: (line) => console.log(JSON.stringify(line)),
}));
