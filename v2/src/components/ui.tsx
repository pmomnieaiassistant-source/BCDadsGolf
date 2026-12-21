import { useEffect, useRef, type ReactNode } from 'react';

export function Top({ back, onBack, title, ctx, right }: { back?: string; onBack?: () => void; title?: ReactNode; ctx?: ReactNode; right?: ReactNode }) {
  const previous = onBack
    ? <button className="back" onClick={onBack} aria-label="Back">‹</button>
    : back !== undefined && <a className="back" href={back} aria-label="Back">‹</a>;
  return (
    <header className="top">
      <div className="masthead">
        {!title && previous}
        <div className="wordmark">The Press</div>
        {right}
      </div>
      {(title || ctx) && (
        <div className="page-heading">
          {title && previous}
          <div className="heading-copy">
            {title && <h1>{title}</h1>}
            {ctx && <div className="ctx">{ctx}</div>}
          </div>
        </div>
      )}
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
