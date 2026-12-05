'use client';
// The football playoffs (FBS and FCS) on the bracket board: their games, the player's own game to
// play, and Sim To.
import * as E from '../../lib/dynasty/engine';
import * as FCS from '../../lib/dynasty/fcs';
import * as PS from '../../lib/dynasty/postseason';
import C from '../../lib/dynasty/competition';
import type * as CAL from '../../lib/dynasty/calendar';
import { SimToRound, footballRoundDate, type BoardGame, type BoardRound } from './bracket-board';
import { PlayButton, type PlayGame } from './play-live';

type Game = { id: string; a: string | null; b: string | null; bye: boolean; winner: string | null };

/** A football bracket's games for the board, byes left out (the top seeds start a round later). */
export function boardGames(
  w: E.World,
  rounds: Game[][],
  field: string[],
  prefix: string,
  box?: (id: string) => void,
): BoardGame[] {
  return rounds.flatMap((games, r) =>
    games
      .map((g, j) => ({ g, j }))
      .filter(({ g }) => !g.bye)
      .map(({ g, j }) => {
        const id = prefix + g.id,
          result = g.winner ? w.statistics?.boxes[id] : undefined,
          slot = (n: string | null) => ({
            name: n,
            seed: n ? field.indexOf(n) + 1 : undefined,
            score:
              n && result ? (n === result.home ? result.homeScore : result.awayScore) : undefined,
          });
        return {
          id: g.id,
          round: r,
          a: slot(g.a),
          b: slot(g.b),
          winner: g.winner,
          ...(r < rounds.length - 1
            ? { next: 'r' + (r + 1) + 'g' + Math.floor(j / 2), slot: j % 2 ? 'b' : 'a' }
            : {}),
          ...(box && w.statistics?.boxes[id] ? { open: () => box(id) } : {}),
        } as BoardGame;
      }),
  );
}

/** A football playoff (FBS, or FCS) ready for the board: its rounds with their dates, games,
 * champion and the pennant's line. Games open their box score when `box` is given. */
export function footballBoard(w: E.World, fcs: boolean, box?: (id: string) => void) {
  const b = fcs ? FCS.bracket(w) : E.bracket(w),
    field = (fcs ? FCS.fcsSeason(w)?.field : w.field) || [],
    prefix = fcs ? 'fcs:' : 'playoff:',
    size = field.length || (fcs ? FCS.playoffSize(w) : PS.playoffSize(w)),
    rounds: BoardRound[] = C.roundNames(size).map((name: string, i: number) => ({
      round: i,
      name,
      date: footballRoundDate(w, i, fcs),
    }));
  return {
    field,
    size,
    rounds,
    mine: ownPlayoffGame(w, field.length ? b.rounds : [], prefix),
    games: field.length ? boardGames(w, b.rounds, field, prefix, box) : [],
    champion: field.length ? b.champion : null,
    championLine: w.year + (fcs ? ' FCS Champions' : ' National Champions'),
    sport: fcs ? ('fcs' as const) : ('football' as const),
  };
}

/** The player's own game still to play in the bracket's open round, as its game id. */
export function ownPlayoffGame(w: E.World, rounds: Game[][], prefix: string) {
  if (w.commissioner) return undefined;
  const open = rounds.find((r) => r.some((g) => g.a && g.b && !g.bye && !g.winner)),
    g = open?.find((g) => !g.winner && g.a && g.b && [g.a, g.b].includes(w.user));
  return g ? prefix + g.id : undefined;
}

/** Above the bracket: the player's game to play, and Sim To. */
export function PlayoffActions({
  world: w,
  bracket,
  rounds,
  mine,
  busy,
  readOnly,
  run,
  play,
}: {
  world: E.World;
  bracket: CAL.PostseasonBracket;
  rounds: BoardRound[];
  mine?: string;
  busy: boolean;
  readOnly: boolean;
  run: (a: E.Action) => Promise<void>;
  play: PlayGame;
}) {
  const playable = !!mine && !readOnly && ['championship', 'playoff'].includes(w.phase),
    playButton = playable && <PlayButton id={mine!} play={play} busy={busy} />;
  if (w.league || readOnly || w.phase !== 'playoff')
    return playButton ? <div className="filter-bar">{playButton}</div> : null;
  return (
    <SimToRound world={w} bracket={bracket} rounds={rounds} busy={busy} run={run}>
      {playButton}
    </SimToRound>
  );
}
