import { describe, expect, it } from 'vitest';
import { FakeAuth, passwordProblem, SIGN_IN_FAILED } from '../../src/data/auth';

describe('password rules and sign-in answers', () => {
  it('length only; long passphrases and any characters are fine', () => {
    expect(passwordProblem('short')).toContain('at least 12');
    expect(passwordProblem('correct horse battery staple')).toBeNull();
    expect(passwordProblem('ééééééééééé')).toContain('at least 12'); // 11 characters, more bytes
    expect(passwordProblem('x'.repeat(257))).toContain('at most');
    expect(passwordProblem('abcdefghijkl', 'abcdefghijkm')).toBe('The two passwords do not match.');
  });
  it('wrong password and unknown email give the same answer', async () => {
    const a = new FakeAuth();
    expect(await a.signIn('alex@example.test', 'wrong password here')).toEqual({ ok: false, message: SIGN_IN_FAILED });
    expect(await a.signIn('nobody@example.test', 'wrong password here')).toEqual({ ok: false, message: SIGN_IN_FAILED });
    expect(await a.requestReset('nobody@example.test')).toEqual(await a.requestReset('alex@example.test'));
  });
  it('an invitation works once', async () => {
    const a = new FakeAuth();
    expect(await a.invitation('lab-token')).toEqual({ state: 'valid', email: 'pat@example.test' });
    expect((await a.acceptInvitation('lab-token', 'Pat', 'a long enough pass')).ok).toBe(true);
    expect(await a.invitation('lab-token')).toEqual({ state: 'invalid' });
  });
});
