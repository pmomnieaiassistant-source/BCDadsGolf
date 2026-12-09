// Speaking instead of typing: the phone's own speech-to-text (the browser's speech recognition; on an iPhone, Apple's;
// in Chrome, Google's). The words come back as text the golfer can see and change before anything is done with them.
// Where the browser has none, nothing shows here and the keyboard's own microphone still works in the text box.
import { useCallback, useEffect, useRef, useState } from 'react';

interface Rec { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  onaudiostart: (() => void) | null; onaudioend: (() => void) | null }
type RecCtor = new () => Rec;
const ctor = (): RecCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const canListen = () => !!ctor();

const PLAIN: Record<string, string> = {
  'not-allowed': 'The microphone is not allowed for this site. Allow it in the phone’s settings, or use the keyboard’s microphone.',
  'service-not-allowed': 'Speech is not available here. Use the keyboard’s microphone instead.',
  'no-speech': 'Nothing was heard. Tap Speak and try again.',
  network: 'Speech needs a signal. Try again, or type it.',
  'audio-capture': 'No microphone was found.',
};

/** Listen once: each finished phrase is handed to onText; `heard` is the phrase still being heard. */
export function useSpeech(onText: (text: string) => void, continuous = true) {
  const [starting, setStarting] = useState(false);
  const [active, setActive] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<Rec | null>(null);
  const cb = useRef(onText);
  cb.current = onText;
  const detach = useCallback(() => {
    const r = rec.current;
    rec.current = null;
    if (timeout.current !== null) clearTimeout(timeout.current);
    timeout.current = null;
    if (r) { r.onresult = r.onerror = r.onend = r.onaudiostart = r.onaudioend = null; try { r.abort(); } catch { /* already ended */ } }
  }, []);
  useEffect(() => () => detach(), [detach]);
  const start = () => {
    const C = ctor();
    if (!C) { setError('Browser dictation is unavailable. Use the keyboard microphone or type your note.'); return; }
    if (rec.current) return;
    const r = new C();
    r.lang = navigator.language || 'en-US';
    r.interimResults = true;
    r.continuous = continuous;
    r.onaudiostart = () => { if (rec.current === r) { if (timeout.current !== null) clearTimeout(timeout.current); timeout.current = null; setStarting(false); setListening(true); } };
    r.onaudioend = () => { if (rec.current !== r) return; setListening(false); setStarting(false); if (timeout.current !== null) clearTimeout(timeout.current); timeout.current = setTimeout(() => { if (rec.current !== r) return; detach(); setActive(false); setHeard(''); setError('Dictation did not finish. Your completed words are kept.'); }, 12000); };
    r.onresult = (e) => {
      if (rec.current !== r) return;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i]!;
        if (x.isFinal) cb.current(x[0].transcript.trim()); else interim += x[0].transcript;
      }
      setHeard(interim.trim());
    };
    r.onerror = (e) => { if (rec.current !== r) return; if (e.error !== 'aborted') setError(PLAIN[e.error] ?? 'Speech stopped. Try again, or type it.'); detach(); setActive(false); setStarting(false); setListening(false); setHeard(''); };
    r.onend = () => { if (rec.current !== r) return; rec.current = null; if (timeout.current !== null) clearTimeout(timeout.current); timeout.current = null; setActive(false); setStarting(false); setListening(false); setHeard(''); };
    setError('');
    rec.current = r;
    setStarting(true); setActive(true);
    try {
      timeout.current = setTimeout(() => {
        if (rec.current !== r) return;
        detach(); setActive(false); setStarting(false); setListening(false); setHeard('');
        setError('The microphone did not open. Try again, or use the keyboard microphone.');
      }, 12000);
      r.start();
    } catch { detach(); setStarting(false); setActive(false); setError('Speech could not start. Try again, or type it.'); }
  };
  const stop = useCallback(() => {
    const r=rec.current;if(!r)return;
    if(timeout.current!==null)clearTimeout(timeout.current);
    setListening(false);setStarting(false);
    timeout.current=setTimeout(()=>{if(rec.current!==r)return;detach();setActive(false);setHeard('');setError('Dictation did not finish. Completed words are kept.');},12000);
    try{r.stop();}catch{detach();setActive(false);setHeard('');}
  },[detach]);
  const cancel = useCallback(() => { detach(); setActive(false); setStarting(false); setListening(false); setHeard(''); setError(''); }, [detach]);
  return { listening, starting, active, heard, error, start, stop, cancel };
}

/** The Speak button: adds what is said to a text box (joined with a space). Shows nothing where speech is not offered. */
export function SpeakButton({ onText, label = 'Speak' }: { onText: (t: string) => void; label?: string }) {
  const s = useSpeech(onText);
  if (!canListen()) return null;
  return (
    <div className="speak">
      <button type="button" className={`btn ${s.listening ? 'primary' : 'quiet'}`} aria-pressed={s.listening} disabled={s.starting || (s.active && !s.listening)} onClick={() => (s.active ? s.stop() : s.start())}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }}><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        {s.starting ? 'Opening microphone…' : s.listening ? 'Listening… tap to stop' : s.active ? 'Finishing dictation…' : label}
      </button>
      {s.heard && <p className="small muted" aria-live="polite" style={{ margin: '6px 0 0' }}>{s.heard}…</p>}
      {s.error && <p className="small" role="alert" style={{ color: 'var(--rust)', margin: '6px 0 0' }}>{s.error}</p>}
    </div>
  );
}

/** Join a new phrase onto what is already in a text box. */
export const joinSaid = (was: string, more: string) => (was.trim() ? `${was.trim()} ${more}` : more);
