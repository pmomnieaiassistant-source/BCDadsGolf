// Money (Home → Money): Splitwise for golf. Shared costs, bets and game stakes between members, netted into one
// balance with each person; settle up by Venmo or cash and mark it paid. Each entry has its own thread to argue it out.
// The app only records who owes whom; it never moves money. Shown only when the club's server has `ledger` on.
import { createContext, useContext, useMemo, useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { go } from '../app/router';
import { Empty, Seg, Top } from '../components/ui';
import { type LedgerBook, type LedgerEntry, type LedgerPort, type Person, type Where } from '../data/ledger';
import { balancesFor, debtsOf, isVenmo, money, parseMoney, splitEqual, STAKE_RULES, venmoUrl, type Cents } from '../domain/ledger/ledger';

const newId = () => crypto.randomUUID();
/** Where the money screens live (the design lab mounts them elsewhere). */
export const MoneyBase = createContext({ base: '/home/money', home: '/home' });
const KIND: Record<LedgerEntry['kind'], string> = { cost: 'Shared cost', bet: 'Bet', game: 'Game', payment: 'Payment' };

/** Who may be named in an entry for a round or tournament (member ids), from the caller. */
export type ContextPeople = (w: Where) => Promise<{ title: string; back: string; people: string[] }>;

export function MoneyRoutes({ port, route, contextPeople }: { port: LedgerPort; route: string[]; contextPeople: ContextPeople }) {
  const [a, b, c, d] = route;
  if (a === 'e' && b) return <EntryScreen port={port} id={b} />;
  const where: Where = c === 'round' && d ? { roundId: d } : c === 'tour' && d ? { tournamentId: d } : {};
  if (a === 'add' && (b === 'cost' || b === 'bet')) return <AddEntry port={port} kind={b} where={where} contextPeople={contextPeople} />;
  if ((a === 'round' || a === 'tour') && b) return <ContextMoney port={port} where={a === 'round' ? { roundId: b } : { tournamentId: b }} contextPeople={contextPeople} />;
  return <MoneyHome port={port} />;
}

const nameIn = (book: Pick<LedgerBook, 'people' | 'me'>) => (id: string) => (id === book.me ? 'You' : book.people.find((p) => p.id === id)?.name ?? 'A former member');
const mine = (e: LedgerEntry, me: string) => (e.status === 'void' ? 0 : e.net[me] ?? 0);

/** The little card on Home. Hidden when the ledger is switched off (the call is refused). */
export function MoneyCard({ port }: { port: LedgerPort }) {
  const M = useContext(MoneyBase);
  const st = useLoad(() => port.home(), [port]);
  if (!st.data) return null;
  const total = Object.values(balancesFor(st.data.me, st.data.entries.filter((e) => e.status !== 'void').map((e) => e.net))).reduce((x, y) => x + y, 0);
  const open = st.data.entries.filter((e) => e.kind === 'bet' && e.status === 'open').length;
  return (
    <a className="card row" href={`#${M.base}`} style={{ display: 'flex', textDecoration: 'none', color: 'inherit' }}>
      <div className="grow">
        <div className="label">Money</div>
        <div className="title">{total > 0 ? `You are owed ${money(total)}` : total < 0 ? `You owe ${money(-total)}` : 'All square'}</div>
        <div className="small muted">{open ? `${open} open bet${open > 1 ? 's' : ''} · ` : ''}Costs, bets and settling up</div>
      </div>›
    </a>
  );
}

function MoneyHome({ port }: { port: LedgerPort }) {
  const M = useContext(MoneyBase);
  const [tick, setTick] = useState(0);
  const st = useLoad(() => port.home(), [port, tick]);
  if (st.error && !st.data) return <main><Top back={`#${M.home}`} title="Money" /><Empty title="Money is not available"><p>{st.error}</p></Empty></main>;
  if (!st.data) return <main aria-busy="true"><Top back={`#${M.home}`} title="Money" /></main>;
  const book = st.data, me = book.me, nm = nameIn(book);
  const live = book.entries.filter((e) => e.status !== 'void');
  const bal = balancesFor(me, live.map((e) => e.net));
  const total = Object.values(bal).reduce((x, y) => x + y, 0);
  const open = live.filter((e) => e.kind === 'bet' && e.status === 'open');
  return (
    <main>
      <Top back={`#${M.home}`} title="Money" ctx="Who owes whom" />
      <section className="card">
        <div className="label">Overall</div>
        <div className="title" style={{ font: '600 24px var(--display)' }}>{total > 0 ? `You are owed ${money(total)}` : total < 0 ? `You owe ${money(-total)}` : 'All square'}</div>
        <div className="btns" style={{ marginTop: 10 }}>
          <a className="btn primary" href={`#${M.base}/add/cost`}>Add a cost</a>
          <a className="btn quiet" href={`#${M.base}/add/bet`}>Add a bet</a>
        </div>
      </section>
      {Object.keys(bal).length > 0 && <h2>Settle up</h2>}
      {Object.entries(bal).sort((x, y) => x[1] - y[1]).map(([id, c]) => <SettleRow key={id} port={port} me={me} who={book.people.find((p) => p.id === id) ?? { id, name: nm(id), venmo: null }} cents={c} onDone={() => setTick((t) => t + 1)} />)}
      {open.length > 0 && <><h2>Open bets</h2><EntryList entries={open} me={me} nm={nm} /></>}
      <h2>History</h2>
      {book.entries.length ? <EntryList entries={book.entries} me={me} nm={nm} /> : <p className="small muted">Nothing yet. Add a cost (beers, a cart, a green fee) or a bet. Stakes on games in a round are set on the round’s Games tab.</p>}
      <VenmoForm port={port} me={book.people.find((p) => p.id === me)} onDone={() => setTick((t) => t + 1)} />
      <p className="small muted">The Press only keeps track of who owes whom. Money changes hands outside the app: cash, Venmo, whatever you like. Mark it paid here when it does.</p>
    </main>
  );
}

function SettleRow({ port, me, who, cents, onDone }: { port: LedgerPort; me: string; who: Person; cents: Cents; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const iOwe = cents < 0, amt = Math.abs(cents);
  const paid = async () => {
    if (!window.confirm(iOwe ? `Mark that you paid ${who.name} ${money(amt)}?` : `Mark that ${who.name} paid you ${money(amt)}?`)) return;
    setBusy(true); setErr(null);
    try { await port.pay({ id: newId(), from: iOwe ? me : who.id, to: iOwe ? who.id : me, amount: amt }); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="card">
      <div className="title">{iOwe ? `You owe ${who.name} ${money(amt)}` : `${who.name} owes you ${money(amt)}`}</div>
      <div className="btns" style={{ marginTop: 8 }}>
        {iOwe && who.venmo && isVenmo(who.venmo) && <a className="btn primary" href={venmoUrl(who.venmo, amt, 'The Press: settling up')} target="_blank" rel="noopener noreferrer">Pay with Venmo</a>}
        <button className="btn quiet" disabled={busy} onClick={paid}>{iOwe ? 'I paid' : 'They paid me'}</button>
      </div>
      {iOwe && !who.venmo && <p className="small muted" style={{ marginBottom: 0 }}>{who.name} has not added a Venmo username.</p>}
      {err && <p className="problem">{err}</p>}
    </div>
  );
}

function EntryList({ entries, me, nm }: { entries: LedgerEntry[]; me: string; nm: (id: string) => string }) {
  const M = useContext(MoneyBase);
  return (
    <ul className="list card" style={{ padding: '0 14px' }}>
      {entries.map((e) => {
        const m = mine(e, me);
        const sub = e.kind === 'payment' ? `${nm(e.data.from!)} paid ${nm(e.data.to!)}` : e.kind === 'bet' && e.status === 'open' ? `${money(e.amountCents)} each · waiting for the result` : KIND[e.kind];
        return (
          <li key={e.id}><a className="row" href={`#${M.base}/e/${e.id}`}>
            <div className="grow" style={e.status === 'void' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>
              <div className="title">{e.title}</div>
              <div className="small muted">{sub}{e.context ? ` · ${e.context}` : ''}{e.comments ? ` · ${e.comments} comment${e.comments > 1 ? 's' : ''}` : ''}</div>
            </div>
            <span className="num" style={{ color: m > 0 ? 'var(--green)' : m < 0 ? 'var(--rust)' : undefined }}>{e.status === 'void' ? 'void' : m ? `${m > 0 ? '+' : '-'}${money(Math.abs(m))}` : ''}</span>
          </a></li>
        );
      })}
    </ul>
  );
}

function VenmoForm({ port, me, onDone }: { port: LedgerPort; me?: Person; onDone: () => void }) {
  const [v, setV] = useState(me?.venmo ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    const h = v.trim().replace(/^@/, '');
    if (h && !isVenmo(h)) { setMsg('A Venmo username is 5 to 30 letters, numbers, dashes or underscores.'); return; }
    try { await port.setVenmo(h || null); setMsg('Saved.'); onDone(); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section className="card" style={{ marginTop: 16 }}>
      <label className="field"><span>Your Venmo username (so others can pay you)</span><input value={v} maxLength={31} placeholder="@your-name" autoCapitalize="off" onChange={(e) => setV(e.target.value)} /></label>
      <div className="btns" style={{ marginTop: 6 }}><button className="btn quiet" onClick={save}>Save</button></div>
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}

// ------------------------------------------------------------------ one entry and its thread

function EntryScreen({ port, id }: { port: LedgerPort; id: string }) {
  const M = useContext(MoneyBase);
  const { me } = useApi();
  const [tick, setTick] = useState(0);
  const [e, setE] = useState<LedgerEntry | null>(null);
  const st = useLoad(async () => { const [x, h] = await Promise.all([port.entry(id), port.home()]); setE(x); return h; }, [port, id, tick]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (st.error && !e) return <main><Top back={`#${M.base}`} title="Money" /><Empty title="No such entry"><p>{st.error}</p></Empty></main>;
  if (!e || !st.data) return <main aria-busy="true"><Top back={`#${M.base}`} title="Money" /></main>;
  const nm = nameIn({ me: st.data.me, people: st.data.people });
  const act = async (f: () => Promise<LedgerEntry>) => { setBusy(true); setErr(null); try { setE(await f()); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } };
  const inIt = e.parties.includes(st.data.me) || e.createdBy === st.data.me;
  const back = e.roundId ? `#${M.base}/round/${e.roundId}` : e.tournamentId ? `#${M.base}/tour/${e.tournamentId}` : `#${M.base}`;
  return (
    <main>
      <Top back={back} title={e.title} ctx={`${KIND[e.kind]}${e.context ? ` · ${e.context}` : ''}`} />
      <section className="card">
        {e.kind === 'cost' && <p style={{ marginTop: 0 }}>{nm(e.data.payer!)} paid {money(e.amountCents)}, split between {Object.keys(e.data.shares ?? {}).length}.</p>}
        {e.kind === 'bet' && <p style={{ marginTop: 0 }}>{e.data.sides![0].map(nm).join(' & ')} v {e.data.sides![1].map(nm).join(' & ')} · {money(e.amountCents)} each{e.status === 'final' ? ` · ${e.data.halved ? 'halved' : `${e.data.sides![e.data.winner!]!.map(nm).join(' & ')} won`}` : ''}</p>}
        {e.kind === 'game' && <p style={{ marginTop: 0 }}>Worked out from the round’s scores at {money(e.amountCents)} a unit.</p>}
        {e.kind === 'payment' && <p style={{ marginTop: 0 }}>{nm(e.data.from!)} paid {nm(e.data.to!)} {money(e.amountCents)}.</p>}
        {e.status === 'void' ? <p className="problem">Voided: {e.voidReason}. It no longer counts.</p>
          : e.status === 'open' ? <p className="small muted">No money moves until the result is marked.</p>
          : debtsOf(e.net).map((x, i) => <div key={i} className="lead-line"><span>{nm(x.from)} {x.from === st.data!.me ? 'owe' : 'owes'} {nm(x.to)}</span><span className="num">{money(x.cents)}</span></div>)}
        {e.kind === 'bet' && e.status !== 'void' && inIt && (
          <div style={{ marginTop: 10 }}>
            <div className="label">{e.status === 'open' ? 'Who won?' : 'Change the result'}</div>
            <div className="btns" style={{ marginTop: 6 }}>
              {[0, 1].map((s) => <button key={s} className="btn quiet" disabled={busy} onClick={() => act(() => port.settle(e.id, s as 0 | 1))}>{e.data.sides![s]!.map(nm).join(' & ')}</button>)}
              <button className="btn quiet" disabled={busy} onClick={() => act(() => port.settle(e.id, null))}>Halved</button>
            </div>
          </div>
        )}
        {e.status !== 'void' && e.createdBy === st.data.me && (
          <p style={{ marginBottom: 0 }}><button className="link" disabled={busy} onClick={() => { const r = window.prompt('Why void it? Everyone in it will see this.'); if (r?.trim()) void act(() => port.void(e.id, r.trim().slice(0, 200))); }}>Void this entry</button></p>
        )}
      </section>
      <h2>Comments</h2>
      {(e.thread ?? []).length === 0 && <p className="small muted">Nothing said yet. If something is wrong, say so here.</p>}
      {(e.thread ?? []).map((c) => (
        <div key={c.id} className={c.by ? 'card' : undefined} style={c.by ? { padding: '10px 14px' } : { margin: '6px 0' }}>
          {c.by ? <><div className="small"><b>{c.by === me.id || c.by === st.data!.me ? 'You' : c.name}</b> <span className="muted">{new Date(c.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div><div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.body}</div></>
            : <div className="small muted">{c.body}</div>}
        </div>
      ))}
      {e.status !== 'void' && (
        <div style={{ marginTop: 10 }}>
          <label className="field"><span>Add a comment</span><textarea value={body} maxLength={500} rows={2} onChange={(x) => setBody(x.target.value)} style={{ width: '100%' }} /></label>
          <div className="btns" style={{ marginTop: 6 }}><button className="btn primary" disabled={busy || !body.trim()} onClick={() => act(async () => { const x = await port.comment(e.id, body.trim()); setBody(''); return x; })}>Send</button></div>
        </div>
      )}
      {err && <p className="problem">{err}</p>}
      <p><button className="link" onClick={() => setTick((t) => t + 1)}>Refresh</button></p>
    </main>
  );
}

// ------------------------------------------------------------------ adding a cost or a bet

function AddEntry({ port, kind, where, contextPeople }: { port: LedgerPort; kind: 'cost' | 'bet'; where: Where; contextPeople: ContextPeople }) {
  const M = useContext(MoneyBase);
  const st = useLoad(async () => {
    const book = await port.home();
    const ctx = where.roundId || where.tournamentId ? await contextPeople(where) : null;
    return { book, ctx };
  }, [port, where.roundId, where.tournamentId]);
  if (st.error && !st.data) return <main><Top back={`#${M.base}`} title={kind === 'cost' ? 'Add a cost' : 'Add a bet'} /><Empty title="Money is not available"><p>{st.error}</p></Empty></main>;
  if (!st.data) return <main aria-busy="true"><Top back={`#${M.base}`} title={kind === 'cost' ? 'Add a cost' : 'Add a bet'} /></main>;
  const { book, ctx } = st.data;
  const people = ctx ? book.people.filter((p) => ctx.people.includes(p.id)) : book.people;
  const back = where.roundId ? `#${M.base}/round/${where.roundId}` : where.tournamentId ? `#${M.base}/tour/${where.tournamentId}` : `#${M.base}`;
  return kind === 'cost' ? <CostForm port={port} me={book.me} people={people} where={where} back={back} ctx={ctx?.title} /> : <BetForm port={port} me={book.me} people={people} where={where} back={back} ctx={ctx?.title} />;
}

const label = (p: Person, me: string) => (p.id === me ? 'You' : p.name);

function CostForm({ port, me, people, where, back, ctx }: { port: LedgerPort; me: string; people: Person[]; where: Where; back: string; ctx?: string }) {
  const M = useContext(MoneyBase);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [payer, setPayer] = useState(me);
  const [among, setAmong] = useState<string[]>(() => (where.roundId || where.tournamentId ? people.map((p) => p.id) : [me]));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const preview = useMemo(() => { try { return among.length ? splitEqual(parseMoney(amount), among) : null; } catch { return null; } }, [amount, among]);
  const toggle = (id: string) => setAmong((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const save = async () => {
    setErr(null);
    try {
      const amt = parseMoney(amount);
      if (!title.trim()) throw new Error('Say what it was for, for example Beers.');
      if (!among.length) throw new Error('Pick who is splitting it.');
      setBusy(true);
      const e = await port.addCost({ id: newId(), title: title.trim(), amount: amt, payer, shares: splitEqual(amt, among), ...where });
      go(`${M.base}/e/${e.id}`, true);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <main>
      <Top back={back} title="Add a cost" ctx={ctx ?? 'Split evenly'} />
      <label className="field"><span>What for</span><input value={title} maxLength={80} placeholder="Beers" onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field"><span>Amount</span><input value={amount} inputMode="decimal" placeholder="$0.00" onChange={(e) => setAmount(e.target.value)} /></label>
      <label className="field"><span>Who paid</span><select value={payer} onChange={(e) => setPayer(e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{label(p, me)}</option>)}</select></label>
      <div className="label" style={{ marginTop: 12 }}>Split between</div>
      <div className="card" style={{ padding: '4px 14px' }}>
        {people.map((p) => (
          <label key={p.id} className="check" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--rule)' }}>
            <input type="checkbox" checked={among.includes(p.id)} onChange={() => toggle(p.id)} />
            <span className="grow">{label(p, me)}</span>
            <span className="num muted">{preview?.[p.id] != null ? money(preview[p.id]!) : ''}</span>
          </label>
        ))}
      </div>
      {err && <p className="problem">{err}</p>}
      <button className="btn primary block" style={{ marginTop: 12 }} disabled={busy} onClick={save}>Add it</button>
      <p className="small muted">It counts straight away. Everyone in it{ctx ? `, and everyone in ${ctx},` : ''} can see it and comment.</p>
    </main>
  );
}

function BetForm({ port, me, people, where, back, ctx }: { port: LedgerPort; me: string; people: Person[]; where: Where; back: string; ctx?: string }) {
  const M = useContext(MoneyBase);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [side, setSide] = useState<Record<string, '0' | '1' | 'out'>>(() => ({ [me]: '0' }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sides: [string[], string[]] = [people.filter((p) => side[p.id] === '0').map((p) => p.id), people.filter((p) => side[p.id] === '1').map((p) => p.id)];
  const save = async () => {
    setErr(null);
    try {
      const amt = parseMoney(amount);
      if (!title.trim()) throw new Error('Say what the bet is, for example Back nine, or Closest to the pin on 7.');
      if (!sides[0].length || !sides[1].length) throw new Error('Put someone on each side.');
      setBusy(true);
      const e = await port.addBet({ id: newId(), title: title.trim(), amount: amt, sides, ...where });
      go(`${M.base}/e/${e.id}`, true);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <main>
      <Top back={back} title="Add a bet" ctx={ctx} />
      <label className="field"><span>The bet</span><input value={title} maxLength={80} placeholder="Back nine" onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field"><span>Stake, each</span><input value={amount} inputMode="decimal" placeholder="$0.00" onChange={(e) => setAmount(e.target.value)} /></label>
      <div className="label" style={{ marginTop: 12 }}>Sides</div>
      <div className="card" style={{ padding: '4px 14px' }}>
        {people.map((p) => (
          <div key={p.id} style={{ padding: '8px 0', borderTop: '1px solid var(--rule)' }}>
            <div className="title" style={{ marginBottom: 6 }}>{label(p, me)}</div>
            <Seg label={`${p.name}'s side`} value={side[p.id] ?? 'out'} options={[['out', 'Not in it'], ['0', 'Side 1'], ['1', 'Side 2']]} onChange={(v) => setSide((s) => ({ ...s, [p.id]: v }))} />
          </div>
        ))}
      </div>
      <p className="small">Side 1: {sides[0].map((id) => label(people.find((p) => p.id === id)!, me)).join(', ') || 'nobody yet'} · Side 2: {sides[1].map((id) => label(people.find((p) => p.id === id)!, me)).join(', ') || 'nobody yet'}</p>
      {err && <p className="problem">{err}</p>}
      <button className="btn primary block" style={{ marginTop: 12 }} disabled={busy} onClick={save}>Add the bet</button>
      <p className="small muted">The losers each pay their stake; the winners share it. Anyone in the bet marks who won.</p>
    </main>
  );
}

// ------------------------------------------------------------------ a round's or a tournament's money

function ContextMoney({ port, where, contextPeople }: { port: LedgerPort; where: Where; contextPeople: ContextPeople }) {
  const M = useContext(MoneyBase);
  const st = useLoad(async () => {
    if (where.roundId) await port.postGames(where.roundId).catch(() => undefined); // a finished round's game money (safe to repeat)
    return { book: await port.forContext(where), ctx: await contextPeople(where) };
  }, [port, where.roundId, where.tournamentId]);
  if (st.error && !st.data) return <main><Top back={`#${M.base}`} title="Money" /><Empty title="Money is not available"><p>{st.error}</p></Empty></main>;
  if (!st.data) return <main aria-busy="true"><Top back={`#${M.base}`} title="Money" /></main>;
  const { book, ctx } = st.data, nm = nameIn(book);
  const tail = where.roundId ? `round/${where.roundId}` : `tour/${where.tournamentId}`;
  const live = book.entries.filter((e) => e.status !== 'void');
  const bal = balancesFor(book.me, live.map((e) => e.net));
  return (
    <main>
      <Top back={ctx.back} title="Costs and bets" ctx={ctx.title} />
      <div className="btns" style={{ margin: '8px 0 12px' }}>
        <a className="btn primary" href={`#${M.base}/add/cost/${tail}`}>Add a cost</a>
        <a className="btn quiet" href={`#${M.base}/add/bet/${tail}`}>Add a bet</a>
      </div>
      {Object.keys(bal).length > 0 && (
        <section className="card">
          <div className="label">Your money from this {where.roundId ? 'round' : 'tournament'}</div>
          {Object.entries(bal).map(([id, c]) => <div key={id} className="lead-line"><span>{c > 0 ? `${nm(id)} owes you` : `You owe ${nm(id)}`}</span><span className="num">{money(Math.abs(c))}</span></div>)}
          <p className="small muted" style={{ marginBottom: 0 }}>Settle up from Home → Money: it nets everything out.</p>
        </section>
      )}
      {book.entries.length ? <EntryList entries={book.entries} me={book.me} nm={nm} /> : <p className="small muted">Nothing yet. Everyone in this {where.roundId ? 'round' : 'tournament'} sees what is added here.</p>}
    </main>
  );
}

/** On a round's Games tab: the stake on each game (the scorekeeper sets it while the round is on) and a link to the
 *  round's costs and bets. Hidden when the ledger is off. */
export function RoundMoney({ port, roundId, live, keeper, games }: { port: LedgerPort; roundId: string; live: boolean; keeper: boolean; games: Array<{ id: string; formatId: string; name: string; allMembers: boolean }> }) {
  const M = useContext(MoneyBase);
  const [tick, setTick] = useState(0);
  const st = useLoad(() => port.forContext({ roundId }), [port, roundId, tick]);
  const [editing, setEditing] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState('');
  if (!st.data) return null;
  const stakes = new Map((st.data.stakes ?? []).map((x) => [x.gameId, x.cents]));
  const can = games.filter((g) => STAKE_RULES[g.formatId]);
  const save = async (gameId: string, cents: Cents | null) => {
    setErr('');
    try { await port.setStake(roundId, gameId, cents); setEditing(null); setTick((t) => t + 1); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <section className="card">
      <div className="label">Money</div>
      {can.map((g) => {
        const c = stakes.get(g.id);
        return (
          <div key={g.id} style={{ padding: '6px 0' }}>
            <div className="lead-line"><span>{g.name}</span><span className="num">{c ? `${money(c)} ${STAKE_RULES[g.formatId]!.per}` : 'No stake'}</span></div>
            {keeper && live && editing !== g.id && (g.allMembers
              ? <button className="btn quiet" onClick={() => { setEditing(g.id); setAmount(c ? (c / 100).toFixed(2) : ''); }}>{c ? 'Change the stake' : 'Put money on it'}</button>
              : <p className="small muted" style={{ margin: 0 }}>A stake needs every golfer in the game to be a member.</p>)}
            {editing === g.id && (
              <div>
                <label className="field"><span>Stake, {STAKE_RULES[g.formatId]!.per}</span><input value={amount} inputMode="decimal" placeholder="$0.00" onChange={(e) => setAmount(e.target.value)} /></label>
                <div className="btns">
                  <button className="btn primary" onClick={() => { try { void save(g.id, parseMoney(amount)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }}>Save</button>
                  {c ? <button className="btn quiet" onClick={() => void save(g.id, null)}>No stake</button> : null}
                  <button className="btn quiet" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {err && <p className="small" role="alert" style={{ color: 'var(--rust)' }}>{err}</p>}
      <p className="small muted">{can.length ? 'When the round is finished, each staked game’s money goes into everyone’s balance. ' : ''}Beers, carts and side bets go in the round’s costs and bets.</p>
      <a className="btn quiet block" href={`#${M.base}/round/${roundId}`}>Costs and bets for this round</a>
    </section>
  );
}
