// Lab: scheduled rounds. A made-up tournament with a singles match (played from a round) and a foursomes match (kept
// on the match card), shown on Play, in round setup and on the match card. Synthetic golfers; nothing is saved.
import { useEffect, useMemo, useState } from 'react';
import { BackendCtx, useApi, useLoad } from '../app/backend';
import { makeSchedule } from '../app/schedule';
import { MemoryKV } from '../data/kv';
import { LocalBackend } from '../data/local';
import { FakeTournaments } from '../data/tournaments';
import type { Me } from '../data/backend';
import { PlayHome } from '../screens/PlayHome';
import { Setup } from '../screens/Setup';
import { MatchCard } from '../screens/Tournaments';
import { LAB_ME } from './fixtures';

const PEOPLE: Me[] = [{ ...LAB_ME }, { id: 'kev', name: 'Kev Links', index: 9.8 }, { id: 'sam', name: 'Sam Bunker', index: 18.1 }, { id: 'pat', name: 'Pat Green', index: 6.3 }] as Me[];
class LabClub extends LocalBackend { async members() { return PEOPLE; } }
const today = new Date().toISOString().slice(0, 10);
const tours = new FakeTournaments('lab-me');
const ready = tours.create({
  name: 'Spring Cup', startDate: today, endDate: today,
  teams: [{ name: 'Red', captain: 'lab-me', players: ['lab-me', 'sam'] }, { name: 'Blue', captain: 'kev', players: ['kev', 'pat'] }],
  sessions: [
    { id: 's1', name: 'Singles', date: today, format: 'singles', holes: 'front', points: 1, matches: [{ id: 'm1', sides: [['lab-me'], ['kev']], result: null }] },
    { id: 's2', name: 'Foursomes', date: today, format: 'foursomes', holes: 'front', points: 1, matches: [{ id: 'm2', sides: [['lab-me', 'sam'], ['kev', 'pat']], result: null }] },
  ],
} as never).then(async (v) => { for (const [h, w] of [[1, 0], [2, 'h'], [3, 1], [4, 0]] as const) await tours.card(v.tournament.id, 'm2', h, w); return v.tournament.id; });

export function ScheduleLab({ route }: { route: string[] }) {
  const parent = useApi();
  const [api, setApi] = useState<LocalBackend | null>(null);
  useEffect(() => { const kv = new MemoryKV(); void kv.set('me', JSON.stringify(LAB_ME)).then(() => setApi(new LabClub(kv))); }, []);
  const tid = useLoad(() => ready, []);
  const schedule = useMemo(() => (api ? makeSchedule({ me: 'lab-me', members: async () => PEOPLE, tournaments: tours }) : undefined), [api]);
  const plans = useLoad(async () => (schedule ? schedule.load() : []), [schedule]);
  if (!api || !tid.data || !schedule || !plans.data) return <main aria-busy="true" />;
  const env = { tournaments: tours, base: '#/design-lab/scheduled', me: 'lab-me', name: (id: string) => PEOPLE.find((p) => p.id === id)?.name ?? 'A member', members: PEOPLE };
  let screen = <PlayHome schedule={schedule} />;
  if (route[0] === 'setup') screen = <Setup plan={plans.data.find((p) => p.game)} schedule={schedule} />;
  if (route[0] === 'card') screen = <MatchCard env={env} id={tid.data} matchId="m2" />;
  return <BackendCtx.Provider value={{ api, me: LAB_ME, setMe: parent.setMe }}>{screen}</BackendCtx.Provider>;
}
