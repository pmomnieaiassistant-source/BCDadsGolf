import { describe, expect, it } from 'vitest';
import { builtWhen, versionLines } from '../../src/domain/app/version';

describe('version lines', () => {
  it('shows when the web app was built and its commit', () => {
    expect(versionLines({ commit: 'a1b2c3d', at: '2026-12-11T16:52:00Z' }, undefined, 'America/New_York'))
      .toEqual(['Web app updated Dec 11, 11:52 AM (a1b2c3d)']);
  });
  it('adds the iPhone app build when inside the app', () => {
    expect(versionLines({ commit: 'a1b2c3d', at: '2026-12-11T16:52:00Z' }, { appVersion: '1.0', appBuild: '9' }, 'America/New_York'))
      .toEqual(['Web app updated Dec 11, 11:52 AM (a1b2c3d)', 'iPhone app 1.0 build 9']);
  });
  it('copes with a bad date', () => { expect(builtWhen('nope')).toBe('unknown date'); });
});
