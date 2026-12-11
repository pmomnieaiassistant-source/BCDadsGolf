// Sending guests their links. On a round's Card tab (for the scorekeeper and members playing) and on a tournament
// (for the organiser, captains and golfers in it). Shown only when the club's server has guest scorecards switched on
// (the list call is refused otherwise).
import { useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { guestUrl, type GuestLinks } from '../data/guest';
import type { Round } from '../domain/round/round';

export interface GuestLinkPort {
  list(): Promise<GuestLinks>;
  make(guestId: string): Promise<string>; // the token, once
  stop(guestId: string): Promise<void>;
}

/** The round's guests: one link each, to their own card in this round. */
export function GuestCards({ r,only,explicit=false }: { r: Round;only?:string[];explicit?:boolean }) {
  const { api, me } = useApi();
  const guests = r.participants.filter((p) => p.kind === 'guest'&&(!only||only.includes(p.id))).map((p) => ({ id: p.id, name: p.name }));
  const may = r.createdBy === me.id || r.participants.some((p) => p.kind === 'member' && p.memberId === me.id);
  if (!api.guestLinks || !api.makeGuestLink || !api.stopGuestLink || !guests.length || !may) return null;
  const port: GuestLinkPort = { list: () => api.guestLinks!(r.id), make: (g) => api.makeGuestLink!(r.id, g), stop: (g) => api.stopGuestLink!(r.id, g) };
  return <GuestLinkList key={r.id} port={port} guests={guests} canStopAll={r.createdBy === me.id} url={guestUrl} explicit={explicit} what={`your scorecard for ${r.layout.courseName}. Enter your scores and follow the games`}
    about="A guest sees everyone's card and the games, and enters only their own scores. No sign-in. Links stop working 30 days after the round is finished." />;
}

export function GuestLinkList({ port, guests, canStopAll, url, what, about, title = "Guests' scorecards",explicit=false }: {
  port: GuestLinkPort; guests: Array<{ id: string; name: string }>; canStopAll: boolean; url: (token: string) => string; what: string; about: string; title?: string; explicit?:boolean;
}) {
  const [tick, setTick] = useState(0);
  const [made, setMade] = useState<{ id: string; url: string; copied?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Loads once per list (callers key the list by round or tournament) and again after each change.
  const st = useLoad(() => port.list(), [tick]);
  if (!st.data) return explicit?<div className="small" role="status">{st.error?'Guest links are unavailable right now. You can try again from the Card tab.':'Preparing guest scorecards…'}</div>:null;
  const links = st.data.links;

  const act = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await f(); setTick((t) => t + 1); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const make = (g: { id: string; name: string }) => act(async () => {
    if (links.some((l) => l.pid === g.id) && !window.confirm(`Send ${g.name} a new link? The link sent before stops working.`)) return;
    setMade({ id: g.id, url: url(await port.make(g.id)) });
  });
  const stop = (g: { id: string; name: string }) => act(async () => {
    if (!window.confirm(`Turn off ${g.name}'s link? It stops working at once.`)) return;
    await port.stop(g.id);
    if (made?.id === g.id) setMade(null);
  });
  const share = async (g: { id: string; name: string }, link: string) => {
    try {
      if (navigator.share) await navigator.share({ title: 'Your scorecard', text: `${g.name}, here is ${what}:`, url: link });
      else { await navigator.clipboard.writeText(link); setMade({ id: g.id, url: link, copied: true }); }
    } catch { /* the golfer closed the share sheet */ }
  };
  const copy = async (id: string, link: string) => { try { await navigator.clipboard.writeText(link); setMade({ id, url: link, copied: true }); } catch { setErr('Could not copy. Press and hold the link to copy it.'); } };

  return (
    <section className="card" aria-label={title} style={{ marginTop: 16 }}>
      <div className="label">{title}</div>
      {guests.map((g) => {
        const l = links.find((x) => x.pid === g.id);
        return (
          <div key={g.id} style={{ padding: '8px 0', borderTop: '1px solid var(--rule)' }}>
            <div className="title">{g.name}</div>
            <div className="small muted">{l ? `Link sent by ${l.mine ? 'you' : l.by}${l.lastUsedAt ? ', opened' : ', not opened yet'}` : 'No link yet'}</div>
            <div className="btns" style={{ marginTop: 6 }}>
              <button className="btn quiet" disabled={busy} onClick={() => make(g)}>{l ? 'Send a new link' : 'Send link'}</button>
              {l && (l.mine || canStopAll) && <button className="link" disabled={busy} onClick={() => stop(g)}>Turn off</button>}
            </div>
            {made?.id === g.id && (
              <div style={{ marginTop: 8 }}>
                <label className="field"><span>{g.name}'s link</span><input readOnly value={made.url} onFocus={(e) => e.currentTarget.select()} style={{ fontSize: 13 }} /></label>
                <div className="btns" style={{ marginTop: 6 }}>
                  <button className="btn primary" onClick={() => share(g, made.url)}>Share</button>
                  <button className="btn quiet" onClick={() => copy(g.id, made.url)}>{made.copied ? 'Copied' : 'Copy'}</button>
                </div>
                <p className="small muted">Text or email it to {g.name}. Anyone with the link can see what it shows, so send it only to them.</p>
              </div>
            )}
          </div>
        );
      })}
      {err && <p className="problem">{err}</p>}
      <p className="small muted">{about}</p>
    </section>
  );
}
