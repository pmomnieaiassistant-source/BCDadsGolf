// What every tab of a live round shares: how to read a score, who may write, where the round lives, and the
// one short game summary used on the Hole and Card tabs.
import { createContext } from 'react';
import type { RoundCommand } from '../../data/backend';
import { pointsLine } from '../../domain/games/cardRow';
import { formatById } from '../../domain/games/registry';
import type { GameResult } from '../../domain/games/types';
import { allocateStrokes } from '../../domain/golf/handicap';
import { ghostLabel } from '../../domain/ghost/ghost';
import { gameResult, ghostGross, type Participant, type Round } from '../../domain/round/round';

export type Game = Round['games'][number];
export type Results = Array<{ g: Game; res: GameResult }>;
/** Sends one round command; true when it was saved. */
export type Send = (c: RoundCommand) => Promise<boolean>;
/** Sends one round command and gives back the round as saved (null when it was refused). */
export type SendRound = (c: RoundCommand) => Promise<Round | null>;

/** Where this round's screens live (no leading #). The design lab mounts rounds under its own path. */
export const Base = createContext('');
/** On a guest's scorecard link: the guest's own card id (the only card they can enter). */
export const GuestPid = createContext<string | null>(null);

export const grossAt = (r: Round, pid: string, holeId: string) =>
  r.ghosts?.[pid] ? ghostGross(r, pid, holeId) : r.scores[pid]?.[holeId]?.gross ?? null;

export const nameOf = (r: Round, p: Participant) => (r.ghosts?.[p.id] ? ghostLabel(r.ghosts[p.id]!) : p.name);

/** Only golfers in the round keep a journal on it (a guest or ghost has no account). */
export const isPlayer = (r: Round, meId: string) =>
  r.participants.some((p) => p.kind === 'member' && p.memberId === meId);

export const strokesOn = (r: Round, p: Participant) =>
  p.courseHandicap === null ? null : allocateStrokes(p.courseHandicap, r.holes);

/** A game that cannot be worked out still shows, with the reason as its headline. */
export function safeResult(r: Round, g: Game): GameResult {
  try {
    return gameResult(r, g);
  } catch (e) {
    return { status: 'in_progress', headline: (e as Error).message, points: {}, lines: [], needs: null };
  }
}

export const isNassau = (g: Game) => g.formatId === 'nassau' || g.formatId === 'team_nassau';

/** "Kevin", "Kevin and Chris", "Kevin, Chris and Bob". */
export function namesList(names: string[]) {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * The games in a round, one short line each: the same on the Hole tab (the first few) and the Card tab (all, with
 * points). A Nassau shows its front, back and overall bets.
 */
export function GameLines({ r, results, max, points = false, moreHref }: {
  r: Round; results: Results; max?: number; points?: boolean; moreHref?: string;
}) {
  if (!results.length) return null;
  const name = (pid: string) => r.participants.find((p) => p.id === pid)?.name ?? '?';
  // A Nassau first: it carries the most at once.
  const ordered = [...results].sort((a, b) => Number(isNassau(b.g)) - Number(isNassau(a.g)));
  const shown = max === undefined ? ordered : ordered.slice(0, max);
  const more = shown.length < ordered.length || shown.some(({ g, res }) => isNassau(g) && res.lines.length > 3);
  return (
    <div className="game-lines">
      {shown.map(({ g, res }) => {
        const pts = points ? pointsLine(res, g.playerIds, name) : null;
        return (
          <div className="game-line" key={g.id}>
            <b>{formatById(g.formatId)?.name ?? 'Game'}</b>
            <div className="game-line-text">
              {isNassau(g) && res.lines.length
                ? res.lines.slice(0, 3).map((l, i) => <div key={i}>{l.text}</div>)
                : <span>{res.headline}</span>}
              {pts && <div className="muted num">Points: {pts}</div>}
            </div>
            {res.status === 'complete' && <span className="game-line-final">final</span>}
          </div>
        );
      })}
      {more && moreHref && <a className="link small game-lines-more" href={moreHref}>All games ›</a>}
    </div>
  );
}
