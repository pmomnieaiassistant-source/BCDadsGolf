// The app's side of Read my notes and Write a recap: the request it sends, and answers it refuses to show.
import { describe, expect, it } from 'vitest';
import { remoteAi } from '../../src/data/ai';

const port = (reply: unknown, status = 200, sent: unknown[] = []) => remoteAi({
  url: 'https://club.example.test', publishableKey: 'pk', token: async () => 'tok',
  fetch: (async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response(JSON.stringify(reply), { status }); }) as typeof fetch,
});

describe('notes and recap requests', () => {
  it('sends only the round id, and returns the server’s answer', async () => {
    const sent: unknown[] = [];
    const reading = { summary: 'Two three-putts.', facts: [{ hole: 3, kind: 'putts', value: '3', certainty: 'stated', intended: false, quote: 'three putt' }], questions: [], dropped: 0 };
    expect(await port({ output: reading }, 200, sent).notes('r1')).toEqual(reading);
    expect(await port({ output: { title: 'T', text: 'x' } }, 200, sent).recap('r1')).toEqual({ title: 'T', text: 'x' });
    expect(sent).toEqual([{ action: 'run', task: 'notes', input: { roundId: 'r1' } }, { action: 'run', task: 'recap', input: { roundId: 'r1' } }]);
  });

  it('requires explicit private recap acknowledgement from the server',async()=>{
    const sent:unknown[]=[];
    const answer={title:'Private',text:'Practice putting.',private:true};
    expect(await port({output:answer},200,sent).recap('r1',true)).toEqual(answer);
    expect(sent).toEqual([{action:'run',task:'recap',input:{roundId:'r1',personal:true}}]);
    await expect(port({output:{title:'Old',text:'Scores only'}}).recap('r1',true)).rejects.toThrow('not been upgraded');
  });

  it('an answer in the wrong shape is not shown; the server’s plain words come through', async () => {
    await expect(port({ output: { facts: 'nope' } }).notes('r1')).rejects.toThrow('form the app can trust');
    await expect(port({ output: { title: 'T' } }).recap('r1')).rejects.toThrow('form the app can trust');
    await expect(port({ error: { code: 'state', message: 'This is switched off.' } }, 409).recap('r1')).rejects.toThrow('This is switched off.');
  });
});
