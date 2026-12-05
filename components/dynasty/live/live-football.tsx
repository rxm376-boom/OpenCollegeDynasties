'use client';
// A football game you play (docs/LIVE_GAME.md, controls and camera): the live engine plays every
// snap on the home school's own field, the person plays one player at a time with the keyboard, a
// gamepad or touch, and the camera rig frames what that player needs. Between snaps it plays like
// a big game on TV: the stadium open, the run-out, the coin toss, the hold on the result, the
// moment, the celebration, the automatic replay package, player cards, the drive summary, the
// quarter break, halftime and the final. Every shot is skippable with any button.
//
// The game itself runs in FootballRuntime (football-runtime.ts); this screen renders what it
// shows and passes the person's choices back.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import * as E from '../../../lib/dynasty/engine';
import * as FB from '../../../lib/dynasty/football';
import { PauseMenu, confirmGameExit } from './pause-menu';
import { GameBoxScore } from './game-box-score';
import { LivePostgame } from './live-postgame';
import { FootballPersonnel } from './football-personnel';
import { FootballCameraSettings } from './pause-camera';
import { FootballTossPanel } from './football-toss';
import { FootballControlsSettings } from './pause-controls';
import { FootballTimeout } from './football-timeout';
import { LEAD_REACH, type Menu } from '../../../lib/dynasty/live/football-controls';
import {
  clockText,
  gameLine,
  playerOfGame,
  type Angle,
} from '../../../lib/dynasty/live/football-director';
import { playOf } from '../../../lib/dynasty/playbook';
import type { GameRecord, LiveFootballGame } from '../../../lib/dynasty/live/football-game';
import { footballBoxScore } from '../../../lib/dynasty/live/football-box-score';
import type { ShowContext } from '../../../lib/dynasty/broadcast-show';
import { FootballRuntime, type Ui } from './football-runtime';
import { GraphicsSettings, useGraphics } from './graphics-settings';
import type { OnlineGame } from '../../../lib/dynasty/live/online';
import { TouchPad } from './touch-pad';
import {
  LiveFpsReadout,
  LivePauseButton,
  LiveViewport,
  useLiveFps,
  useLivePortrait,
} from './live-viewport';
import {
  ScoreBug,
  ReceiverIcons,
  EdgeMarkers,
  KickMeter,
  PlayerCard,
  DriveSummary,
  ShotTitle,
  WaitOn,
  periodText,
} from './live-hud';
import { CallSheet, UnitSheet } from '../call-sheet';
import { Sheet, askConfirm } from '../overlay';
import { PlayerPortrait } from '../portrait';
import { Segmented } from '../ui';
import { SchoolLogo } from '../school-logo';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import { LivePlayCall } from './live-play-call';
import { LiveMatchup } from './live-matchup';
import { schoolStyle } from '../showcase';
import './live.css';

const MENU_NAME: Record<Menu, string> = {
  audible: 'Audible',
  hot: 'Hot Route',
  motion: 'Motion',
  protect: 'Protection',
  line: 'Line',
  backers: 'Linebackers',
  coverage: 'Coverage',
  blitz: 'Show Blitz',
};
const MOMENT_NAME = {
  touchdown: 'Touchdown',
  takeaway: 'Takeaway',
  safety: 'Safety',
  'field-goal': 'Field Goal',
} as const;
const downText = (m: FB.Match) => {
  if (m.phase !== 'scrimmage') return '';
  const goal = m.distance >= 100 - m.spot;
  return `${['1st', '2nd', '3rd', '4th'][m.down - 1]} & ${goal ? 'Goal' : m.distance}`;
};

