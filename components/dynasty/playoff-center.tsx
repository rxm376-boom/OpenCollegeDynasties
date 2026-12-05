'use client';
import { Tabs } from './tabs';
import { BracketBoard } from './bracket-board';
import { openBracketStage } from './bracket-stage';
import { PlayoffActions, footballBoard } from './playoff-board';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as PS from '../../lib/dynasty/postseason';
import { PostseasonGames } from './college-season';
import FcsPlayoff from './fcs-playoff';
import { isFcs } from '../../lib/dynasty/divisions';
import { type PlayGame } from './play-live';
export default function PlayoffCenter({
  world: w,
  run,
  readOnly,
  busy,
  box,
  play,
}: {
  play: PlayGame;
  box: (id: string) => void;
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  readOnly: boolean;
  busy: boolean;
}) {
  const ps = PS.postseasonOf(w),
    [section, setSection] = useState(
      w.phase === 'championship'
        ? 'titles'
        : w.fcs && isFcs(w, w.user) && !w.commissioner
          ? 'fcs'
          : 'playoff',
    );
  const board = footballBoard(w, false, box),
    { field, size, rounds } = board;
  const games = section === 'titles' ? ps?.titleGames || [] : ps?.bowls || [];
  return (
    <div className="playoff-center">
      <Tabs
        level={2}
        label="Postseason"
        value={section}
        onChange={setSection}
        items={[
          ['titles', 'Conference championships'],
          ['playoff', 'Playoff'],
          ['bowls', 'Bowls'],
          ...(w.fcs ? [['fcs', 'FCS playoff'] as [string, string]] : []),
        ]}
      />
      {section === 'fcs' && (
        <FcsPlayoff world={w} run={run} play={play} box={box} busy={busy} readOnly={readOnly} />
      )}
      {section !== 'playoff' && section !== 'fcs' && (
        <>
          <div className="filter-bar">
            {section === 'bowls' && w.phase === 'playoff' && !w.league && (
              <button
                disabled={readOnly || busy || !games.some((g) => !g.winner)}
                onClick={() => run({ type: 'simulateBowls' })}
              >
                Simulate remaining bowls
              </button>
            )}
            {section === 'titles' && w.phase === 'championship' && !w.league?.commissioners && (
              <button
                className="primary"
                disabled={readOnly || busy}
                onClick={() => run({ type: 'advance' })}
              >
                Finish championship week
              </button>
            )}
            {section === 'titles' && (
              <span className="fine-print">{PS.titleGameLine(w) + ' ' + PS.bidLine(w)}</span>
            )}
          </div>
          {games.length ? (
            <PostseasonGames
              world={w}
              games={games}
              play={play}
              box={box}
              busy={busy}
              readOnly={readOnly}
            />
          ) : (
            <p className="empty-state">
              {section === 'titles' ? 'No title games yet.' : 'No bowl pairings yet.'}
            </p>
          )}
        </>
      )}
      {section === 'playoff' &&
        (!field.length ? (
          <p className="empty-state">{`The committee selects a ${size}-team field after championship week.`}</p>
        ) : (
          <>
            <PlayoffActions
              world={w}
              bracket="fbs"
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
              expand={() => openBracketStage('fbs')}
              user={w.commissioner ? undefined : w.user}
            />
          </>
        ))}
    </div>
  );
}
