import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { today, useApi, useLoad } from '../app/backend';
import type { Course } from '../data/backend';
import { favoriteSections, findCourses, groupCourses, closestCourses, preferredTee, type Point, type PlayedCourse } from '../domain/courses/selector';
import './course-selector.css';
type Mode='nearby'|'favorites'|'all';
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
export function CourseSelector({courses,history,loading,error,onSelect,mode:initialMode='nearby',selectableOnly=false}:{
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
  const autoAttempted=useRef(false);
  useEffect(()=>{autoAttempted.current=false;setFavorites(readFavorites(me.id));setOrigin(null);setLocating(false);setLocationError('');},[me.id]);
  const toggle=(id:string)=>{const next=favorites.includes(id)?favorites.filter(x=>x!==id):[...favorites,id];setFavorites(next);try{localStorage.setItem(storageKey(me.id),JSON.stringify(next));}catch{/* session only */}};
  const locate=useCallback(()=>{
    if(!navigator.geolocation){setLocationError('Location unavailable.');return;}
    setLocating(true);setLocationError('');
    navigator.geolocation.getCurrentPosition(p=>{setOrigin({lat:p.coords.latitude,lon:p.coords.longitude});setLocating(false);},e=>{setLocating(false);setLocationError(e.code===1?'Location access is off.':'Location unavailable.');},{enableHighAccuracy:false,timeout:8000,maximumAge:60000});
  },[]);
  // Opening Nearby inside the native app is the context for asking iOS for location.
  // WKWebView may not expose an accurate Permissions API result; use geolocation directly.
  // Ordinary browsers still only auto-locate after an existing grant.
  useEffect(()=>{
    if(mode!=='nearby'||autoAttempted.current)return;
    if(window.pressNative?.platform==='ios'){
      autoAttempted.current=true;locate();return;
    }
    if(!navigator.permissions)return;
    let active=true;
    navigator.permissions.query({name:'geolocation'}).then(permission=>{
      if(active&&!autoAttempted.current&&permission.state==='granted'){autoAttempted.current=true;locate();}
    }).catch(()=>{/* explicit retry remains available */});
    return ()=>{active=false;};
  },[locate,me.id,mode]);
  const all=courses.filter(c=>!selectableOnly||c.tees.length>0);
  const searched=findCourses(all,query);
  const {starred,recent}=favoriteSections(all,favorites,history,today());
  const nearby=origin?closestCourses(all,origin):[];
  const groups=groupCourses(searched);
  const row=(c:Course,distance?:string,showPlace=false)=><li key={c.id} className="course-select-row"><button className="row course-select-pick" type="button" onClick={()=>onSelect(c,preferredTee(c,history,today()))}><span className="grow"><span className="title">{c.name}</span>{showPlace&&c.place&&<span className="small muted course-select-detail">{c.place}</span>}</span>{distance&&<span className="small muted course-select-distance">{distance}</span>}</button><button type="button" className="course-select-star" aria-label={(favorites.includes(c.id)?'Remove favorite: ':'Favorite: ')+c.name} aria-pressed={favorites.includes(c.id)} onClick={()=>toggle(c.id)}>{favorites.includes(c.id)?'★':'☆'}</button></li>;
  const section=(title:string,items:Course[])=>items.length>0&&<section className="course-select-section"><h3>{title}</h3><ul className="list">{items.map(c=>row(c))}</ul></section>;
  const browse=query.trim()!==''||mode==='all';
  return <div className="course-selector">
    <label className="field"><input aria-label="Find a course" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search courses" autoComplete="off"/></label>
    <div className="course-select-tabs" role="group" aria-label="Course list">{([['nearby','Nearby'],['favorites','Favorites'],['all','A–Z']] as const).map(([v,label])=><button key={v} type="button" aria-pressed={mode===v&&!query.trim()} onClick={()=>{setMode(v);setQuery('');}}>{label}</button>)}</div>
    {error&&<p className="problem" role="alert">{error}</p>}
    {loading&&!courses.length&&<p className="small muted" role="status">Loading courses…</p>}
    {browse?<>{mode==='all'&&!query.trim()&&<a className="course-select-add link" href="#/play/courses/new">+ Add a course</a>}{query.trim()&&<p className="small muted" role="status">{searched.length} {searched.length===1?'course':'courses'}</p>}
      <div className="course-select-browse"><div className="course-select-groups">{groups.map(g=><section key={g.letter} id={uid+'-'+g.letter} className="course-select-section"><h3>{g.letter}</h3><ul className="list">{g.courses.map(c=>row(c,undefined,true))}</ul></section>)}</div>
        {!query.trim()&&groups.length>1&&<nav className="course-select-letters" aria-label="Jump to course letter">{groups.map(g=><button key={g.letter} type="button" onClick={()=>document.getElementById(uid+'-'+g.letter)?.scrollIntoView({block:'start'})} aria-label={'Jump to '+g.letter}>{g.letter}</button>)}</nav>}</div>
      {!loading&&!searched.length&&<p className="small muted">No matching courses. Try another name or town.</p>}</>:
      mode==='favorites'?<>
        {section('Starred',starred)}
        {!starred.length&&<p className="small muted">Star a course to save it here.</p>}
        {section('Recently played',recent)}
      </>:
      <section className="course-select-section" aria-label="Nearby courses">
        {locating?<p className="small muted" role="status">Finding nearby courses…</p>:
          origin?(nearby.length?<ul className="list">{nearby.map(({course,miles})=>row(course,miles<0.5?'<½ mi':Math.round(miles)+' mi'))}</ul>:<p className="small muted">No mapped courses nearby.</p>):
          <><button type="button" className="btn quiet block" onClick={locate}>Find near me</button>{locationError&&<p className="small muted" role="status">{locationError} Use Favorites or A–Z.</p>}</>}
      </section>}
  </div>;
}
