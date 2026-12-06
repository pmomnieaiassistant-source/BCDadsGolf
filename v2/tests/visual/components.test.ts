import { describe, expect, it } from 'vitest';
import { matchRowOrder, position } from '../../src/visual/components';
describe('visual match status (presentation only)',()=>{
  it('shows cumulative position from each player perspective',()=>{
    expect(position(2,'A').label).toBe('2↑');
    expect(position(2,'B').label).toBe('2↓');
    expect(position(-2,'A').label).toBe('2↓');
    expect(position(-2,'B').label).toBe('2↑');
    expect(position(0,'B').label).toBe('AS');
    expect(position(null,'A').label).toBe('–');
  });
  it('puts the trailing golfer above the leader',()=>{
    expect(matchRowOrder(1)).toEqual(['B','A']);
    expect(matchRowOrder(-1)).toEqual(['A','B']);
    expect(matchRowOrder(0)).toEqual(['A','B']);
  });
});