export default function LiveFootball({
  world,
  match,
  close,
  initialLoading,
  scheduled = false,
  context,
  online,
}: {
  initialLoading?: ReactNode;
  world: E.World;
  match: FB.Match;
  /** Leaves the game with the match as it stands (final or not) and what the person did. */
  close: (m: FB.Match, record: GameRecord) => void | Promise<void>;
  /** A scheduled game: the pause menu offers the sims, and quitting leaves it unplayed. */
  scheduled?: boolean;
  /** A scheduled game's billing: its event, the ranks, a rivalry and its trophy. */
  context?: ShowContext;
  /** Online against another person: the game is played with their device. */
  online?: OnlineGame;
}) {
  const [rt] = useState(() => {
    const touch =
      typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
    const start = online?.start;
    return new FootballRuntime(
      world,
      match,
      start?.sport === 'football'
        ? (id: string) => start.numbers[id] ?? 0
        : E.matchNumbers(world, match),
      touch,
      scheduled,
      online ?? null,
    );
  });
  // the game going into the season: the final's Continue waits on it
  const [leaving, setLeaving] = useState(false);
  const upright = useLivePortrait();
  const leave = async (record: GameRecord) => {
    setLeaving(true);
    await close(rt.game.m, record);
  };
  const ui: Ui = useSyncExternalStore(rt.subscribe, rt.snapshot, rt.snapshot);
  useEffect(() => {
    if (ui.ready) online?.assetsReady();
  }, [online, ui.ready]);
  const graphics = useGraphics('football');
  const fps = useLiveFps(ui.ready && !upright && !ui.paused && !ui.sheet && !ui.wait);
  const fpsSampler = fps.sampler;
  const canvas = useRef<HTMLCanvasElement>(null),
    drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(
    () => rt.attach(canvas.current!, fpsSampler, graphics.controller),
    [rt, fpsSampler, graphics.controller],
  );

  const m = rt.game.m,
    user = rt.user,
    them = rt.them,
    { stage } = ui;
  const watching = rt.game.autopilot;
  const sides = rt.game.sides(),
    userOff = sides.offense === user,
    offenseSystem = m.teams[user].plan.offense,
    defenseSystem = m.teams[user].plan.defense;
  const local = (e: React.PointerEvent): [number, number] => [e.clientX, e.clientY];
  const quit = () => {
    online?.leave();
    void close(rt.game.m, rt.game.record);
  };

  // ---- the call
  // online the defense calls blind: on a down a kick may come on, a special teams unit instead
  const blind = !!online && !userOff && !ui.call?.offense,
    kickDown = m.phase === 'try' || (m.phase === 'scrimmage' && m.down === 4);
  // the switch holds for the snap it was flipped on (`at`, the match's next event)
  const [unitPick, setUnitPick] = useState<{ at: number; unit: 'defense' | 'special' } | null>(
    null,
  );
  const unit =
    (unitPick?.at === m.events.length ? unitPick.unit : null) ??
    (m.phase === 'try' ? 'special' : 'defense');
  const special = blind && kickDown && unit === 'special';
  const units = (): readonly string[] | null => {
    if (blind && special)
      return m.phase === 'try'
        ? FB.LIVE_UNITS['field-goal-block']
        : [...FB.LIVE_UNITS['punt-return'], ...FB.LIVE_UNITS['field-goal-block']];
    if (m.phase === 'kickoff') return userOff ? FB.LIVE_UNITS.kickoff : FB.LIVE_UNITS.receive;
    if (!userOff && ui.call?.offense) {
      const k = FB.liveKind(m, ui.call.offense);
      if (k === 'punt') return FB.LIVE_UNITS['punt-return'];
      if (k === 'field-goal' || k === 'extra-point') return FB.LIVE_UNITS['field-goal-block'];
    }
    return null;
  };
  const callPanel = () => {
    if (stage !== 'call' || !ui.call) return null;
    const list = units();
    // from the second overtime a try is always a two-point play
    const forcedTwo = m.phase === 'try' && m.otRound >= 2;
    if (m.phase === 'try' && userOff && ui.call.try !== 'two' && !forcedTwo)
      return (
        <div className="live-panel">
          <h2>Try</h2>
          <div className="live-choices">
            <button className="primary" onClick={() => rt.choose('offense', 'extra-point')}>
              Extra Point
            </button>
            <button onClick={() => rt.goForTwo()}>Two-Point</button>
          </div>
        </div>
      );
    const unitSwitch = blind && kickDown && (
      <Segmented
        label="Unit"
        value={special ? 'special' : 'defense'}
        options={[
          ['defense', 'Defense'],
          ['special', 'Special Teams'],
        ]}
        onChange={(v) => setUnitPick({ at: m.events.length, unit: v as 'defense' | 'special' })}
      />
    );
    if (list)
      return (
        <div className="live-panel live-call" data-theme="dark">
          <header className="live-call-heading">
            <h2>Special Teams</h2>
            {unitSwitch}
          </header>
          <UnitSheet units={list} onPick={(id) => rt.choose(userOff ? 'offense' : 'defense', id)} />
        </div>
      );
    const facing = !userOff && ui.call.offense ? playOf(ui.call.offense) : null;
    return (
      <div className="live-panel live-call" data-theme="dark">
        <header className="live-call-heading">
          <h2>
            {userOff
              ? m.phase === 'try'
                ? 'Two-Point Try'
                : 'Offense'
              : facing
                ? `vs ${facing.formation}`
                : 'Defense'}
          </h2>
          {userOff && m.phase === 'scrimmage' && (
            <Segmented
              label="Tempo"
              value={ui.call.hurry ? 'hurry' : 'huddle'}
              options={[
                ['huddle', 'Huddle'],
                ['hurry', 'Hurry Up'],
              ]}
              onChange={(v) => rt.setHurry(v === 'hurry')}
            />
          )}
          {userOff && m.phase === 'try' && !forcedTwo && (
            <button onClick={() => rt.kickInstead()}>Extra Point</button>
          )}
          {unitSwitch}
        </header>
        <CallSheet
          offense={userOff}
          system={userOff ? offenseSystem : defenseSystem}
          recent={rt.recentCalls(userOff)}
          situation={{
            down: m.down,
            distance: m.phase === 'try' ? 3 : m.distance,
            spot: m.spot,
            tryForTwo: m.phase === 'try',
          }}
          onPick={(id) => rt.choose(userOff ? 'offense' : 'defense', id)}
        />
      </div>
    );
  };

  const waitOn = ui.online?.waitOn ?? null;
  const cardAthlete = ui.card ? rt.athlete(ui.card) : null;
  const final = stage === 'final';
  const potg =
    final && m.phase === 'final' && !ui.online?.gone ? rt.athlete(playerOfGame(m)) : null;
  const figures = potg ? gameLine(m, potg.id) : [];
  const totals = (s: string) => FB.teamTotal(m, s);
  const pauseScore = {
    home: m.home,
    away: m.away,
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    period: periodText(m.quarter),
    clock: m.quarter > 4 ? '' : clockText(stage === 'play' ? ui.hud.clock : m.clock),
  };

  return (
    <LiveViewport
      className="live-stage football-game"
      online={!!online}
      allowPortrait={final}
      onExit={() => void confirmGameExit(quit, !!online)}
      style={schoolStyle(user)}
      onPointerDownCapture={(e) =>
        rt.usedDevice(
          e.pointerType === 'touch' ? 'touch' : ui.device === 'touch' ? 'keyboard' : ui.device,
        )
      }
    >
      <canvas
        ref={canvas}
        className="live-canvas"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if (ui.replay?.angle === 'free') drag.current = { x: e.clientX, y: e.clientY };
          else rt.tapField(...local(e));
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          rt.orbitBy(e.clientX - d.x, e.clientY - d.y);
          drag.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onWheel={(e) => {
          if (ui.replay?.angle === 'free') rt.zoomBy(e.deltaY > 0 ? 1.1 : 0.9);
        }}
      />
      {!ui.ready && initialLoading
        ? initialLoading
        : (!ui.ready || ui.wait || leaving) && (
            <div className="live-wait" role="status">
              {leaving ? 'Final Whistle' : (ui.wait ?? 'Building the Stadium')}
            </div>
          )}

      {ui.ready && !final && stage !== 'open' && stage !== 'runout' && stage !== 'toss' && (
        <ScoreBug
          home={m.home}
          away={m.away}
          homeScore={m.homeScore}
          awayScore={m.awayScore}
          quarter={m.quarter}
          clock={stage === 'play' ? ui.hud.clock : m.clock}
          down={downText(m)}
          possession={m.possession}
          timeouts={m.timeouts}
          scored={
            ui.feedback?.scoringSchool
              ? { key: ui.feedback.key, school: ui.feedback.scoringSchool }
              : undefined
          }
          playClock={
            stage === 'play'
              ? ui.hud.playClock
              : online && stage === 'call' && ui.call && ui.online?.left
                ? ui.online.left
                : null
          }
        />
      )}
      {!watching && (stage === 'play' || stage === 'hold') && ui.hud.kick && (
        <KickMeter kick={ui.hud.kick} preview={ui.preview} school={user} />
      )}
      {!watching && stage === 'play' && ui.menu && (
        <div className="live-panel live-menu" role="menu">
          <h2>{ui.menu.hot >= 0 ? `Receiver ${ui.menu.hot + 1}` : MENU_NAME[ui.menu.kind]}</h2>
          {ui.menu.items.map((it, i) => (
            <button
              key={it.label}
              role="menuitem"
              className={i === ui.menu!.at ? 'is-on' : undefined}
              onClick={() => rt.pickMenu(i)}
            >
              <b>{i + 1}</b>
              {it.label}
            </button>
          ))}
        </div>
      )}
      {!watching &&
        ui.device === 'touch' &&
        stage === 'play' &&
        !ui.menu &&
        !ui.sheet &&
        !upright && (
          <TouchPad
            controls={rt.controls}
            role={ui.hud.role}
            local={local}
            nearest={() => rt.nearest()}
            adjust={() => rt.openAdjust()}
            cycle={() => rt.cycle()}
            onPreview={(p) => rt.setPreview(p)}
            tap={(x, y) => rt.tapField(x, y)}
          />
        )}
      {/* over the pad, so a tap on a receiver throws to him */}
      {!watching && stage === 'play' && (
        <>
          <ReceiverIcons
            icons={ui.hud.icons}
            touch={ui.device === 'touch'}
            local={local}
            onDown={(n, e) => rt.controls.press(`t${n}` as 't1', e.timeStamp, true)}
            onUp={(n, e) => rt.controls.release(`t${n}` as 't1', e.timeStamp)}
            onLead={(dx, dy) => rt.controls.setLead(dx / LEAD_REACH, dy / LEAD_REACH)}
          />
          <EdgeMarkers markers={ui.hud.markers} />
        </>
      )}
      {ui.ready && !ui.sheet && !final && (
        <LivePauseButton online={!!online} onClick={() => rt.pause()} />
      )}

      {ui.ready && stage === 'open' && (
        <LiveMatchup
          sport="football"
          away={m.away}
          home={m.home}
          neutral={!!m.neutral}
          label={
            scheduled || context ? billing(match, context) : online ? 'Online Match' : 'Quick Play'
          }
          ranks={context?.ranks}
        />
      )}
      {!watching && stage === 'toss' && ui.ready && !ui.tossAnimating && (
        <FootballTossPanel runtime={rt} toss={ui.toss} overtime={m.otRound > 0} waitOn={waitOn} />
      )}

      {!watching && callPanel()}
      {online && stage === 'call' && !ui.call && waitOn && (
        <div className="live-panel">
          <WaitOn school={waitOn} />
        </div>
      )}
      {online && stage === 'hold' && !ui.flag && waitOn && (
        <div className="live-panel">
          <h2>Flag</h2>
          <WaitOn school={waitOn} />
        </div>
      )}
      {online && !!ui.online?.away && stage !== 'final' && (
        <div className="live-panel live-away" role="status">
          <h2>{`${them} Disconnected`}</h2>
          <WaitOn school={them} seconds={ui.online.away} />
        </div>
      )}
      {!watching && stage === 'hold' && ui.flag && (
        <div className="live-panel live-flag">
          <h2>{ui.flag.title}</h2>
          <div className="live-choices">
            {ui.flag.choices.map((c, i) => (
              <button
                key={c.label}
                className={ui.flag!.best === i ? 'is-best' : undefined}
                onClick={() => rt.chooseFlag(i)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {stage === 'moment' &&
        ui.moment &&
        (ui.moment.kind === 'safety' ||
          ui.moment.kind === 'field-goal' ||
          (!ui.feedback && !ui.ruling)) && (
          <ShotTitle eyebrow={periodText(m.quarter)}>
            <b>{MOMENT_NAME[ui.moment.kind]}</b>
          </ShotTitle>
        )}
      {cardAthlete && stage !== 'call' && (
        <PlayerCard
          school={cardAthlete.school}
          name={cardAthlete.name}
          number={rt.numberOf(cardAthlete.id)}
          position={cardAthlete.position}
          line={gameLine(m, cardAthlete.id)}
        />
      )}
      {ui.drive && stage === 'call' && <DriveSummary {...ui.drive} />}
      <FootballPlayCall ui={ui} />
      {(stage === 'replay' || stage === 'highlights') && ui.replay && (
        <div className="live-replay">
          <b className="replay-tag">{stage === 'highlights' ? 'Highlights' : 'Replay'}</b>
          {ui.replay.controls && (
            <div className="replay-controls">
              <Segmented
                label="Angle"
                value={ui.replay.angle}
                options={[
                  ['yours', 'Your View'],
                  ['end-zone', 'End Zone'],
                  ['sideline', 'Sideline'],
                  ['all-22', 'All-22'],
                  ['free', 'Free'],
                ]}
                onChange={(a) => rt.setReplayAngle(a as Angle | 'free')}
              />
              <Segmented
                label="Speed"
                value={String(ui.replay.speed)}
                options={[
                  ['1', 'Full'],
                  ['0.5', 'Half'],
                  ['0.25', 'Quarter'],
                ]}
                onChange={(v) => rt.setReplaySpeed(Number(v))}
              />
              <div className="replay-steps">
                <button
                  className="small"
                  aria-label="Back One Second"
                  onClick={() => rt.scrub(-60)}
                >
                  -1s
                </button>
                <button className="small" aria-label="Back One Frame" onClick={() => rt.scrub(-1)}>
                  -1
                </button>
                <button className="small" onClick={() => rt.toggleReplay()}>
                  {ui.replay.paused ? 'Play' : 'Pause'}
                </button>
                <button
                  className="small"
                  aria-label="Forward One Frame"
                  onClick={() => rt.scrub(1)}
                >
                  +1
                </button>
                <button
                  className="small"
                  aria-label="Forward One Second"
                  onClick={() => rt.scrub(60)}
                >
                  +1s
                </button>
                <button className="small primary" onClick={() => rt.replayDone()}>
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {stage === 'break' && (
        <ShotTitle eyebrow={`End of the ${periodText(m.quarter - 1)} Quarter`}>
          <span className="shot-score">{`${m.away} ${m.awayScore}  ·  ${m.home} ${m.homeScore}`}</span>
        </ShotTitle>
      )}
      {stage === 'half' && (
        <div className="live-panel live-half">
          <h2>Halftime</h2>
          {/* fixed order: the team stats in the broadcast's order */}
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  <th />
                  <th className="num">
                    <SchoolLogo name={m.away} size={28} />
                  </th>
                  <th className="num">
                    <SchoolLogo name={m.home} size={28} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Score', (s: string) => (s === m.home ? m.homeScore : m.awayScore)],
                    ['Passing', (s: string) => totals(s)[2]],
                    ['Rushing', (s: string) => totals(s)[6]],
                    ['Turnovers', (s: string) => totals(s)[4] + totals(s)[21]],
                    ['Sacks', (s: string) => totals(s)[12]],
                  ] as [string, (s: string) => number][]
                ).map(([label, f]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className="num">{f(m.away)}</td>
                    <td className="num">{f(m.home)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="live-choices">
            {rt.hasHighlights(false) && (
              <button onClick={() => rt.playHighlights(false)}>Highlights</button>
            )}
            <button className="primary" onClick={() => rt.secondHalf()}>
              Continue
            </button>
          </div>
        </div>
      )}
      {final && !leaving && (
        <LivePostgame
          sport="football"
          school={user}
          teams={[
            { school: m.away, score: m.awayScore },
            { school: m.home, score: m.homeScore },
          ]}
          title={ui.online?.gone ? 'Left the Game' : undefined}
          leader={
            potg && figures.some(({ value }) => /[1-9]/.test(value))
              ? {
                  name: potg.name,
                  school: potg.school,
                  figures,
                }
              : undefined
          }
          stats={<FootballGameBoxScore game={rt.game} />}
          onHighlights={rt.hasHighlights(true) ? () => rt.playHighlights(true) : undefined}
          onContinue={() => void leave(rt.game.record)}
        />
      )}

      {fps.visible && <LiveFpsReadout sampler={fpsSampler} />}
      {ui.sheet === 'timeout' && (
        <FootballTimeout
          game={rt.game}
          school={user}
          score={pauseScore}
          down={downText(m)}
          online={!!online}
          left={ui.online?.left}
          close={() => rt.resume()}
          stats={<FootballGameBoxScore game={rt.game} />}
        />
      )}
      {ui.sheet === 'pause' && (
        <PauseMenu
          sport="football"
          online={!!online}
          close={() => rt.resume()}
          quit={quit}
          score={pauseScore}
          camera={
            <FootballCameraSettings
              settings={ui.camera}
              change={(next) => rt.setCamera(next)}
              unit={rt.cameraProfile()}
              preview={rt.setCameraPreview}
            />
          }
          controls={<FootballControlsSettings online={!!online} />}
          autopilot={
            online
              ? undefined
              : {
                  on: watching && !rt.returnControl,
                  returning: rt.returnControl,
                  change: (on) => rt.setAutopilot(on),
                }
          }
          graphics={
            <GraphicsSettings
              value={graphics.value}
              change={graphics.change}
              showFps={fps.enabled}
              setShowFps={fps.change}
            />
          }
          lineup={!online && <FootballPersonnel game={rt.game} school={user} />}
          stats={<FootballGameBoxScore game={rt.game} />}
          gameActions={
            (rt.canTimeout() ||
              rt.hasReplay() ||
              (scheduled && (rt.canSim('half') || rt.canSim('end')))) && (
              <div className="pause-game-actions">
                {rt.canTimeout() && <button onClick={() => rt.timeout()}>Timeout</button>}
                {rt.hasReplay() && (
                  <button onClick={() => rt.instantReplay()}>Instant Replay</button>
                )}
                {scheduled &&
                  (['half', 'end'] as const)
                    .filter((to) => rt.canSim(to))
                    .map((to) => {
                      const label = to === 'half' ? 'Sim to Halftime' : 'Sim to End';
                      return (
                        <button
                          key={to}
                          className="danger"
                          onClick={async () => {
                            if (
                              await askConfirm({
                                title: label,
                                message:
                                  to === 'half'
                                    ? 'Both staffs play the rest of the half.'
                                    : 'Both staffs play the rest of the game.',
                                confirm: label,
                                danger: true,
                              })
                            )
                              void rt.sim(to);
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
              </div>
            )
          }
        />
      )}
      {ui.sheet === 'adjust' && (
        <Sheet title="Adjust" close={() => rt.closeSheet()}>
          <div className="live-pause">
            {(userOff
              ? (['audible', 'hot', 'motion', 'protect'] as Menu[])
              : (['line', 'backers', 'coverage', 'blitz'] as Menu[])
            ).map((k) => (
              <button key={k} onClick={() => rt.openMenu(k)}>
                {MENU_NAME[k]}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </LiveViewport>
  );
}

function FootballGameBoxScore({ game }: { game: LiveFootballGame }) {
  const data = footballBoxScore(game);
  const athletes = new Map(
    data.teams.flatMap(({ school }) => game.m.teams[school].players.map((p) => [p.id, p] as const)),
  );
  const categories = data.categories.map((category) => ({
    ...category,
    rows: category.rows.map((row) => ({
      ...row,
      portrait: <PlayerPortrait subject={athletes.get(row.id)!} school={row.school} cutout />,
    })),
  }));
  return (
    <>
      {data.normalized && <p className="text-sm text-muted-foreground">Stats per 60 minutes</p>}
      <GameBoxScore data={{ ...data, categories }} />
    </>
  );
}

function FootballPlayCall({ ui }: { ui: Ui }) {
  const { stage, ruling, feedback } = ui;
  const visible =
    ui.ready &&
    !ui.sheet &&
    !ui.flag &&
    (stage === 'hold' ||
      stage === 'moment' ||
      stage === 'celebrate' ||
      stage === 'call' ||
      stage === 'break' ||
      stage === 'half');
  const result = visible ? (ruling ?? feedback) : null;
  const abbreviation = result ? schoolAbbr(result.school) : '';
  const teamAccent = result ? schoolStyle(result.school) : undefined;
  const call =
    result && 'outcome' in result
      ? {
          key: result.key,
          kind: 'penalty' as const,
          title: 'Penalty',
          detail: `${result.title} · ${abbreviation}${result.number === null ? '' : ` #${result.number}`}`,
          award: result.label,
          outcome: result.outcome,
        }
      : result
        ? {
            ...result,
            detail: result.detail ? `${abbreviation} · ${result.detail}` : abbreviation,
            award: result.award === 'Ball' ? `${abbreviation} Ball` : result.award,
          }
        : undefined;
  return <LivePlayCall call={call} accent={teamAccent} />;
}

/** The open's eyebrow: the event (a bowl, a title game, a playoff round), a rivalry's trophy, or
 *  the week. */
function billing(m: FB.Match, c?: ShowContext) {
  const round =
    c?.stage === 'championship'
      ? 'National Championship'
      : c?.stage === 'semifinal'
        ? 'Playoff Semifinal'
        : c?.stage === 'playoff'
          ? 'Playoff'
          : '';
  return c?.event || round || c?.trophy || `${m.year} · Week ${m.week}`;
}
