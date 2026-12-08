import { describe, expect, it } from 'vitest';
import type { Course } from '../../src/data/backend';
import { findCourses, groupCourses, recentCourses, preferredTee, nearbyCourses, coursePoint, distanceMiles, closestCourses, favoriteSections } from '../../src/domain/courses/selector';
const make=(id:string,name:string,place:string):Course=>({id,name,place,verified:true,tees:['White','Blue'].map(t=>({tee:{teeId:id+'-'+t,name:t,holes:18,rating:70,slope:120,par:72},holes:[],layoutId:id+'-'+t+'-v1'}))});
const courses=[make('a','Eastward Ho!','Chatham, MA'),make('b','Brae Burn Country Club','West Newton, MA'),make('c','The Country Club','Chestnut Hill, MA'),make('d','Unmapped Links','Unknown'),make('e','Chatham Seaside Links','Chatham, MA')];
describe('course selector',()=>{
  it('searches multiple words, name or town, ignoring punctuation',()=>{
    expect(findCourses(courses,'Chatham eastward ho!').map(c=>c.id)).toEqual(['a']);
    expect(findCourses(courses,'west newton').map(c=>c.id)).toEqual(['b']);
    expect(findCourses(courses,'not here')).toEqual([]);
  });
  it('groups alphabetically, ignoring leading The',()=>{
    expect(groupCourses(courses).map(g=>[g.letter,g.courses.map(c=>c.id)])).toEqual([['B',['b']],['C',['e','c']],['E',['a']],['U',['d']]]);
  });
  it('uses most recent completed history, ignores future, deduplicates and prefers a matched tee',()=>{
    const history=[{courseName:'Eastward Ho!',teeName:'White',playDate:'2026-10-01'},{courseName:'Eastward Ho!',teeName:'Blue',playDate:'2026-11-01'},{courseName:'Eastward Ho!',teeName:'White',playDate:'2027-01-01'},{courseName:'Brae Burn Country Club',teeName:'Blue',playDate:'2026-11-02'}];
    expect(recentCourses(courses,history,'2026-12-06').map(r=>r.course.id)).toEqual(['b','a']);
    expect(preferredTee(courses[0]!,history,'2026-12-06')).toBe('a-Blue');
    expect(preferredTee(courses[2]!,history,'2026-12-06')).toBe('c-White');
    expect(preferredTee(courses[0]!,[{courseName:'Eastward Ho!',teeName:'Removed',playDate:'2026-12-01'}],'2026-12-06')).toBe('a-White');
  });
  it('matches layout IDs first, does not mistake ambiguous course names for a known course',()=>{
    const other=make('z','Eastward Ho!','Different town');
    expect(recentCourses([...courses,other],[{courseName:'Eastward Ho!',teeName:null,playDate:'2026-10-01'}],'2026-12-06')).toEqual([]);
    expect(recentCourses([...courses,other],[{courseName:'Eastward Ho!',teeName:null,layoutId:'a-Blue-v1',playDate:'2026-10-01'}],'2026-12-06')[0]?.course.id).toBe('a');
  });
  it('ranks mapped courses by straight-line distance and skips unknown locations',()=>{
    const origin=coursePoint(courses[0]!)!;
    expect(distanceMiles(origin,origin)).toBe(0);
    expect(nearbyCourses(courses,origin).map(r=>r.course.id).slice(0,2)).toEqual(['a','e']);
    expect(nearbyCourses(courses,origin).some(r=>r.course.id==='d')).toBe(false);
    expect(coursePoint(make('x','Eastward Ho!','Different town'))).toBeUndefined();
  });
});

it('shows at most three nearby courses and never includes unmapped courses',()=>{
  const origin=coursePoint(courses[0]!)!;
  expect(closestCourses(courses,origin).map(r=>r.course.id)).toEqual(nearbyCourses(courses,origin).slice(0,3).map(r=>r.course.id));
  expect(closestCourses(courses,origin)).toHaveLength(3);
});
it('shows starred courses once, then unstarred recent courses',()=>{
  const history=[{courseName:'Eastward Ho!',teeName:'Blue',playDate:'2026-11-01'},{courseName:'Brae Burn Country Club',teeName:'Blue',playDate:'2026-11-02'}];
  const {starred,recent}=favoriteSections(courses,['a','c'],history,'2026-12-06');
  expect(starred.map(c=>c.id)).toEqual(['c','a']);
  expect(recent.map(c=>c.id)).toEqual(['b']);
});
