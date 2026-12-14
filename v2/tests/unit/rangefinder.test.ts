// Hand-worked: along a meridian, 0.001 degrees of latitude is 6,371,008.8 m x pi/180 x 0.001 = 111.195 m = 121.6 yd.
import { describe, expect, it } from 'vitest';
import { fixAge, greenFor, rangeReading, type CourseGeometryView } from '../../src/domain/courses/rangefinder';
import type { HoleGeometry } from '../../src/domain/courses/geometry';

const lng = -71;
const hole = (n: number, front = true): HoleGeometry => ({
  hole: n, tees: {}, fairway: null, hazards: [],
  green: { center: { lat: 42.001, lng }, front: front ? { lat: 42.0005, lng } : null, back: front ? { lat: 42.0015, lng } : null, outline: null },
});
const at = Date.parse('2026-06-01T10:00:00Z');
const me = (accuracyM = 6, lat = 42) => ({ lat, lng, accuracyM, at });

describe('green yardages', () => {
  it('front, centre and back from a good fix', () => {
    // 55.6 m = 60.8 yd; 111.2 m = 121.6 yd; 166.8 m = 182.4 yd. Accuracy 6 m = 6.6 yd.
    expect(rangeReading(me(), hole(1))).toEqual({ kind: 'yards', accuracyYd: 7, yards: { front: 61, center: 122, back: 182 } });
  });
  it('centre only when the front and back are not known', () => {
    expect(rangeReading(me(), hole(1, false))).toEqual({ kind: 'yards', accuracyYd: 7, yards: { front: null, center: 122, back: null } });
  });
  it('a rough fix shows no numbers', () => {
    expect(rangeReading(me(30), hole(1)).kind).toBe('yards');
    expect(rangeReading(me(31), hole(1))).toEqual({ kind: 'rough', accuracyYd: 34 });
    expect(rangeReading(me(NaN), hole(1)).kind).toBe('rough');
  });
  it('far from the green says so instead of giving a club number', () => {
    // From 41.994: 0.007 degrees = 778.4 m = 851 yd.
    expect(rangeReading(me(6, 41.994), hole(1))).toEqual({ kind: 'far', yards: 851 });
  });
});

describe('matching a hole', () => {
  const view: CourseGeometryView = { courseId: 'c', holes: [{ hole: 1, body: hole(1) }, { hole: 3, body: hole(3) }] };
  it('by hole number only, never a neighbour', () => {
    expect(greenFor(view, 1)?.hole).toBe(1);
    expect(greenFor(view, 2)).toBeNull();
    expect(greenFor(view, 10)).toBeNull();
    expect(greenFor(null, 1)).toBeNull();
  });
});

describe('age of a reading', () => {
  it('in plain words', () => {
    expect(fixAge(at, at + 2000)).toBe('just now');
    expect(fixAge(at, at + 12_000)).toBe('12 s ago');
    expect(fixAge(at, at + 185_000)).toBe('3 min ago');
    expect(fixAge(at, at - 5000)).toBe('just now');
  });
});
