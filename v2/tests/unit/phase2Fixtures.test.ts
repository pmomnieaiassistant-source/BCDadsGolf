// The Phase 2 design lab data: every fixture passes the same checks as real data, uses made-up golfers only, and the
// AI's plain errors match what the server actually says.
import { describe, expect, it } from 'vitest';
import { PLAIN } from '../../server/ai/service';
import { geometryProblems } from '../../src/domain/courses/geometry';
import { shotProblems } from '../../src/domain/shots/shots';
import { AI_ERRORS, GHOST_CHOICES, LAB_GEOMETRY, LAB_GOLFERS, LAB_SHOTS, labSocial, PHASE2 } from '../../src/design-lab/phase2';

describe('phase 2 design lab data', () => {
  it('passes the real checks', () => {
    for (const g of LAB_GEOMETRY) expect(geometryProblems(g)).toEqual([]);
    expect(shotProblems(LAB_SHOTS)).toEqual([]);
  });
  it('shows the AI’s real error words', () => expect([...AI_ERRORS].sort()).toEqual(Object.values(PLAIN).sort()));
  it('uses made-up golfers only', () => {
    const text = JSON.stringify(Object.values(PHASE2).map((f) => f.data()));
    const names = new Set(LAB_GOLFERS.map((g) => g.name));
    for (const m of text.matchAll(/"(?:actor|author|proposedBy)":"([^"]+)"/g)) expect(names.has(m[1]!)).toBe(true);
  });
  it('the Feed stand-in starts with a comment and two reactions on the finished round', async () => {
    const s = labSocial();
    const t = await s.round('lab-done');
    expect(t.comments.map((c) => c.body)).toEqual(['Great birdie on 7!']);
    expect((await s.events()).find((e) => e.roundId === 'lab-done' && e.kind === 'round_finished')).toMatchObject({ comments: 1, reactions: 2 });
    expect((await s.notices()).unread).toBe(2);
  });
  it('every ghost choice has words for a draw and for no fitting round', () => {
    for (const g of GHOST_CHOICES) { expect(g.line).not.toBe(''); expect(g.none).toBe('No round fits.'); }
  });
});
