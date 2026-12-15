// Native dictation for the iPhone app (the Xcode shell around this web app).
// Inside that app, speech is turned into text on the phone itself (Apple speech recognition, works without signal)
// instead of recording audio and sending it to the server. In any ordinary browser nothing here is used.
import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_RECORD_SECONDS, useAudioRecorder } from './AudioRecorder';

type Phase = 'idle' | 'opening' | 'recording' | 'stopping' | 'ready' | 'sending' | 'complete';
type Handler = { postMessage(message: unknown): void };
interface NativeInfo { platform?: string; version?: number; dictation?: boolean; liveActivity?: boolean; auth?: boolean; scoreCard?: boolean; haptics?: boolean }
declare global {
  interface Window {
    pressNative?: NativeInfo;
    webkit?: { messageHandlers?: Record<string, Handler | undefined> };
  }
}

/** Event the iPhone app sends back to the page. */
export const NATIVE_EVENT = 'press-native';
export type DictationEvent = 'started' | 'level' | 'partial' | 'final' | 'error';
export interface DictationDetail { type: 'dictation'; id: string; event: DictationEvent; text?: string; level?: number; message?: string }

function handler(): Handler | undefined {
  if (typeof window === 'undefined' || !window.pressNative?.dictation) return undefined;
  return window.webkit?.messageHandlers?.pressNative;
}
export function hasNativeDictation(): boolean { return !!handler(); }

/** Pure: is this event for the dictation session we are running? */
export function isOurs(detail: unknown, sessionId: string | undefined): detail is DictationDetail {
  if (!sessionId || !detail || typeof detail !== 'object') return false;
  const d = detail as Partial<DictationDetail>;
  return d.type === 'dictation' && d.id === sessionId &&
    (d.event === 'started' || d.event === 'level' || d.event === 'partial' || d.event === 'final' || d.event === 'error');
}

type Session = { id: string; started: number; timer?: ReturnType<typeof setTimeout>; tick?: ReturnType<typeof setInterval> };

/** Same shape as useAudioRecorder, so the journal screen can use either. No audio clip: the phone returns text. */
export function useNativeDictation(onText: (t: string) => void) {
  const [phase, setPhase] = useState<Phase>('idle'), [error, setError] = useState(''), [level, setLevel] = useState<number | null>(null),
    [elapsed, setElapsed] = useState(0), [live, setLive] = useState('');
  const session = useRef<Session | null>(null);
  const callback = useRef(onText); callback.current = onText;
  const post = useCallback((action: 'start' | 'stop' | 'cancel', id: string) => {
    try { handler()?.postMessage({ type: 'dictation', action, id, maxSeconds: MAX_RECORD_SECONDS, ...(action === 'start' && window.pressNative?.haptics === true ? { deferFeedback: true } : {}) }); return !!handler(); } catch { return false; }
  }, []);
  const end = useCallback(() => {
    const s = session.current; session.current = null;
    if (s) { if (s.timer) clearTimeout(s.timer); if (s.tick) clearInterval(s.tick); }
    setLevel(null);
  }, []);
  const clear = useCallback(() => {
    const s = session.current; if (s) post('cancel', s.id);
    end(); setPhase('idle'); setError(''); setElapsed(0); setLive('');
  }, [end, post]);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<unknown>).detail, s = session.current;
      if (!s || !isOurs(d, s.id)) return;
      switch (d.event) {
        case 'started':
          if (s.timer) clearTimeout(s.timer);
          s.started = performance.now();
          s.tick = setInterval(() => setElapsed(Math.floor((performance.now() - s.started) / 1000)), 250);
          setPhase('recording'); break;
        case 'level':
          if (typeof d.level === 'number' && Number.isFinite(d.level)) setLevel(Math.max(0, Math.min(1, d.level))); break;
        case 'partial':
          setLive(typeof d.text === 'string' ? d.text : ''); break;
        case 'final': {
          end(); setLive('');
          const t = typeof d.text === 'string' ? d.text.trim() : '';
          if (t) { callback.current(t); setError(''); setPhase('complete'); }
          else { setPhase('idle'); setError('No speech was heard. Try again, or type the note.'); }
          break;
        }
        case 'error':
          end(); setLive(''); setPhase('idle');
          setError(typeof d.message === 'string' && d.message ? d.message : 'Dictation stopped. Try again, or type the note.'); break;
      }
    };
    window.addEventListener(NATIVE_EVENT, on);
    return () => window.removeEventListener(NATIVE_EVENT, on);
  }, [end]);
  useEffect(() => () => { const s = session.current; if (s) post('cancel', s.id); end(); }, [end, post]);

  const start = useCallback(() => {
    if (session.current) return;
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const s: Session = { id, started: 0 }; session.current = s;
    setPhase('opening'); setError(''); setElapsed(0); setLevel(null); setLive('');
    s.timer = setTimeout(() => {
      if (session.current !== s) return;
      post('cancel', id); end(); setPhase('idle');
      setError('Dictation did not start. Allow Microphone and Speech Recognition for The Press in Settings.');
    }, 15000);
    if (!post('start', id)) { end(); setPhase('idle'); setError('Dictation is not available. Type the note instead.'); }
  }, [end, post]);

  // The phone always returns the text it heard, so "submit" makes no difference here.
  const stop = useCallback((_submit = true) => {
    const s = session.current; if (!s) return;
    setPhase('stopping'); post('stop', s.id);
    if (s.timer) clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      if (session.current !== s) return;
      post('cancel', s.id); end(); setLive(''); setPhase('idle');
      setError('Dictation did not finish. Try again, or type the note.');
    }, 8000);
  }, [end, post]);

  const active = phase === 'opening' || phase === 'recording' || phase === 'stopping';
  return { phase, active, error, level, elapsed, clip: null as Blob | null, url: '', start, stop, retry: () => {}, clear, live };
}

/** Uses the phone's own dictation inside the iPhone app, and the recorder plus server transcription everywhere else. */
export function useVoiceRecorder(transcribe: (clip: Blob) => Promise<string>, onText: (t: string) => void) {
  const web = useAudioRecorder(transcribe, onText);
  const native = useNativeDictation(onText);
  return hasNativeDictation() ? native : { ...web, live: '' };
}
