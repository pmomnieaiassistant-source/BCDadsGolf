// GPS shot records: the contract's checks, and proof that GPS tracking remains off outside explicit one-time lookups.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCATION_COLLECTION, shotProblems, shotYards, type ShotRecord } from '../../src/domain/shots/shots';

const shot = (seq: number, over: Partial<ShotRecord> = {}): ShotRecord => ({
  roundId: 'r1', pid: 'p', holeId: 'h1', seq, start: null, end: null, source: null, accuracyM: null, club: null, lie: null, at: '2026-12-05T10:00:00Z', ...over,
});

describe('shot records (contract only)', () => {
  it('location collection is off', () => expect(LOCATION_COLLECTION).toBe(false));

  it('only course selection, voice notes and the Hole screen yardages may use location; only the yardages follow it, and only while on screen', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|js)$/.test(f)) files.push(p); } };
    walk(join(__dirname, '../../src'));
    walk(join(__dirname, '../../server'));
    const reads = files.filter((f) => /navigator\s*\.\s*geolocation|getCurrentPosition|watchPosition/.test(readFileSync(f, 'utf8')));
    // Owner authorized one-time nearby lookup and GPS at voice-note start, not continuous tracking.
    const courseSelector = join(__dirname, '../../src/components/CourseSelector.tsx');
    const entry = join(__dirname, '../../src/components/JournalEntry.tsx');
    const noteLocation = join(__dirname, '../../src/domain/journal/location.ts');
    // Yards to the green: Paul allowed continuous GPS while the Hole screen is open (2026-12-13). Used on screen only.
    const rangefinder = join(__dirname, '../../src/components/Rangefinder.tsx');
    expect(reads.sort()).toEqual([courseSelector, entry, noteLocation, rangefinder].sort());
    for (const file of reads) if (file !== rangefinder) expect(readFileSync(file, 'utf8')).not.toMatch(/watchPosition/);
    const noteSource = readFileSync(noteLocation, 'utf8');
    expect(noteSource.match(/getCurrentPosition\s*\(/g)).toHaveLength(1);
    expect(readFileSync(entry, 'utf8')).toContain('captureNoteLocation(navigator.geolocation,startedAt');
    const range = readFileSync(rangefinder, 'utf8');
    // One watch, always cleared on leaving the screen or the app going to the background; never stored or sent.
    expect(range.match(/watchPosition\s*\(/g)).toHaveLength(1);
    expect(range).not.toMatch(/getCurrentPosition/);
    expect(range).toContain('geo.clearWatch(watch)');
    expect(range).toContain("document.addEventListener('visibilitychange', seen)");
    expect(range).toContain("return () => { document.removeEventListener('visibilitychange', seen); stop(); };");
    expect(range).not.toMatch(/localStorage|sessionStorage|indexedDB|\.kv\.|api\.(save|command|start)|fetch\(|postMessage/);
    const source = readFileSync(courseSelector, 'utf8');
    expect(source.match(/getCurrentPosition\s*\(/g)).toHaveLength(1);
    expect(source).not.toMatch(/watchPosition/);
    expect(source).toContain('onClick={locate}');
    // Owner requested automatic one-shot lookup when opening Nearby; OS consent still applies.
    expect(source).toContain("if(mode!=='nearby'||autoAttempted.current)return;");
    expect(source).toContain('autoAttempted.current=true;');
    expect(source).not.toContain('navigator.permissions.query');
    expect(source).not.toMatch(/localStorage\.setItem\([^\n]*(origin|latitude|longitude)/);
  });

  it('unknown stays unknown: a shot with nothing recorded is valid, and its distance is not guessed', () => {
    expect(shotProblems([shot(1), shot(2)])).toEqual([]);
    expect(shotYards(shot(1, { start: { lat: 42.3, lng: -71.1 } }))).toBeNull();
  });

  it('a 0.002° drive along a meridian is 222.4 m, 243 yards', () => {
    expect(shotYards({ start: { lat: 42.300, lng: -71.1 }, end: { lat: 42.302, lng: -71.1 } })).toBe(243);
  });

  it('says what is wrong in plain words', () => {
    expect(shotProblems([shot(1), shot(3)])).toEqual(['Shot 2 is out of order.']);
    expect(shotProblems([shot(1, { start: { lat: 42.3, lng: -71.1 } })])).toEqual(['Shot 1 has a place but not how it was taken.']);
    expect(shotProblems([shot(1, { source: 'phone_gps' })])).toEqual(['Shot 1 says how its place was taken but has no place.']);
    expect(shotProblems([shot(1, { start: { lat: 42.3, lng: -71.1 }, source: 'tapped', accuracyM: 5 })])).toEqual(["Shot 1's accuracy is not usable."]);
    expect(shotProblems([shot(1, { start: { lat: 42.3, lng: -71.1 }, end: { lat: 42.31, lng: -71.1 }, source: 'watch', accuracyM: 4 })])).toEqual(['Shot 1 is longer than any golf shot.']);
    expect(shotProblems([shot(1), shot(2, { holeId: 'h2' })])).toEqual(['Shot 2 belongs to another hole or golfer.']);
    // Out of bounds off the tee: the golfer tees off again (stroke and distance). That is allowed.
    expect(shotProblems([shot(1, { lie: 'tee' }), shot(2, { lie: 'tee' })])).toEqual([]);
    expect(shotProblems([shot(1, { lie: 'cart_path' as never })])).toEqual(['Shot 1 has an unknown lie.']);
    expect(shotProblems(Array.from({ length: 21 }, (_, i) => shot(i + 1)))).toEqual(['At most 20 shots on a hole.']);
  });
});
