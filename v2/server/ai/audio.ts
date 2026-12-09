import { AiProviderError } from './provider';

export const AUDIO_MAX_B64=1_900_000;
export const AUDIO_MODEL='gpt-4o-mini-transcribe';
export type AudioType='audio/mp4'|'audio/webm'|'audio/wav'|'audio/mpeg'|'audio/ogg';
export interface AudioInput {mediaType:AudioType;data:string}
const extensions:Record<AudioType,string>={'audio/mp4':'m4a','audio/webm':'webm','audio/wav':'wav','audio/mpeg':'mp3','audio/ogg':'ogg'};
export function checkAudio(v:unknown):AudioInput{
 const o=(v&&typeof v==='object'?v:{}) as Partial<AudioInput>;
 const t=o.mediaType,d=o.data;
 if(typeof t!=='string'||!Object.hasOwn(extensions,t)||typeof d!=='string'||d.length<16||d.length>AUDIO_MAX_B64||d.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(d))throw Error('Invalid or oversized audio recording.');
 const b=atob(d.slice(0,Math.min(32,d.length)));
 const valid=t==='audio/mp4'?b.slice(4,8)==='ftyp':t==='audio/webm'?b.startsWith('\x1a\x45\xdf\xa3'):t==='audio/wav'?b.startsWith('RIFF')&&b.slice(8,12)==='WAVE':t==='audio/ogg'?b.startsWith('OggS'):b.startsWith('ID3')||(b.charCodeAt(0)===255&&(b.charCodeAt(1)&224)===224);
 if(!valid)throw Error('Unsupported audio container.');
 return {mediaType:t,data:d};
}
export type Transcriber=(audio:AudioInput,signal:AbortSignal)=>Promise<string>;
export function openAiTranscriber(key:string,send:typeof fetch=fetch):Transcriber{
 return async(audio,signal)=>{
  const bytes=Uint8Array.from(atob(audio.data),c=>c.charCodeAt(0));
  const form=new FormData();
  form.append('file',new Blob([bytes],{type:audio.mediaType}),'round-note.'+extensions[audio.mediaType]);
  form.append('model',AUDIO_MODEL);
  form.append('prompt','Golf round dictation. Transcribe verbatim, including golf scoring terms, names, putts, fairways, and bunkers. Do not infer missing words or scores.');
  let res:Response;
  try{res=await send('https://api.openai.com/v1/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+key},body:form,signal});}
  catch{throw new AiProviderError(signal.aborted?'timeout':'other',false);}
  if(!res.ok)throw new AiProviderError(res.status===429?'rate_limited':res.status===401||res.status===403?'not_configured':'other',false);
  const j=await res.json().catch(()=>null) as {text?:unknown}|null;
  if(typeof j?.text!=='string'||!j.text.trim())throw new AiProviderError('other',false);
  return j.text.trim().slice(0,12000);
 };
}
