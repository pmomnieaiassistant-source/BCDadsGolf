// The fairness simulation: seeded and reproducible, and the policy should not favour a side, a course or a handicap
// by much under the simple score model. Prints the report with FAIRNESS_REPORT=1. Made-up courses (fixtures) only.
import { describe, expect, it } from 'vitest';
import { harbor, pine } from '../../src/domain/fixtures/courses';
import { describeReport, seeded, share, simulateFairness, simulateRound } from '../../src/domain/competition/fairness';

const INDEXES = [2.1, 5.4, 8.8, 12.4, 15.0, 18.6, 22.3, 27.9];

describe('fairness simulation', () => {
  it('a made-up round follows the stated model and is reproducible', () => {
    const a = simulateRound(harbor, 10, seeded('x')), b = simulateRound(harbor, 10, seeded('x'));
    expect(a).toEqual(b);
    // over many rounds, a 10.0 on Harbor Blue (71.2 / 130, par 72) averages (10 + 2.5) x 130 / 113 - 0.8 = 13.6 over par
    const rand = seeded('avg');
    let sum = 0; for (let i = 0; i < 2000; i++) sum += Object.values(simulateRound(harbor, 10, rand)).reduce((s, x) => s + x, 0) - 72;
    expect(sum / 2000).toBeGreaterThan(13.0); expect(sum / 2000).toBeLessThan(14.2);
  });
  it('same seed, same report; the inputs are kept with it', () => {
    const cfg = { seed: 's1', matches: 300, indexes: INDEXES, layouts: [harbor, pine], allowancePct: 100 };
    expect(simulateFairness(cfg)).toEqual(simulateFairness(cfg));
    expect(simulateFairness(cfg).config.indexes).toEqual(INDEXES);
    expect(() => simulateFairness({ ...cfg, matches: 0 })).toThrow('1 to 100,000');
  });
  it('across two courses, 6,000 matches: neither side, course nor handicap is favoured by more than a few points', () => {
    const r = simulateFairness({ seed: 'phase-2', matches: 6000, indexes: INDEXES, layouts: [harbor, pine], allowancePct: 100 });
    if (process.env.FAIRNESS_REPORT) process.stdout.write(describeReport(r).join('\n') + '\n');
    expect(r.played).toBe(6000);
    expect(share(r.sides.a, r.sides.halved, r.sides.matches)).toBeGreaterThan(0.46);
    expect(share(r.sides.a, r.sides.halved, r.sides.matches)).toBeLessThan(0.54);
    const weaker = share(r.weaker.won, r.weaker.halved, r.weaker.matches);
    expect(weaker).toBeGreaterThan(0.42); expect(weaker).toBeLessThan(0.58);
    for (const c of Object.values(r.byCourses)) {
      const x = share(c.a, c.halved, c.matches);
      expect(x).toBeGreaterThan(0.43); expect(x).toBeLessThan(0.57);
    }
    expect(describeReport(r).at(-1)).toContain('not a WHS');
  });
});

import { simulate, SimulationOff } from '../../src/domain/ghost/simulated';
describe('simulated opponents are a contract only', () => {
  it('refuses while switched off', () => {
    expect(() => simulate({ model: 'press-sim-1', label: 'Simulated 12.0', index: 12, seed: 's', reveal: 'per_hole' }, harbor.holes, 't')).toThrow(SimulationOff);
  });
});
