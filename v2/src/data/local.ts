// LocalBackend: everything on this device (IndexedDB). Good for solo and casual play offline. It is not a
// security boundary; sealed competition, invitations and anything shared needs the server backend.
import { addGame, addGameEvent, choosePar, RoundError, setScore, setStatus, startRound, type Round, type RoundDraft } from '../domain/round/round';
import { COURSES } from '../domain/fixtures/library';
import type { Course, Me, NewCourseCard, PressBackend, RoundCommand, RoundListItem } from './backend';
import type { PastRound } from '../domain/ghost/ghost';
import type { TeeRating } from '../domain/golf/types';
import { checkImport, duplicateOf, finishImport, type ImportDraft, type ImportedRound, type IndexEntry } from '../domain/history/history';
import { upsertNote, type JournalNote } from '../domain/journal/journal';
import type { CourseGeometryView } from '../domain/courses/rangefinder';
import { SAMPLE_GREENS } from '../domain/fixtures/greens';
import { feedItem, orderFeed } from '../domain/feed/feed';
import { teeOf } from '../domain/courses/editor';
import { validateHoles } from '../domain/golf/layout';
import type { KV } from './kv';

export function applyCommand(r: Round, actor: string, c: RoundCommand): Round {
  switch (c.type) {
    case 'score': return setScore(r, actor, c);
    case 'par': return choosePar(r, actor, c);
    case 'addGame': return addGame(r, actor, c);
    case 'gameEvent': return addGameEvent(r, actor, c);
    case 'status': return setStatus(r, actor, c);
  }
}

const listItem = (r: Round): RoundListItem => ({
  id: r.id, courseName: r.layout.courseName, teeName: r.layout.tee?.name ?? null, playDate: r.playDate, status: r.status,
  players: r.participants.map((p) => p.name), holes: r.holes.length,
  scored: r.holes.filter((h) => r.participants.some((p) => r.scores[p.id]?.[h.id]?.gross != null)).length,
});

export class LocalBackend implements PressBackend {
  private listeners = new Map<string, Set<(r: Round) => void>>();
  private chain: Promise<unknown> = Promise.resolve(); // one write at a time, so two taps never race

  constructor(private kv: KV, private uuid: () => string = () => crypto.randomUUID(), private library: Course[] = COURSES) {}

  private serial<T>(f: () => Promise<T>): Promise<T> {
    const next = this.chain.then(f, f);
    this.chain = next.catch(() => undefined);
    return next;
  }

  async me(): Promise<Me> {
    const raw = await this.kv.get('me');
    if (raw) return JSON.parse(raw) as Me;
    const m: Me = { id: this.uuid(), name: 'You', index: null };
    await this.kv.set('me', JSON.stringify(m));
    return m;
  }

  async saveMe(p: Partial<Pick<Me, 'name' | 'index'>>) {
    const before = await this.me();
    const m = { ...before, ...p };
    if (!m.name.trim()) throw new Error('Your name cannot be blank.');
    await this.kv.set('me', JSON.stringify(m));
    if (p.index !== undefined && p.index !== null && p.index !== before.index) {
      const now = new Date().toISOString();
      await this.kv.set('hcp', JSON.stringify([...(await this.indexHistory()), { index: p.index, effectiveOn: now.slice(0, 10), source: 'self', recordedAt: now } satisfies IndexEntry]));
    }
    return m;
  }

  async indexHistory(): Promise<IndexEntry[]> { return JSON.parse((await this.kv.get('hcp')) ?? '[]') as IndexEntry[]; }

  private async custom(): Promise<Course[]> {
    return Promise.all((await this.kv.keys('course:')).map(async (k) => JSON.parse((await this.kv.get(k))!) as Course));
  }
  async courses() { return [...this.library, ...(await this.custom()).sort((a, b) => a.name.localeCompare(b.name))]; }

