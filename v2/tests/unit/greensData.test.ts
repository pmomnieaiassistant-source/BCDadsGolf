// The club's green data (data/course-geometry/club-greens.json, from OpenStreetMap) passes the app's own geometry
// checks, covers every hole of every library course, and agrees with the earlier pilot file where both exist.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { distanceM, geometryProblems, type HoleGeometry, type LatLng } from '../../src/domain/courses/geometry';

const root = join(__dirname, '../../..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
type File = { source: string; courses: Array<{ name: string; holes: Array<{ hole: number; body: HoleGeometry }> }> };
const greens = read('data/course-geometry/club-greens.json') as File;
const cards = read('data/courses/courses.json') as Array<{ name: string; par: number[]; tees: Array<{ tee: string; yards: number[] }> }>;
const yd = (a: LatLng, b: LatLng) => distanceM(a, b) / 0.9144;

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

  it('every tee is one of the card’s tees, no farther from the middle of the green than its yardage allows', () => {
    let count = 0;
    for (const c of greens.courses) {
      const card = cards.find((x) => x.name === c.name)!;
      for (const h of c.holes) for (const [name, p] of Object.entries(h.body.tees ?? {})) {
        count++;
        const tee = card.tees.find((t) => t.tee === name);
        expect(tee, `${c.name} ${h.hole} ${name}`).toBeDefined();
        const straight = yd(p, h.body.green.center), want = tee!.yards[h.hole - 1]!;
        // Straight-line can be shorter than the card (doglegs), never much longer.
        expect(straight, `${c.name} ${h.hole} ${name}`).toBeLessThan(want + 20);
        expect(straight, `${c.name} ${h.hole} ${name}`).toBeGreaterThan(want * 0.6);
      }
    }
    expect(count).toBeGreaterThan(800);
  });

  it('one tee box never carries tees more than 20 yards apart on the card', () => {
    for (const c of greens.courses) {
      const card = cards.find((x) => x.name === c.name)!;
      for (const h of c.holes) {
        const byBox = new Map<string, number[]>();
        for (const [name, p] of Object.entries(h.body.tees ?? {})) {
          const k = `${p.lat},${p.lng}`;
          byBox.set(k, [...(byBox.get(k) ?? []), card.tees.find((t) => t.tee === name)!.yards[h.hole - 1]!]);
        }
        for (const ys of byBox.values()) expect(Math.max(...ys) - Math.min(...ys), `${c.name} ${h.hole}`).toBeLessThanOrEqual(20);
      }
    }
  });
});

describe('matching tee boxes to the card (hand-worked, flat metres)', async () => {
  // @ts-expect-error plain JavaScript build script
  const { teesForPath } = await import('../../scripts/greens-from-osm.mjs');
  // A straight hole: the path runs from (0,0) north to (0,300); the green's middle is 10 m beyond, so 310 m (339 yd)
  // from the path start. Boxes at 0 m, 30 m and 60 m up the path: 339, 306 and 273 yd.
  const path = [{ x: 0, y: 0 }, { x: 0, y: 300 }], middle = { x: 0, y: 310 };
  const boxes = [{ x: 0, y: 0 }, { x: 0, y: 30 }, { x: 0, y: 60 }];
  it('each tee takes the box nearest its yardage; a tee with no box near its yardage is left out', () => {
    const { tees, diffs } = teesForPath(path, middle, boxes, { Blue: 340, White: 305, Red: 230 });
    expect(tees).toEqual({ Blue: boxes[0], White: boxes[1] });
    expect(diffs).toEqual({ Blue: -1, White: 1 });
  });
  it('a box beside the path counts its distance to the path', () => {
    // 20 m off the path start: 20 + 310 = 330 m = 361 yd.
    expect(teesForPath(path, middle, [{ x: 20, y: 0 }], { Back: 360 }).diffs).toEqual({ Back: 1 });
  });
  it('tees close on the card may share a box; far-apart tees that fit one box equally are both left out', () => {
    expect(Object.keys(teesForPath(path, middle, boxes, { Blue: 340, White: 330 }).tees)).toEqual(['Blue', 'White']);
    // One box at 306 yd (280 m). 292 and 320 are both 14 yd off, within the limit, but 28 yd apart on the card.
    expect(teesForPath(path, middle, [boxes[1]], { White: 292, Blue: 320 }).tees).toEqual({});
    // 300 is 6 yd off and 321 is 15 yd off (within 5% of 321): the box keeps the better fit.
    expect(teesForPath(path, middle, [boxes[1]], { White: 300, Blue: 321 }).tees).toEqual({ White: boxes[1] });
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
