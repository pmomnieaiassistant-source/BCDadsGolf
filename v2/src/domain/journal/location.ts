// One position requested when a voice recording begins; never follow the golfer or use a later save-time fix.
import type { NoteLocation } from './journal';
export const FIX_TIMEOUT_MS = 5000;
export const MAX_FIX_ACCURACY_M = 50;
export function noteLocationFromPosition(p: Pick<GeolocationPosition,'coords'|'timestamp'>, startedAt: number): NoteLocation | undefined {
  const {latitude:lat,longitude:lng,accuracy:accuracyM}=p.coords;
  if (![lat,lng,accuracyM,p.timestamp,startedAt].every(Number.isFinite) || Math.abs(lat)>90 || Math.abs(lng)>180 ||
      accuracyM<0 || accuracyM>MAX_FIX_ACCURACY_M || p.timestamp<startedAt-1000 || p.timestamp>startedAt+FIX_TIMEOUT_MS+1000) return undefined;
  return {lat,lng,accuracyM,capturedAt:new Date(p.timestamp).toISOString()};
}
export function captureNoteLocation(geo: Geolocation | undefined = typeof navigator==='undefined'?undefined:navigator.geolocation, startedAt=Date.now()): Promise<NoteLocation|undefined> {
  return new Promise(resolve=>{
    if(!geo){resolve(undefined);return;}
    const timeout=setTimeout(()=>resolve(undefined),FIX_TIMEOUT_MS);
    const finish=(p?:NoteLocation)=>{clearTimeout(timeout);resolve(p);};
    try{geo.getCurrentPosition(p=>finish(noteLocationFromPosition(p,startedAt)),()=>finish(),{enableHighAccuracy:true,maximumAge:0,timeout:FIX_TIMEOUT_MS});}
    catch{finish();}
  });
}
