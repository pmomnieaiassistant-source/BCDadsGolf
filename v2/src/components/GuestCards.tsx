// On a round's Card tab, for the scorekeeper and members playing: send each guest a link to their own scorecard.
// Shown only when the club's server has guest scorecards switched on (the list call is refused otherwise).
import { useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { guestUrl } from '../data/guest';
import type { Participant, Round } from '../domain/round/round';

export function GuestCards({ r }: { r: Round }) {
  const { api, me } = useApi();
  const [tick, setTick] = useState(0);
  const [made, setMade] = useState<{ pid: string; url: string; copied?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const guests = r.participants.filter((p) => p.kind === 'guest');
  const may = r.createdBy === me.id || r.participants.some((p) => p.kind === 'member' && p.memberId === me.id);
  const st = useLoad(async () => (api.guestLinks && guests.length && may ? api.guestLinks(r.id) : null), [api, r.id, tick, guests.length, may]);
  if (!st.data || !api.makeGuestLink) return null;
  const links = st.data.links;

  const act = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await f(); setTick((t) => t + 1); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const make = (p: Participant) => act(async () => {
    if (links.some((l) => l.pid === p.id) && !window.confirm(`Send ${p.name} a new link? The link sent before stops working.`)) return;
    setMade({ pid: p.id, url: guestUrl(await api.makeGuestLink!(r.id, p.id)) });
  });
  const stop = (p: Participant) => act(async () => {
    if (!window.confirm(`Turn off ${p.name}'s link? It stops working at once.`)) return;
    await api.stopGuestLink!(r.id, p.id);
    if (made?.pid === p.id) setMade(null);
  });
  const share = async (p: Participant, url: string) => {
    try {
      if (navigator.share) await navigator.share({ title: 'Your scorecard', text: `${p.name}, here is your scorecard for ${r.layout.courseName}. Enter your scores and follow the games:`, url });
      else { await navigator.clipboard.writeText(url); setMade({ pid: p.id, url, copied: true }); }
    } catch { /* the golfer closed the share sheet */ }
  };
  const copy = async (pid: string, url: string) => { try { await navigator.clipboard.writeText(url); setMade({ pid, url, copied: true }); } catch { setErr('Could not copy. Press and hold the link to copy it.'); } };

  return (
    <section className="card" aria-label="Guests' scorecards" style={{ marginTop: 16 }}>
      <div className="label">Guests' scorecards</div>
      {guests.map((p) => {
        const l = links.find((x) => x.pid === p.id);
        const mayStop = l && (l.mine || r.createdBy === me.id);
        return (
          <div key={p.id} style={{ padding: '8px 0', borderTop: '1px solid var(--rule)' }}>
            <div className="row" style={{ minHeight: 0, padding: 0 }}>
              <div className="grow">
                <div className="title">{p.name}</div>
                <div className="small muted">{l ? `Link sent by ${l.mine ? 'you' : l.by}${l.lastUsedAt ? ', opened' : ', not opened yet'}` : 'No link yet'}</div>
              </div>
            </div>
            <div className="btns" style={{ marginTop: 6 }}>
              <button className="btn quiet" disabled={busy} onClick={() => make(p)}>{l ? 'Send a new link' : 'Send scorecard link'}</button>
              {mayStop && <button className="link" disabled={busy} onClick={() => stop(p)}>Turn off</button>}
            </div>
            {made?.pid === p.id && (
              <div style={{ marginTop: 8 }}>
                <label className="field"><span>{p.name}'s link</span><input readOnly value={made.url} onFocus={(e) => e.currentTarget.select()} style={{ fontSize: 13 }} /></label>
                <div className="btns" style={{ marginTop: 6 }}>
                  <button className="btn primary" onClick={() => share(p, made.url)}>Share</button>
                  <button className="btn quiet" onClick={() => copy(p.id, made.url)}>{made.copied ? 'Copied' : 'Copy'}</button>
                </div>
                <p className="small muted">Text or email it to {p.name}. Anyone with the link can see this round, so send it only to them.</p>
              </div>
            )}
          </div>
        );
      })}
      {err && <p className="problem">{err}</p>}
      <p className="small muted">A guest sees everyone's card and the games, and enters only their own scores. No sign-in. Links stop working 30 days after the round is finished.</p>
    </section>
  );
}
