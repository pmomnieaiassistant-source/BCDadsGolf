import type { Course } from '../../data/backend';
export type Point = {lat:number;lon:number};
export type PlayedCourse = {courseName:string;teeName:string|null;playDate:string;layoutId?:string|null};
export const normalizeCourse = (s:string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/&/g,' and ').replace(/[^a-z0-9 ]/g,'').replace(/\s+/g,' ').trim();
export const sortName=(s:string)=>normalizeCourse(s).replace(/^the /,'');
export const alphabetical=(a:Course,b:Course)=>sortName(a.name).localeCompare(sortName(b.name))||a.id.localeCompare(b.id);
export function findCourses(all:Course[],q:string):Course[]{
  const words=normalizeCourse(q).split(' ').filter(Boolean);
  return all.filter(c=>words.every(w=>normalizeCourse(c.name+' '+c.place).includes(w))).sort(alphabetical);
}
export function letterFor(c:Course):string {const l=sortName(c.name).charAt(0).toUpperCase();return /^[A-Z]$/.test(l)?l:'#';}
export function groupCourses(courses:Course[]):Array<{letter:string;courses:Course[]}>{
  const groups=new Map<string,Course[]>();
  for(const c of [...courses].sort(alphabetical)){const l=letterFor(c);groups.set(l,[...(groups.get(l)??[]),c]);}
  return [...groups].map(([letter,courses])=>({letter,courses}));
}
export function recentCourses(courses:Course[],history:PlayedCourse[],today:string){
  const seen=new Set<string>();const result:Array<{course:Course;played:PlayedCourse}>=[];
  for(const p of [...history].filter(p=>p.playDate<=today).sort((a,b)=>b.playDate.localeCompare(a.playDate))){
    const exact=p.layoutId?courses.find(c=>c.tees.some(t=>t.layoutId===p.layoutId)):undefined;
    const matches=courses.filter(c=>normalizeCourse(c.name)===normalizeCourse(p.courseName));
    const course=exact??(matches.length===1?matches[0]:undefined);
    if(course&&!seen.has(course.id)){seen.add(course.id);result.push({course,played:p});}
  }
  return result;
}
export function preferredTee(course:Course,history:PlayedCourse[],today:string):string|null{
  const p=recentCourses([course],history,today)[0]?.played;
  if(p){const exact=p.layoutId?course.tees.find(t=>t.layoutId===p.layoutId):undefined;const byName=p.teeName?course.tees.filter(t=>normalizeCourse(t.tee.name)===normalizeCourse(p.teeName!)):[];const t=exact??(byName.length===1?byName[0]:undefined);if(t)return t.tee.teeId;}
  return course.tees[0]?.tee.teeId??null;
}
export function distanceMiles(a:Point,b:Point):number{
  const rad=Math.PI/180;const dlat=(b.lat-a.lat)*rad,dlon=(b.lon-a.lon)*rad;
  const x=Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlon/2)**2;
  return 3958.76*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,x))));
}
/** Public course reference points (not a golfer's location, not hole geometry).
 * Match both name and town to avoid conflating similarly named courses.
 * Missing courses stay fully searchable; never invent a distance.
 */
const locations:ReadonlyArray<{name:string;place:string;point:Point;source:string}>=[
  {name:'Chatham Seaside Links',place:'Chatham, MA',point:{lat:41.6850533,lon:-69.9533463},source:'https://golf-info-guide.com/courses/massachusetts/chatham/chatham-seaside-links.html'},
  {name:'Brookline Golf Course',place:'Chestnut Hill, MA',point:{lat:42.31164,lon:-71.15653},source:'https://mapcarta.com/W29838628'},
  {name:'Eastward Ho!',place:'Chatham, MA',point:{lat:41.71587,lon:-69.9822},source:'https://mapcarta.com/W29848550'},
  {name:'Ocean Edge Golf Club',place:'Brewster, MA',point:{lat:41.764011,lon:-70.056053},source:'https://www.whereorg.com/ocean-edge-33245538'},
  {name:'Myopia Hunt Club',place:'South Hamilton, MA',point:{lat:42.625551,lon:-70.8520202},source:'https://golf-info-guide.com/courses/massachusetts/south-hamilton/myopia-hunt-club.html'},
  {name:'Black Rock Country Club',place:'Hingham, MA',point:{lat:42.20267,lon:-70.91047},source:'https://mapcarta.com/W50701793'},
  {name:'Wellesley Country Club',place:'Wellesley Hills, MA',point:{lat:42.30232,lon:-71.26228},source:'https://mapcarta.com/22255160'},
  {name:'Biltmore Golf Course',place:'Coral Gables, FL',point:{lat:25.741046,lon:-80.280039},source:'https://www.where2golf.com/usa-florida/biltmore-hotel-golf-spa-resort/'},
  {name:'Doylestown Country Club',place:'Doylestown, PA',point:{lat:40.30718,lon:-75.11837},source:'https://mapcarta.com/22720182'},
  {name:'Dedham Country & Polo Club',place:'Dedham, MA',point:{lat:42.25343,lon:-71.22033},source:'https://mapcarta.com/22215008'},
  {name:'The Country Club',place:'Chestnut Hill, MA',point:{lat:42.3135,lon:-71.15066},source:'https://mapcarta.com/22251338'},
  {name:'Charles River Country Club',place:'Newton Centre, MA',point:{lat:42.3069236,lon:-71.1955084},source:'https://golf-info-guide.com/courses/massachusetts/newton-centre/charles-river-country-club.html'},
  {name:'Brae Burn Country Club',place:'West Newton, MA',point:{lat:42.3384302,lon:-71.2336666},source:'https://www.topozone.com/massachusetts/middlesex-ma/locale/brae-burn-country-club/'},
];
export function coursePoint(c:Course):Point|undefined{return locations.find(p=>normalizeCourse(p.name)===normalizeCourse(c.name)&&normalizeCourse(p.place)===normalizeCourse(c.place))?.point;}
export function nearbyCourses(courses:Course[],origin:Point){
  return courses.flatMap(course=>{const point=coursePoint(course);return point?[{course,miles:distanceMiles(origin,point)}]:[];}).sort((a,b)=>a.miles-b.miles||alphabetical(a.course,b.course));
}

/** Three nearest mapped courses, never substitute unrelated recents for missing location. */
export function closestCourses(courses:Course[],origin:Point){
  return nearbyCourses(courses,origin).slice(0,3);
}
/** Recents live only under Favorites, with starred courses listed once at the top. */
export function favoriteSections(courses:Course[],favorites:string[],history:PlayedCourse[],today:string){
  const ids=new Set(favorites);
  return {starred:courses.filter(c=>ids.has(c.id)).sort(alphabetical),recent:recentCourses(courses,history,today).map(r=>r.course).filter(c=>!ids.has(c.id)).slice(0,5)};
}
