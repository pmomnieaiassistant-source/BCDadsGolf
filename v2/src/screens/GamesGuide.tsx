// Every game the app can score, to scroll through: what it is, who can play it, and what can be set.
// Read straight from the format registry, so a new game shows up here when it is added there.
import { Top } from '../components/ui';
import { FORMATS, CLASSIC_GAMES } from '../domain/games/registry';
import { FLAGS } from '../app/flags';
import type { GameFormat } from '../domain/games/types';

/** Plain facts about a game, in the order a golfer asks them. */
export function gameFacts(f: GameFormat<any>): string[] {
  const c = f.compatibility;
  const out = [c.minPlayers === c.maxPlayers ? `${c.minPlayers} players` : `${c.minPlayers} to ${c.maxPlayers} players`];
  if (c.holes) out.push(`all ${c.holes} holes`);
  out.push(c.asynchronous ? 'can be played on different days' : 'same group, same day');
  if (c.crossCourse) out.push('can be played on different courses');
  if (c.ghost) out.push('works with a ghost'); else if (c.requiresLiveDecisions) out.push('needs live calls, so no ghost');
  if (c.needsHandicap) out.push('course handicap required');
  if (c.needsPutts) out.push('needs putts each hole');
  return out;
}

export function GamesGuide() {
  const games = [...FORMATS].filter(f=>FLAGS.classicGames||FLAGS.designLab||!CLASSIC_GAMES.some(id=>id===f.id)).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <main>
      <Top back="#/play" title="Games" />
      <div className="art marksman" aria-hidden="true" />
      <p>Add games when you start a round or from Competition during play. They all use the same scorecard.</p>
      {games.map((f) => (
        <section className="card" key={f.id} id={`game-${f.id}`}>
          <div className="title">{f.name}</div>
          <p style={{ margin: '6px 0' }}>{f.summary}</p>
          <p className="small muted">{gameFacts(f).join(' · ')}</p>
          {f.fields.length > 0 && <p className="small">You choose: {f.fields.map((x) => x.label.toLowerCase()).join(', ')}.</p>}
        </section>
      ))}
      <a className="btn primary block" href="#/play/new" style={{ marginTop: 12 }}>Start a round</a>
    </main>
  );
}
