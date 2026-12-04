// Synthetic courses for tests and the design lab. Fictional names and numbers: not real course data.
import type { HoleSpec, LayoutSnapshot, TeeRating } from '../golf/types';

const mk = (prefix: string, pars: number[], sis: number[], yards: number[]): HoleSpec[] =>
  pars.map((par, i) => ({ id: `${prefix}-h${i + 1}`, number: i + 1, par, si: sis[i]!, yards: yards[i] ?? null }));

// "Harbor Links": the hand-worked card used by V1's tests (par 72).
export const HARBOR_PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
export const HARBOR_SI = [7, 3, 15, 11, 1, 9, 17, 5, 13, 8, 18, 2, 12, 6, 4, 16, 10, 14];
export const HARBOR_YARDS = [380, 410, 165, 520, 430, 395, 150, 400, 540, 370, 140, 425, 510, 390, 415, 175, 360, 530];
export const harborHoles = mk('harbor', HARBOR_PARS, HARBOR_SI, HARBOR_YARDS);
export const harborBlue: TeeRating = { teeId: 'harbor-blue', name: 'Blue', holes: 18, rating: 71.2, slope: 130, par: 72 };
export const harbor: LayoutSnapshot = { layoutId: 'harbor', version: 1, courseName: 'Harbor Links', holes: harborHoles, tee: harborBlue };

// "Pine Ridge": a different 18 (par 71) for cross-course tests.
export const PINE_PARS = [4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 3, 4, 4, 4];
export const PINE_SI = [5, 1, 17, 9, 3, 13, 15, 7, 11, 6, 2, 18, 4, 10, 16, 12, 8, 14];
export const PINE_YARDS = [400, 545, 180, 360, 440, 330, 155, 505, 385, 410, 450, 135, 520, 350, 170, 395, 420, 405];
export const pineHoles = mk('pine', PINE_PARS, PINE_SI, PINE_YARDS);
export const pineWhite: TeeRating = { teeId: 'pine-white', name: 'White', holes: 18, rating: 70.4, slope: 126, par: 71 };
export const pine: LayoutSnapshot = { layoutId: 'pine', version: 1, courseName: 'Pine Ridge', holes: pineHoles, tee: pineWhite };

// A genuine 9-hole course with its own 9-hole rating.
export const meadowHoles = mk('meadow', [4, 3, 5, 4, 4, 3, 4, 5, 4], [3, 9, 1, 5, 2, 8, 6, 4, 7], [350, 140, 480, 330, 390, 150, 340, 470, 360]);
export const meadowGreen: TeeRating = { teeId: 'meadow-green', name: 'Green', holes: 9, rating: 35.1, slope: 118, par: 36 };
export const meadow: LayoutSnapshot = { layoutId: 'meadow', version: 1, courseName: 'Meadow Nine', holes: meadowHoles, tee: meadowGreen };
