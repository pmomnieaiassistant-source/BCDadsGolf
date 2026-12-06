import { useEffect, useRef, type ReactNode } from 'react';

export function Icon({ name }: { name: 'feed' | 'play' | 'compete' | 'home' }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {name === 'feed' && <g {...p}><rect x="4" y="4" width="16" height="16" rx="1.5" /><path d="M8 9h8M8 12.5h8M8 16h5" /></g>}
      {name === 'play' && <g {...p}><path d="M7 21V3.5" /><path d="M7 4h9.5l-2 3 2 3H7" /><path d="M4 21h10" /></g>}
      {name === 'compete' && <g {...p}><path d="M8 4h8v5a4 4 0 0 1-8 0V4z" /><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7l-1-3h-5z" /></g>}
      {name === 'home' && <g {...p}><path d="M4 11l8-6.5 8 6.5" /><path d="M6 9.5V20h12V9.5" /><path d="M10 20v-5h4v5" /></g>}
    </svg>
  );
}

export function Top({ back, onBack, title, ctx, right }: { back?: string; onBack?: () => void; title?: ReactNode; ctx?: ReactNode; right?: ReactNode }) {
  return (
    <header className="top">
      {onBack ? <button className="back btn quiet" style={{ border: 0, background: 'none', padding: 0 }} onClick={onBack} aria-label="Back">‹</button>
        : back !== undefined && <a className="back btn quiet" style={{ border: 0, background: 'none', padding: 0 }} href={back} aria-label="Back">‹</a>}
      {title ? <div><div className="wordmark">{title}</div>{ctx && <div className="ctx">{ctx}</div>}</div> : <div className="wordmark">The Press</div>}
      <div className="spacer" />
      {right}
    </header>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    ref.current?.querySelector<HTMLElement>('button, input, select')?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="grab" />
        <div className="top" style={{ marginBottom: 4 }}><h2 style={{ margin: 0 }}>{title}</h2><div className="spacer" /><button className="link" onClick={onClose}>Close</button></div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><div className="title">{title}</div>{children}</div>;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  );
}
