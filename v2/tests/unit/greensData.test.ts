// The club's green data (data/course-geometry/club-greens.json, from OpenStreetMap) passes the app's own geometry
// checks, covers every hole of every library course, and agrees with the earlier pilot file where both exist.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { distanceM, geometryProblems, type HoleGeometry } from '../../src/domain/courses/geometry';

const root = join(__dirname, '../../..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
type File = { source: string; courses: Array<{ name: string; holes: Array<{ hole: number; body: HoleGeometry }> }> };
const greens = read('data/course-geometry/club-greens.json') as File;
const cards = read('data/courses/courses.json') as Array<{ name: string; par: number[] }>;

describe('club greens data', () => {
  it('credits OpenStreetMap', () => expect(greens.source).toContain('OpenStreetMap contributors, ODbL'));

  it('has every hole of every library course, once', () => {
    for (const card of cards) {
      const c = greens.courses.find((x) => x.name === card.name);
      expect(c?.holes.map((h) => h.hole), card.name).toEqual(card.par.map((_, i) => i + 1));
    }
  });

  it('every hole passes the app’s geometry checks, and its green is a believable size', () => {
    for (const c of greens.courses) for (const h of c.holes) {
      const n = (cards.find((x) => x.name === c.name)?.par.length ?? 18) as 9 | 18;
      expect(geometryProblems(h.body, n), `${c.name} ${h.hole}`).toEqual([]);
      const depth = distanceM(h.body.green.front!, h.body.green.back!);
      expect(depth, `${c.name} ${h.hole} depth`).toBeGreaterThan(8);
      expect(depth, `${c.name} ${h.hole} depth`).toBeLessThan(70);
    }
  });

  it('no two holes on a course share a green', () => {
    for (const c of greens.courses) for (const a of c.holes) for (const b of c.holes) {
      if (a.hole < b.hole) expect(distanceM(a.body.green.center, b.body.green.center), `${c.name} ${a.hole}/${b.hole}`).toBeGreaterThan(15);
    }
  });

  it('agrees with the pilot file within a few metres', () => {
    const pilot = read('data/course-geometry/ma-pilot.json') as File;
    for (const c of pilot.courses) for (const h of c.holes) {
      const mine = greens.courses.find((x) => x.name === c.name)!.holes.find((x) => x.hole === h.hole)!;
      expect(distanceM(mine.body.green.center, h.body.green.center), `${c.name} ${h.hole}`).toBeLessThan(5);
    }
  });
});

describe('finding a green from a hole path (hand-worked, flat metres)', async () => {
  // @ts-expect-error plain JavaScript build script
  const { greenForPath, centroid } = await import('../../scripts/greens-from-osm.mjs');
  // A 20 m square green centred 100 m north of the tee; the path ends 5 m short of its middle.
  const square = [{ x: -10, y: 90 }, { x: 10, y: 90 }, { x: 10, y: 110 }, { x: -10, y: 110 }];
  it('middle is the area centre; front and back lie along the approach', () => {
    expect(centroid(square)).toEqual({ x: 0, y: 100 });
    const got = greenForPath([{ x: 0, y: 0 }, { x: 0, y: 95 }], [square]);
    expect(got.center).toEqual({ x: 0, y: 100 });
    expect(got.front.y).toBeCloseTo(90); expect(got.back.y).toBeCloseTo(110);
  });
  it('no green near the end of the path: left out, not guessed', () => {
    expect(greenForPath([{ x: 0, y: 0 }, { x: 0, y: 300 }], [square]).reason).toBe('no green at the end of the hole path');
  });
});
