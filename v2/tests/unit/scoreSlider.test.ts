import {describe,it,expect} from 'vitest';
import {scoreFromDrag,scoreLabel,clampScore} from '../../src/domain/golf/scoreSlider';
describe('par-centered score slider',()=>{
 it('uses symmetric increments without changing a tap or small movement',()=>{
  expect(scoreFromDrag(4,0)).toBe(4);
  expect(scoreFromDrag(4,15)).toBe(4);
  expect(scoreFromDrag(4,-15)).toBe(4);
  expect(scoreFromDrag(4,32)).toBe(3);
  expect(scoreFromDrag(4,-32)).toBe(5);
  expect(scoreFromDrag(5,-64)).toBe(7);
  expect(scoreFromDrag(3,-96)).toBe(6);
 });
 it('never goes outside valid scores',()=>{
  expect(scoreFromDrag(3,500)).toBe(1);
  expect(scoreFromDrag(98,-500)).toBe(99);
  expect(clampScore(0)).toBe(1);
  expect(clampScore(100)).toBe(99);
 });
 it('labels relative to the actual hole par',()=>{
  expect(scoreLabel(4,4)).toBe('Par');
  expect(scoreLabel(4,5)).toBe('Birdie');
  expect(scoreLabel(4,3)).toBe('Bogey');
  expect(scoreLabel(1,3)).toBe('Hole in one');
 });
});
