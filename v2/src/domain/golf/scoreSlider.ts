// One stroke per 32 CSS pixels. Signed displacement is symmetric and stays within the normal score domain.
export const SCORE_STEP_PX=32;
export function clampScore(value:number):number{return Math.min(99,Math.max(1,Math.round(value)));}
export function scoreFromDrag(start:number,dx:number):number {
  const steps=Math.sign(dx)*Math.floor(Math.abs(dx)/SCORE_STEP_PX+0.5);
  return clampScore(start+steps);
}
export function scoreLabel(value:number,par:number):string {
  const d=value-par;
  if(value===1)return 'Hole in one';
  return d<=-3?'Albatross or better':d===-2?'Eagle':d===-1?'Birdie':d===0?'Par':d===1?'Bogey':d===2?'Double bogey':'+'+d+' over par';
}