  addCourse(c: NewCourseCard) {
    return this.serial(async () => {
      const problems = validateHoles(c.holes);
      if (problems.length) throw new Error(problems[0]!.message);
      const all = await this.courses();
      let course: Course;
      if (c.courseId) {
        const found = (await this.custom()).find((x) => x.id === c.courseId);
        if (!found) throw new Error(this.library.some((x) => x.id === c.courseId) ? 'The sample courses cannot be changed.' : 'No such course.');
        course = found;
      } else {
        if (all.some((x) => x.name.trim().toLowerCase() === c.name.trim().toLowerCase())) throw new Error('That course is already in the library.');
        course = { id: this.uuid(), name: c.name, place: c.place, tees: [], verified: false };
      }
      // Same tee name again: a corrected card (a new version). Rounds already played keep the card they used.
      const same = course.tees.filter((t) => t.tee.name.toLowerCase() === c.teeName.toLowerCase());
      const version = same.length ? Math.max(...same.map((t) => Number(/-v(\d+)$/.exec(t.layoutId ?? '')?.[1] ?? 1))) + 1 : 1;
      const layoutId = `${course.id}-${c.teeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-v${version}`;
      const tee = teeOf(layoutId, c.teeName, c.holes, c.rating, c.slope);
      const entry = { tee: tee ?? { teeId: layoutId, name: c.teeName, holes: (c.holes.length === 9 ? 9 : 18) as 9 | 18, rating: 0, slope: 0, par: c.holes.reduce((a, h) => a + h.par, 0) }, holes: c.holes, layoutId, unrated: !tee };
      const next: Course = { ...course, verified: false, tees: [...course.tees.filter((t) => t.tee.name.toLowerCase() !== c.teeName.toLowerCase()), entry] };
      await this.kv.set(`course:${next.id}`, JSON.stringify(next));
      return next;
    });
  }

  async imports(): Promise<ImportedRound[]> {
    const xs = await Promise.all((await this.kv.keys('import:')).map(async (k) => JSON.parse((await this.kv.get(k))!) as ImportedRound));
    return xs.sort((a, b) => (a.playDate < b.playDate ? 1 : -1));
  }

  saveImport(d: ImportDraft) {
    return this.serial(async () => {
      const problems = checkImport(d, new Date().toISOString().slice(0, 10));
      if (problems.length) throw new Error(problems[0]!.message);
      const dup = duplicateOf(d, await this.imports());
      if (dup?.kind === 'same') throw new Error('That round from the same record is already saved.');
      const x = finishImport(d, new Date().toISOString());
      await this.kv.set(`import:${x.id}`, JSON.stringify(x));
      return x;
    });
  }

  async removeImport(id: string) { await this.kv.del(`import:${id}`); }

  /** Made-up greens for the sample course only, so the yardage card can be tried without a server. */
  async greens(courseId: string): Promise<CourseGeometryView | null> { return SAMPLE_GREENS[courseId] ?? null; }
  async journal(roundId: string): Promise<JournalNote[]> { return JSON.parse((await this.kv.get(`journal:${roundId}`)) ?? '[]') as JournalNote[]; }

  saveNote(n: JournalNote) {
    return this.serial(async () => {
      if (!(await this.round(n.roundId))) throw new Error('That round is not on this phone.');
      const next = upsertNote(await this.journal(n.roundId), n);
      await this.kv.set(`journal:${n.roundId}`, JSON.stringify(next));
      return next;
    });
  }

  /** On this phone alone the feed is your own rounds (nothing is shared without the club server). */
  async feed() {
    const rs = await Promise.all((await this.kv.keys('round:')).map(async (k) => JSON.parse((await this.kv.get(k))!) as Round));
    return orderFeed(rs.map((r) => feedItem({ ...r, visibility: 'club' }, r.audit.at(-1)?.at ?? r.createdAt)).filter((x) => x !== null));
  }

  async rounds() {
    const ks = await this.kv.keys('round:');
    const rs = await Promise.all(ks.map(async (k) => JSON.parse((await this.kv.get(k))!) as Round));
    return rs.map(listItem).sort((a, b) => (a.playDate < b.playDate ? 1 : a.playDate > b.playDate ? -1 : 0));
  }

