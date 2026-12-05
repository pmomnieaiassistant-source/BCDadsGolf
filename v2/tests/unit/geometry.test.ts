// Course geometry: hand-worked distances, the checks a proposal must pass, provenance rules and review.
import { describe, expect, it } from 'vitest';
import { current, distanceM, geometryProblems, metresToYards, provenanceProblems, review, roundPoint, toGreen, type HoleGeometry, type Revision } from '../../src/domain/courses/geometry';

// A made-up hole near 42° N. 0.001° of latitude is 6,371,008.8 m × π/180 / 1000 = 111.195 m.
const C = { lat: 42.3, lng: -71.1 };
const north = (m: number) => ({ lat: C.lat + m / 111_195.08, lng: C.lng });
const hole = (over: Partial<HoleGeometry> = {}): HoleGeometry => ({
  hole: 7, tees: { Blue: north(-350) }, fairway: null, hazards: [],
  green: { front: north(-12), center: C, back: north(12), outline: null }, ...over,
});

describe('distances', () => {
  it('one degree along a meridian is 111,195 m; a thousandth is 111.2 m, 121.6 yards', () => {
    expect(distanceM({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195.08, 1);
    expect(distanceM({ lat: 42.300, lng: -71.1 }, { lat: 42.301, lng: -71.1 })).toBeCloseTo(111.195, 2);
    expect(metresToYards(111.195)).toBeCloseTo(121.6, 1);
    expect(distanceM(C, C)).toBe(0);
  });
  it('yards to the front, middle and back of the green from the Blue tee: 370, 383, 396', () => {
    // 338 m, 350 m and 362 m: 369.6, 382.8 and 395.9 yards
    expect(toGreen(north(-350), hole().green)).toEqual({ front: 370, center: 383, back: 396 });
    expect(toGreen(north(-350), { ...hole().green, front: null, back: null })).toEqual({ front: null, center: 383, back: null });
  });
  it('keeps six decimal places', () => {
    expect(roundPoint({ lat: 42.12345678, lng: -71.98765432 })).toEqual({ lat: 42.123457, lng: -71.987654 });
  });
});

describe('what a proposal must pass', () => {
  it('a sound hole has no problems', () => {
    expect(geometryProblems(hole())).toEqual([]);
    expect(geometryProblems(hole({ hazards: [{ kind: 'bunker', point: north(-20), outline: null, note: 'front left' }], fairway: [north(-300), north(-200), { lat: C.lat - 0.002, lng: C.lng + 0.0003 }] }))).toEqual([]);
  });
  it('says what is wrong in plain words', () => {
    expect(geometryProblems(hole({ hole: 19 }))).toContain('The hole number must be 1 to 18.');
    expect(geometryProblems(hole({ hole: 10 }), 9)).toContain('The hole number must be 1 to 9.');
    expect(geometryProblems(hole({ green: { front: null, back: null, outline: null, center: { lat: 91, lng: 0 } } }))).toEqual(['The middle of the green is needed.']);
    expect(geometryProblems(hole({ green: { ...hole().green, back: north(80) } }))).toEqual(['The back of the green is too far from its middle.']);
    expect(geometryProblems(hole({ green: { ...hole().green, outline: [C, north(5)] } }))).toEqual(['The green outline needs 3 to 200 points.']);
    expect(geometryProblems(hole({ hazards: [{ kind: 'lava' as never, point: null, outline: null, note: '' }] }))).toEqual(['Hazard 1 has an unknown kind.', 'Hazard 1 needs a point or an outline.']);
    expect(geometryProblems(hole({ tees: { Blue: north(-2000) } }))).toEqual(['Some points are too far from the green to be on this hole.']);
    expect(geometryProblems(hole({ green: { ...hole().green, front: C, back: C } }))).toEqual(['The front and back of the green are the same place.']);
  });
});

describe('provenance and review', () => {
  it('only the AI service marks a proposal as the AI’s, and always does, naming its task', () => {
    expect(provenanceProblems({ source: 'scorecard', reference: 'club card 2025', task: null }, 'member')).toEqual([]);
    expect(provenanceProblems({ source: 'ai', reference: '', task: 'geometry' }, 'member')).toEqual(['Only the AI service can mark a proposal as the AI’s.']);
    expect(provenanceProblems({ source: 'member', reference: '', task: null }, 'ai_service')).toEqual(['The AI service’s proposals are always marked as the AI’s.']);
    expect(provenanceProblems({ source: 'ai', reference: '', task: null }, 'ai_service')).toEqual(['An AI proposal names the task that made it.']);
    expect(provenanceProblems({ source: 'ai', reference: '', task: 'geometry' }, 'ai_service')).toEqual([]);
  });
  it('the newest accepted revision is the one in use; proposals wait for an admin and are decided once', () => {
    const r = (version: number, state: Revision<number>['state'], proposedBy = 'sam'): Revision<number> =>
      ({ id: `r${version}`, version, body: version, provenance: { source: 'member', reference: '', task: null }, state, proposedBy, reviewedBy: null });
    expect(current([r(1, 'accepted'), r(2, 'rejected'), r(3, 'proposed')])!.version).toBe(1);
    expect(current([r(1, 'proposed')])).toBeNull();
    const ai = { ...r(4, 'proposed', 'ai'), provenance: { source: 'ai' as const, reference: '', task: 'geometry' } };
    expect(() => review(ai, { id: 'sam', admin: false }, true)).toThrow('Only a club admin');
    const done = review(ai, { id: 'kev', admin: true }, true);
    expect(done).toMatchObject({ state: 'accepted', reviewedBy: 'kev', body: 4 });
    expect(() => review(done, { id: 'kev', admin: true }, false)).toThrow('already been reviewed');
    expect(current([r(1, 'accepted'), done])!.version).toBe(4);
  });
});
