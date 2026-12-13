import {describe,it,expect,vi} from 'vitest';
import {captureNoteLocation,noteLocationFromPosition,FIX_TIMEOUT_MS} from '../../src/domain/journal/location';
import {upsertNote,type JournalNote} from '../../src/domain/journal/journal';
const at=Date.parse('2026-12-13T12:00:00Z');
const pos=(over:Partial<GeolocationCoordinates>={},timestamp=at+500)=>({coords:{latitude:41.7,longitude:-69.9,accuracy:8,altitude:null,altitudeAccuracy:null,heading:null,speed:null,...over},timestamp});
describe('private voice note GPS',()=>{
 it('keeps fresh coordinates, reported accuracy, and actual fix time',()=>{
   expect(noteLocationFromPosition(pos(),at)).toEqual({lat:41.7,lng:-69.9,accuracyM:8,capturedAt:new Date(at+500).toISOString()});
 });
 it('rejects stale, late, inaccurate and invalid fixes',()=>{
   for(const p of [pos({},at-10000),pos({},at+12000),pos({accuracy:99}),pos({latitude:91}),pos({longitude:NaN})])expect(noteLocationFromPosition(p,at)).toBeUndefined();
 });
 it('does not stop notes when location is refused or times out',async()=>{
   const refused={getCurrentPosition:(_ok:PositionCallback,err:PositionErrorCallback)=>err({code:1,message:'denied'} as GeolocationPositionError)} as unknown as Geolocation;
   await expect(captureNoteLocation(refused,at)).resolves.toBeUndefined();
   vi.useFakeTimers();
   try{const pending=captureNoteLocation({getCurrentPosition:()=>{}} as unknown as Geolocation,at);await vi.advanceTimersByTimeAsync(FIX_TIMEOUT_MS);await expect(pending).resolves.toBeUndefined();}finally{vi.useRealTimers();}
 });
 it('preserves original location when editing or retrying the note',()=>{
   const location=noteLocationFromPosition(pos(),at)!;
   const n:JournalNote={id:'n',roundId:'r',holeId:'h1',text:'Drive',createdAt:location.capturedAt,updatedAt:location.capturedAt,location};
   expect(upsertNote([n],{...n,text:'Edited',location:{...location,lat:42}})[0]?.location).toEqual(location);
   expect(upsertNote([n],{...n,text:''})).toEqual([]);
 });
});