  async round(id: string) {
    const raw = await this.kv.get(`round:${id}`);
    return raw ? (JSON.parse(raw) as Round) : null;
  }

  startRound(d: RoundDraft) {
    return this.serial(async () => {
      const existing = await this.round(d.id);
      if (existing) return existing; // Tee off twice -> still one round
      const me = await this.me();
      if (d.createdBy !== me.id) throw new RoundError('forbidden', 'You can only start your own rounds.');
      const r = startRound(d);
      await this.kv.set(`round:${r.id}`, JSON.stringify(r));
      this.emit(r);
      return r;
    });
  }

  command(roundId: string, c: RoundCommand) {
    return this.serial(async () => {
      const r = await this.round(roundId);
      if (!r) throw new RoundError('missing', 'That round is not on this phone.');
      const me = await this.me();
      const next = applyCommand(r, me.id, c);
      if (next !== r) { await this.kv.set(`round:${roundId}`, JSON.stringify(next)); this.emit(next); }
      return next;
    });
  }

  /** Your own finished rounds and hole-by-hole past rounds, from every course (the only golfer on this phone). */
  async ghostPool(): Promise<PastRound[]> {
    const me = await this.me();
    // Which course and tees each layout belongs to, for "other tees" and the words on the ghost sheet.
    const where = new Map<string, { courseId: string; course: string; tee: TeeRating | null }>();
    for (const c of await this.courses()) for (const t of c.tees) where.set(t.layoutId ?? `${c.id}:${t.tee.teeId}`, { courseId: c.id, course: `${c.name} · ${t.tee.name}`, tee: t.unrated ? null : t.tee });
    const out: PastRound[] = [];
    for (const k of await this.kv.keys('round:')) {
      const r = JSON.parse((await this.kv.get(k))!) as Round;
      if (r.status !== 'finished') continue;
      const w = where.get(r.layout.layoutId);
      for (const p of r.participants) {
        if (p.kind !== 'member' || p.memberId !== me.id) continue;
        const sc = r.scores[p.id] ?? {};
        const gross = Object.fromEntries(Object.entries(sc).filter(([, s]) => s.gross != null).map(([h, s]) => [h, s.gross]));
        const withStats = r.holes.filter((h) => { const s = sc[h.id]; return s && (s.putts != null || s.teeOutcome !== 'unknown' || s.gir.source === 'explicit'); }).length;
        out.push({ id: r.id, ownerId: me.id, ownerName: p.name, playDate: r.playDate, layoutId: r.layout.layoutId, ...(w ? { courseId: w.courseId } : {}), course: w?.course ?? `${r.layout.courseName}${r.layout.tee ? ` · ${r.layout.tee.name}` : ''}`,
          tee: r.layout.tee, holes: r.holes, indexAtPlay: p.index, gross, statsCoverage: withStats / Math.max(1, r.holes.length), source: 'app', shareable: r.visibility === 'club' });
      }
    }
    for (const x of await this.imports()) {
      if (x.kind !== 'holes' || !x.layoutId || !x.holes) continue;
      const w = where.get(x.layoutId);
      out.push({ id: x.id, ownerId: me.id, ownerName: me.name, playDate: x.playDate, layoutId: x.layoutId, ...(w ? { courseId: w.courseId, course: w.course } : {}), tee: w?.tee ?? null, holes: x.holes, indexAtPlay: x.indexAtPlay, gross: x.gross ?? {}, statsCoverage: 0, source: 'import_holes', shareable: false });
    }
    return out;
  }

  watch(roundId: string, cb: (r: Round) => void) {
    const set = this.listeners.get(roundId) ?? new Set();
    set.add(cb); this.listeners.set(roundId, set);
    return () => { set.delete(cb); };
  }

  private emit(r: Round) { this.listeners.get(r.id)?.forEach((f) => f(r)); }
}
