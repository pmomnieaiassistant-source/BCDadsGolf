import { useEffect, useId, useState } from 'react';
import { today, useApi, useLoad } from '../app/backend';
import type { Course } from '../data/backend';
import { alphabetical, findCourses, groupCourses, nearbyCourses, preferredTee, recentCourses, type Point, type PlayedCourse } from '../domain/courses/selector';
import './course-selector.css';
type Mode='suggested'|'favorites'|'all';
const storageKey=(id:string)=>'press2.course-favorites:'+id;
function readFavorites(id:string):string[]{try{const v:unknown=JSON.parse(localStorage.getItem(storageKey(id))??'[]');return Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];}catch{return [];}}
export function useCourseHistory(){
  const {api,me}=useApi();
  return useLoad<PlayedCourse[]>(async()=>{
    // Partial success is useful offline. No need to download entire historical scorecards.
    const [rounds,imports]=await Promise.allSettled([api.rounds(),api.imports()]);
    return [...(rounds.status==='fulfilled'?rounds.value.filter(r=>r.status==='finished').map(r=>({courseName:r.courseName,teeName:r.teeName,playDate:r.playDate})):[]),...(imports.status==='fulfilled'?imports.value.map(r=>({courseName:r.courseName,teeName:r.teeName,playDate:r.playDate,layoutId:r.layoutId})):[])];
  },[api,me.id]);
}
export function CourseSelector({courses,history,loading,error,onSelect,mode:initialMode='suggested',selectableOnly=false}:{
  courses:Course[];history:PlayedCourse[];loading?:boolean;error?:string|null;onSelect:(course:Course,teeId:string|null)=>void;mode?:Mode;selectableOnly?:boolean;
}){
  const {me}=useApi();
  const [mode,setMode]=useState<Mode>(initialMode);
  const [query,setQuery]=useState('');
  const [favorites,setFavorites]=useState<string[]>(()=>readFavorites(me.id));
  const [origin,setOrigin]=useState<Point|null>(null);
  const [locating,setLocating]=useState(false);
  const [locationError,setLocationError]=useState('');
  const uid=useId();
  useEffect(()=>{setFavorites(readFavorites(me.id));setOrigin(null);setLocating(false);setLocationError('');},[me.id]);
  const toggle=(id:string)=>{const next=favorites.includes(id)?favorites.filter(x=>x!==id):[...favorites,id];setFavorites(next);try{localStorage.setItem(storageKey(me.id),JSON.stringify(next));}catch{/* session only */}};
  const locate=()=>{
    if(!navigator.geolocation){setLocationError('Location is unavailable. Search or use recent courses.');return;}
    setLocating(true);setLocationError('');
    navigator.geolocation.getCurrentPosition(p=>{setOrigin({lat:p.coords.latitude,lon:p.coords.longitude});setLocating(false);},()=>{setLocating(false);setLocationError('Could not get your location. Search or use recent courses.');},{enableHighAccuracy:false,timeout:8000,maximumAge:60000});
  };
  const all=courses.filter(c=>!selectableOnly||c.tees.length>0);
  const searched=findCourses(all,query);
  const recent=recentCourses(all,history,today()).slice(0,5);
  const starred=all.filter(c=>favorites.includes(c.id)).sort(alphabetical);
  const nearby=origin?nearbyCourses(all,origin).filter(r=>r.miles<=100).slice(0,5):[];
  const groups=groupCourses(searched);
  const row=(c:Course,extra?:string)=><li key={c.id} className="course-select-row"><button className="row course-select-pick" type="button" onClick={()=>onSelect(c,preferredTee(c,history,today()))}><span className="grow"><span className="title">{c.name}</span><span className="small muted course-select-detail">{[c.place,extra,!c.verified?'Not yet checked':null].filter(Boolean).join(' · ')}</span></span><span aria-hidden="true">›</span></button><button type="button" className="course-select-star" aria-label={(favorites.includes(c.id)?'Remove favorite: ':'Favorite: ')+c.name} aria-pressed={favorites.includes(c.id)} onClick={()=>toggle(c.id)}>{favorites.includes(c.id)?'★':'☆'}</button></li>;
  const section=(title:string,items:Course[])=>items.length>0&&<section className="course-select-section"><h3>{title}</h3><ul className="list">{items.map(c=>row(c))}</ul></section>;
  const browse=query.trim()!==''||mode==='all';
  return <div className="course-selector">
    <label className="field"><span>Find a course</span><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name or town" autoComplete="off"/></label>
    <div className="seg" role="group" aria-label="Course list">{([['suggested','Suggested'],['favorites','Favorites'],['all','A–Z']] as const).map(([v,label])=><button key={v} type="button" aria-pressed={mode===v&&!query.trim()} onClick={()=>{setMode(v);setQuery('');}}>{label}</button>)}</div>
    {error&&<p className="problem" role="alert">{error}</p>}
    {loading&&!courses.length&&<p className="small muted" role="status">Loading courses…</p>}
    {browse?<>{query.trim()&&<p className="small muted" role="status">{searched.length} {searched.length===1?'course':'courses'}</p>}
      <div className="course-select-browse"><div className="course-select-groups">{groups.map(g=><section key={g.letter} id={uid+'-'+g.letter} className="course-select-section"><h3>{g.letter}</h3><ul className="list">{g.courses.map(c=>row(c))}</ul></section>)}</div>
        {!query.trim()&&groups.length>1&&<nav className="course-select-letters" aria-label="Jump to course letter">{groups.map(g=><button key={g.letter} type="button" onClick={()=>document.getElementById(uid+'-'+g.letter)?.scrollIntoView({block:'start'})} aria-label={'Jump to '+g.letter}>{g.letter}</button>)}</nav>}</div>
      {!loading&&!searched.length&&<p className="small muted">No matching courses. Try another name or town.</p>}</>:
      mode==='favorites'?<>{section('Favorites',starred)}{!starred.length&&<p className="small muted">Tap a star next to a course to save it here.</p>}</>:
      <><section className="course-select-section"><div className="row course-select-nearby"><h3 className="grow">Nearby</h3><button className="link" disabled={locating} type="button" onClick={locate}>{locating?'Finding…':origin?'Refresh location':'Find near me'}</button></div>
        {!origin&&<p className="small muted">Optional, one-time location lookup. Your position stays on this screen.</p>}
        {locationError&&<p className="small muted" role="status">{locationError}</p>}
        {origin&&<><p className="small muted">Approximate straight-line distances to courses in the club library.</p>{nearby.length?<ul className="list">{nearby.map(({course,miles})=>row(course,miles<0.5?'Under ½ mi':Math.round(miles)+' mi'))}</ul>:<p className="small muted">No mapped library courses within 100 miles.</p>}</>}
      </section>{section('Recently played',recent.map(r=>r.course))}{section('Favorites',starred.filter(c=>!recent.some(r=>r.course.id===c.id)))}
      {!recent.length&&!starred.length&&section('Courses',searched.slice(0,5))}
      <button className="btn quiet block" type="button" onClick={()=>setMode('all')}>Browse all {all.length} courses · A–Z</button></>}
    {!loading&&<p className="small muted">Not listed? <a href="#/play/courses/new">Add a course</a>.</p>}
  </div>;
}
