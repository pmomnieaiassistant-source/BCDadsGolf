// The app's side of Feed and following: the calls it makes, the words it shows, and the design lab's stand-in.
import { describe, expect, it } from 'vitest';
import { cleanComment, eventText, FakeSocial, noticeText, remoteSocial } from '../../src/data/social';
import type { Rpc } from '../../src/data/rpc';

describe('social port', () => {
  it('calls the checked database functions with named arguments', async () => {
    const calls: Array<[string, unknown]> = [];
    const rpc: Rpc = { call: async <T,>(fn: string, args?: Record<string, unknown>) => { calls.push([fn, args]); return {} as T; } };
    const s = remoteSocial(rpc);
    await s.follow('m1', true); await s.events(); await s.events(41); await s.comment('r1', 'hi', 'c1'); await s.react('r1', 'nice', false);
    await s.removeComment('c1'); await s.notices(); await s.markRead(9); await s.round('r1'); await s.follows();
    expect(calls).toEqual([
      ['follow', { p_member: 'm1', p_on: true, p_live_alerts: true }], ['club_events', { p_before: null, p_limit: 30 }], ['club_events', { p_before: 41, p_limit: 30 }],
      ['add_comment', { p_id: 'c1', p_round: 'r1', p_body: 'hi' }], ['react', { p_round: 'r1', p_kind: 'nice', p_on: false }],
      ['remove_comment', { p_id: 'c1' }], ['my_notifications', { p_limit: 30 }], ['mark_notifications_read', { p_upto: 9 }],
      ['round_social', { p_round: 'r1' }], ['my_follows', undefined],
    ]);
  });

  it('cleans a comment the way the server does', () => {
    expect(cleanComment('  Great\nputt\u0007 on   4  ')).toBe('Great putt on 4');
    expect(cleanComment('x'.repeat(600))).toHaveLength(500);
    expect(cleanComment(' \n\t ')).toBe('');
  });

  it('describes events and notices in plain words', () => {
    expect(eventText({ kind: 'round_started', actor: 'Kev Links' })).toBe('Kev Links teed off');
    expect(eventText({ kind: 'round_finished', actor: null })).toBe('A golfer finished a round');
    expect(eventText({ kind: 'challenge_decided', actor: null })).toBe('Your match was decided');
    expect(noticeText({ kind: 'comment', actor: 'Sam Bunker', course: 'Harbor Links' })).toBe('Sam Bunker commented on your round at Harbor Links');
    expect(noticeText({ kind: 'followed_finished', actor: 'Sam Bunker', course: 'Pine Ridge' })).toBe('Sam Bunker finished at Pine Ridge');
  });

  it('the design lab stand-in keeps the server’s rules', async () => {
    const s = new FakeSocial([{ id: 'kev', name: 'Kev Links' }, { id: 'lab-me', name: 'Alex Fairway' }], ['r1'],
      [{ id: 3, kind: 'round_started', at: '2026-12-05T10:00:00Z', roundId: 'r1', challengeId: null, actor: 'Kev Links', comments: 0, reactions: 0 }]);
    await expect(s.follow('lab-me', true)).rejects.toThrow('cannot follow yourself');
    expect((await s.follow('kev', true)).following).toEqual([{ memberId: 'kev', name: 'Kev Links', liveAlerts: true }]);
    await s.comment('r1', ' Nice\tdrive ', 'c1');
    expect((await s.comment('r1', 'Nice drive', 'c1')).comments).toHaveLength(1);
    await expect(s.comment('r2', 'peek')).rejects.toThrow('not available');
    s.seedReaction('r1', 'kev', 'clap');
    expect((await s.react('r1', 'clap', true)).reactions).toEqual({ clap: { n: 2, mine: true } });
    expect((await s.events())[0]).toMatchObject({ comments: 1, reactions: 2 });
    expect((await s.removeComment('c1')).comments[0]).toMatchObject({ body: '', removed: true });
  });
});
