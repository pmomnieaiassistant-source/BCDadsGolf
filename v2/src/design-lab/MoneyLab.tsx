// Design lab: the money ledger with made-up golfers, in memory. Nothing is saved anywhere.
import { useEffect, useMemo, useState } from 'react';
import { FakeLedger } from '../data/ledger';
import { MoneyBase, MoneyCard, MoneyRoutes, RoundMoney, type ContextPeople } from '../screens/Money';
import { Top } from '../components/ui';

const ME = 'lab-me', OLIVE = 'lab-olive', BEN = 'lab-ben', CASS = 'lab-cass';
const PEOPLE = [{ id: ME, name: 'Alex Lab', venmo: 'alex-lab' }, { id: OLIVE, name: 'Olive Fairway', venmo: 'olive-fw' }, { id: BEN, name: 'Ben Bunker', venmo: null }, { id: CASS, name: 'Cass Putter', venmo: 'cass-p' }];
const ROUND = 'lab-round', TOUR = 'lab-tour';
const ALL = [ME, OLIVE, BEN, CASS];

async function seed(): Promise<FakeLedger> {
  const l = new FakeLedger(PEOPLE, ME, { round: () => ALL, tour: () => ALL });
  await l.addCost({ id: 'c1', title: 'Beers at the turn', amount: 4800, payer: ME, shares: { [ME]: 1200, [OLIVE]: 1200, [BEN]: 1200, [CASS]: 1200 }, roundId: ROUND });
  const b = await l.addBet({ id: 'b1', title: 'Closest to the pin on 7', amount: 1000, sides: [[ME], [OLIVE]], roundId: ROUND });
  await l.as(OLIVE).settle(b.id, 1);
  await l.as(BEN).comment(b.id, 'Olive was closer, I saw it.');
  await l.addBet({ id: 'b2', title: 'Long drive on 12', amount: 500, sides: [[ME, CASS], [BEN]], tournamentId: TOUR });
  await l.as(CASS).addCost({ id: 'c2', title: 'Range balls', amount: 1500, payer: CASS, shares: { [ME]: 750, [CASS]: 750 } });
  await l.setStake(ROUND, 'g1', 500);
  return l;
}

const people: ContextPeople = async (w) => ({ title: w.roundId ? 'Harbor Links · 2026-12-05' : 'Harbor Cup', back: '#/design-lab/money', people: ALL });

export function MoneyLab({ route }: { route: string[] }) {
  const ready = useMemo(() => seed(), []);
  return <MoneyLabInner ready={ready} route={route} />;
}

function MoneyLabInner({ ready, route }: { ready: Promise<FakeLedger>; route: string[] }) {
  const [l, setL] = useState<FakeLedger | null>(null);
  useEffect(() => { void ready.then(setL); }, [ready]);
  if (!l) return null;
  if (route[0] === 'start') return (
    <main>
      <Top back="#/design-lab" title="Money on Home and on a round" />
      <MoneyBase.Provider value={{ base: '/design-lab/money', home: '/design-lab' }}>
        <MoneyCard port={l} />
        <RoundMoney port={l} roundId={ROUND} live keeper games={[{ id: 'g1', formatId: 'match', name: 'Match play', allMembers: true }, { id: 'g2', formatId: 'skins', name: 'Skins', allMembers: true }, { id: 'g3', formatId: 'vegas', name: 'Vegas', allMembers: false }]} />
      </MoneyBase.Provider>
    </main>
  );
  return <MoneyBase.Provider value={{ base: '/design-lab/money', home: '/design-lab' }}><MoneyRoutes port={l} route={route} contextPeople={people} /></MoneyBase.Provider>;
}
