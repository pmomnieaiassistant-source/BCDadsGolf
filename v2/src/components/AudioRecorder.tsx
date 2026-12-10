import {useCallback,useEffect,useRef,useState} from 'react';

export const MAX_RECORD_SECONDS=90;
export const MAX_AUDIO_BYTES=1_425_000;
const TYPES=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/ogg'];
type Phase='idle'|'opening'|'recording'|'stopping'|'ready'|'sending'|'complete';
type Session={stream?:MediaStream;rec?:MediaRecorder;context?:AudioContext;chunks:Blob[];timer?:ReturnType<typeof setTimeout>;meter?:ReturnType<typeof setInterval>;started:number;submit:boolean};
export function supportedRecorderType(){return typeof MediaRecorder==='undefined'?undefined:TYPES.find(t=>MediaRecorder.isTypeSupported(t));}
export function canRecord(){return typeof MediaRecorder!=='undefined'&&!!navigator.mediaDevices?.getUserMedia;}
export function soundLevel(samples:Float32Array){let sum=0;for(const s of samples)sum+=s*s;return Math.min(1,Math.sqrt(sum/Math.max(1,samples.length))*7);}
export function useAudioRecorder(transcribe:(clip:Blob)=>Promise<string>,onText:(t:string)=>void){
 const [phase,setPhase]=useState<Phase>('idle'),[error,setError]=useState(''),[level,setLevel]=useState<number|null>(null),[elapsed,setElapsed]=useState(0),[clip,setClip]=useState<Blob|null>(null),[url,setUrl]=useState('');
 const session=useRef<Session|null>(null),pending=useRef(false),epoch=useRef(0),clipRef=useRef<Blob|null>(null);
 const callback=useRef({transcribe,onText});callback.current={transcribe,onText};
 const cleanup=useCallback((s:Session)=>{
  if(s.timer)clearTimeout(s.timer);if(s.meter)clearInterval(s.meter);
  s.stream?.getTracks().forEach(t=>t.stop());
  if(s.context)void s.context.close().catch(()=>{});
 },[]);
 const clear=useCallback(()=>{
  epoch.current++;pending.current=false;clipRef.current=null;
  const s=session.current;session.current=null;
  if(s){if(s.rec){s.rec.ondataavailable=null;s.rec.onstop=null;s.rec.onerror=null;try{if(s.rec.state!=='inactive')s.rec.stop();}catch{}}cleanup(s);}
  setClip(null);setPhase('idle');setError('');setLevel(null);setElapsed(0);
 },[cleanup]);
 useEffect(()=>()=>{epoch.current++;const s=session.current;session.current=null;if(s){if(s.rec){s.rec.ondataavailable=null;s.rec.onstop=null;s.rec.onerror=null;try{if(s.rec.state!=='inactive')s.rec.stop();}catch{}}cleanup(s);}},[cleanup]);
 useEffect(()=>{if(!clip){setUrl('');return;}const u=URL.createObjectURL(clip);setUrl(u);return()=>URL.revokeObjectURL(u);},[clip]);
 const send=useCallback(async(b:Blob)=>{
  if(pending.current)return;
  pending.current=true;const id=epoch.current;setPhase('sending');setError('');
  try{
   if(b.size>MAX_AUDIO_BYTES)throw Error('Recording is too large to send. Play it back and type the note, or make a shorter clip.');
   const t=await callback.current.transcribe(b);
   if(id!==epoch.current)return;
   if(!t.trim())throw Error('No speech was returned. Listen to the recording and retry.');
   callback.current.onText(t);clipRef.current=null;setClip(null);setPhase('complete');
  }catch(e){if(id===epoch.current){setPhase('ready');setError((e as Error).message||'Transcription failed. Your audio is kept here for retry.');}}
  finally{if(id===epoch.current)pending.current=false;}
 },[]);
 const stop=useCallback((submit=true)=>{
  const s=session.current;if(!s?.rec||s.rec.state==='inactive')return;
  s.submit=submit;setPhase('stopping');if(s.timer)clearTimeout(s.timer);
  s.timer=setTimeout(()=>{
   if(session.current!==s)return;
   session.current=null;cleanup(s);setLevel(null);
   if(s.chunks.length){const b=new Blob(s.chunks,{type:s.rec?.mimeType||s.chunks[0]?.type});clipRef.current=b;setClip(b);setPhase('ready');setError('Recording stopped unexpectedly. Check playback before retrying.');}
   else{setPhase('idle');setError('The microphone did not return audio. Try again.');}
  },5000);
  try{s.rec.stop();}catch{if(s.timer)clearTimeout(s.timer);session.current=null;cleanup(s);setPhase('idle');setError('Could not stop recording safely. Try again.');}
 },[cleanup]);
 const start=()=>{
  if(session.current||pending.current||clipRef.current)return;
  if(!canRecord()){setError('Audio recording is not supported here. Use the keyboard microphone or type.');return;}
  const s:Session={chunks:[],started:0,submit:false};session.current=s;setPhase('opening');setError('');setElapsed(0);setLevel(null);
  // Invoke capture in the actual pointer release / button click, before any await.
  let request:Promise<MediaStream>;
  try{request=navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1},video:false});}
  catch{session.current=null;setPhase('idle');setError('The microphone could not open. Check permissions.');return;}
  try{const C=window.AudioContext;if(C){s.context=new C();void s.context.resume().catch(()=>{});}}catch{}
  s.timer=setTimeout(()=>{if(session.current!==s)return;session.current=null;cleanup(s);setPhase('idle');setError('Microphone request timed out. Check permissions and try again.');},15000);
  void request.then(stream=>{
   if(session.current!==s){stream.getTracks().forEach(t=>t.stop());return;}
   s.stream=stream;if(s.timer)clearTimeout(s.timer);
   try{
    const mimeType=supportedRecorderType();
    let rec:MediaRecorder;
    try{rec=new MediaRecorder(stream,{...(mimeType?{mimeType}:{}),audioBitsPerSecond:64000});}catch{rec=new MediaRecorder(stream);}
    s.rec=rec;
    rec.ondataavailable=e=>{if(session.current===s&&e.data.size)s.chunks.push(e.data);};
    rec.onstop=()=>{
     if(session.current!==s)return;session.current=null;cleanup(s);setLevel(null);
     const b=new Blob(s.chunks,{type:rec.mimeType||s.chunks[0]?.type});
     if(!b.size){setPhase('idle');setError('No audio was captured. Check the microphone and try again.');return;}
     clipRef.current=b;setClip(b);setPhase('ready');if(s.submit)void send(b);
    };
    rec.onerror=()=>{if(session.current===s){setError('Microphone recording was interrupted. Check your clip.');if(rec.state!=='inactive')stop(false);else rec.onstop?.(new Event('stop'));}};
    stream.getAudioTracks().forEach(t=>{t.onended=()=>{if(session.current===s){setError('Microphone disconnected. Check your clip.');stop(false);}};});
    rec.onstart=()=>{if(session.current!==s)return;if(s.timer)clearTimeout(s.timer);s.started=performance.now();setPhase('recording');s.timer=setTimeout(()=>stop(false),MAX_RECORD_SECONDS*1000);};
    rec.start(500);
    // Meter is separate from the recorder: a blocked AudioContext cannot prevent audio capture.
    let analyser:AnalyserNode|undefined, samples:Float32Array<ArrayBuffer>|undefined;
    try{if(s.context){analyser=s.context.createAnalyser();analyser.fftSize=1024;s.context.createMediaStreamSource(stream).connect(analyser);samples=new Float32Array(analyser.fftSize);}}catch{}
    s.meter=setInterval(()=>{
     if(session.current!==s)return;
     if(s.started)setElapsed(Math.floor((performance.now()-s.started)/1000));
     if(analyser&&samples&&s.context?.state==='running'){try{analyser.getFloatTimeDomainData(samples);setLevel(soundLevel(samples));}catch{setLevel(null);}}
    },100);
    s.timer=setTimeout(()=>{if(session.current!==s||s.started)return;setError('Recording did not start. Check microphone permissions.');if(rec.state!=='inactive')stop(false);else{session.current=null;cleanup(s);setPhase('idle');}},5000);
   }catch{session.current=null;cleanup(s);setPhase('idle');setError('This browser could not start audio recording. Use the keyboard microphone.');}
  },e=>{if(session.current!==s)return;session.current=null;cleanup(s);setPhase('idle');setError(e?.name==='NotAllowedError'?'Microphone permission denied. Allow access and try again.':'Could not access the microphone. Try again.');});
 };
 const retry=()=>{if(clipRef.current)void send(clipRef.current);};
 const active=phase==='opening'||phase==='recording'||phase==='stopping'||phase==='sending';
 return {phase,active,error,level,elapsed,clip,url,start,stop,retry,clear};
}
