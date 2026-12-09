import {describe,it,expect,vi} from 'vitest';
import {checkAudio,openAiTranscriber,AUDIO_MAX_B64} from '../../server/ai/audio';
import {parseAi} from '../../server/ai/http';
import {soundLevel} from '../../src/components/AudioRecorder';
const mp4=btoa('\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00M4A ');
const audio={mediaType:'audio/mp4',data:mp4};
describe('recorded audio',()=>{
 it('only accepts known containers and bounded base64',()=>{
  expect(checkAudio(audio)).toEqual(audio);
  expect(checkAudio({mediaType:'audio/webm',data:btoa('\x1a\x45\xdf\xa3abcdefghijk')})).toMatchObject({mediaType:'audio/webm'});
  for(const bad of [{...audio,mediaType:'text/html'},{...audio,mediaType:'audio/webm'},{...audio,data:'A'.repeat(AUDIO_MAX_B64+4)},{...audio,data:'not base64'}])expect(()=>checkAudio(bad)).toThrow();
 });
 it('auth route validates round id and audio separately from text commands',()=>{
  const roundId='70000000-0000-4000-8000-000000000001';
  expect(parseAi({action:'transcribe',roundId,audio})).toMatchObject({action:'transcribe',roundId,audio});
  expect(()=>parseAi({action:'transcribe',roundId:'bad',audio})).toThrow();
 });
 it('uploads the actual audio as multipart with server-only authentication',async()=>{
  const send=vi.fn(async(_url:string,init?:RequestInit)=>{
   const form=init?.body as FormData;
   expect(form.get('model')).toBe('gpt-4o-mini-transcribe');
   expect((form.get('file') as Blob).size).toBe(atob(mp4).length);
   expect((init?.headers as Record<string,string>).Authorization).toBe('Bearer test-only');
   return new Response(JSON.stringify({text:'I made a five.'}));
  });
  expect(await openAiTranscriber('test-only',send as typeof fetch)(checkAudio(audio),new AbortController().signal)).toBe('I made a five.');
  expect(send.mock.calls[0]?.[0]).toBe('https://api.openai.com/v1/audio/transcriptions');
  const down=vi.fn(async()=>new Response('',{status:503}));
  await expect(openAiTranscriber('test-only',down as typeof fetch)(checkAudio(audio),new AbortController().signal)).rejects.toThrow('other');
 });
 it('meter responds to real samples, not random visual activity',()=>{
  expect(soundLevel(new Float32Array([0,0,0]))).toBe(0);
  expect(soundLevel(new Float32Array([0.05,-0.05]))).toBeCloseTo(.35);
  expect(soundLevel(new Float32Array([1,-1]))).toBe(1);
 });
});
