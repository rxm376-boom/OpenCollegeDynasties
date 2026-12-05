'use client';
import * as E from '../../lib/dynasty/engine';
import * as FCS from '../../lib/dynasty/fcs';
import { PostseasonGames } from './college-season';
import { BracketBoard } from './bracket-board';
import { openBracketStage } from './bracket-stage';
import { PlayoffActions, footballBoard } from './playoff-board';
import { type PlayGame } from './play-live';

/** The 24-team FCS playoff and the Legacy Classic. */
export default function FcsPlayoff({
  world: w,
  run,
  play,
  box,
  busy,
  readOnly,
}: {
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  play: PlayGame;
  box: (id: string) => void;
  busy: boolean;
  readOnly: boolean;
}) {
  const f = FCS.fcsSeason(w),
    board = footballBoard(w, true, box),
    { field, rounds } = board,
    celebration = f?.celebration;
  return (
    <>
      {!field.length ? (
        <p className="empty-state">No FCS playoff field yet.</p>
      ) : (
        <>
          <PlayoffActions
            world={w}
            bracket="fcs"
            rounds={rounds}
            mine={board.mine}
            busy={busy}
            readOnly={readOnly}
            run={run}
            play={play}
          />
          <BracketBoard
            rounds={rounds}
            games={board.games}
            champion={board.champion}
            championLine={board.championLine}
            sport={board.sport}
            expand={() => openBracketStage('fcs')}
            user={w.commissioner ? undefined : w.user}
          />
        </>
      )}
      <h3>Legacy Classic</h3>
      {celebration ? (
        <PostseasonGames
          world={w}
          games={[celebration]}
          play={play}
          box={box}
          busy={busy}
          readOnly={readOnly}
        />
      ) : (
        <p className="empty-state">No Celebration Bowl matchup yet.</p>
      )}
    </>
  );
}
