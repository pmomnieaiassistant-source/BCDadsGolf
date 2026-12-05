// The synthetic course library used by the local backend and the design lab. Made-up courses; no real data.
import type { Course } from '../../data/backend';
import { harborBlue, harborHoles, meadowGreen, meadowHoles, pineHoles, pineWhite } from './courses';

const shorter = (holes: typeof harborHoles, pct: number, id: string) => holes.map((h) => ({ ...h, yards: h.yards ? Math.round((h.yards * pct) / 5) * 5 : null, id: h.id, _t: id }));
const strip = <T extends { _t?: string }>(hs: T[]) => hs.map(({ _t, ...h }) => h);

export const COURSES: Course[] = [
  {
    id: 'harbor', name: 'Harbor Links', place: 'Sample course', verified: true,
    tees: [
      { tee: harborBlue, holes: harborHoles },
      { tee: { teeId: 'harbor-white', name: 'White', holes: 18, rating: 69.4, slope: 124, par: 72 }, holes: strip(shorter(harborHoles, 0.92, 'w')) },
    ],
  },
  { id: 'pine', name: 'Pine Ridge', place: 'Sample course', verified: true, tees: [{ tee: pineWhite, holes: pineHoles }] },
  { id: 'meadow', name: 'Meadow Nine', place: 'Sample nine-hole course', verified: true, tees: [{ tee: meadowGreen, holes: meadowHoles }] },
  {
    id: 'cove', name: 'Cove Point', place: 'Sample course with a 4/5 hole', verified: false,
    tees: [
      { tee: { teeId: 'cove-blue', name: 'Blue', holes: 18, rating: 70.1, slope: 128, par: 71 }, holes: pineHoles.map((h, i) => ({ ...h, id: `cove-h${i + 1}`, altPar: i === 17 ? 5 : null })) },
      // Rated both ways: par 71 with the 18th as a 4, par 72 with it as a 5.
      { tee: { teeId: 'cove-black', name: 'Black', holes: 18, rating: 72.0, slope: 134, par: 71, long: { rating: 72.3, slope: 136, par: 72 } }, holes: pineHoles.map((h, i) => ({ ...h, id: `cove-h${i + 1}`, altPar: i === 17 ? 5 : null })) },
    ],
  },
];
