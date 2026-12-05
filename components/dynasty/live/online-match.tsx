'use client';
// A live game against another person on their own device (docs/LIVE_GAME.md, online head to
// head), in either sport: the room both devices meet in, the versus screen while they get ready
// (each picking their own school first in a quick game), then the sport's live screen with the
// game played through the match protocol (lib/dynasty/live/online.ts). A device that drops or
// reloads comes back to the same game. The one way any game is played against a person.
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Sport } from '../../../lib/dynasty/calendar';
import type * as E from '../../../lib/dynasty/engine';
import { showContext } from '../../../lib/dynasty/postseason';
import type { HoopsFlow } from '../../../lib/dynasty/live/hoops-versus';
import { Tape } from '../../../lib/dynasty/live/hoops-record';
import {
  OnlineGame,
  startSchools,
  type RoomAddress,
  type Start,
} from '../../../lib/dynasty/live/online';
import type { Flow } from '../../../lib/dynasty/live/versus';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import { schoolColors } from '../../../lib/dynasty/school-colors';
import { brandOf, campusSpec, neutralCampus } from '../campus/from-world';
import type { CampusSpec } from '../campus/spec';
import { luminance, type Brand } from '../campus/textures';
import { Notice } from '../overlay';
import { QuickLoading } from '../quick-loading';
import { QuickHeading, Versus, VersusSide, type Teams } from '../versus';
import { HoopsLiveGame } from './hoops-live-game';
import { useLiveFullscreen } from './live-viewport';
import type { TeamBug } from './hoops-hud';
import '../styles/live-game.css';

const loadFootball = () => import('./live-football');
const LiveFootball = lazy(loadFootball);
type Floor = { spec: CampusSpec; brand: Brand };

/** The home team wears white; the visitors their darker color. */
const HOME_JERSEY = '#f2f1ec';

export type OnlinePlay = {
  address: RoomAddress;
  /** This device has the home school (it builds the game and makes the direct-link offer). */
  home: boolean;
  /** On the home device: the game's start, from this device's world (with picks, from both
   *  people's schools). */
  build?: (home?: string, away?: string) => Promise<Start> | Start;
  /** A quick game: each person picks their own school first, from these. */
  pick?: { teams: Teams; them: string; sport: Sport; rated: boolean };
  /** The schools, home first, when they are set before the game (a league game). */
  schools?: [string, string];
  /** The world the game's stadium and names come from. */
  world: (s: Start) => Promise<E.World> | E.World;
  /** What the versus screen shows under the schools (a code to share, the opponent's rating). */
  waiting?: ReactNode;
  /** The game is over on this device: what it hands in (a season's result, a quick game's). */
  finished?: (r: { start: Start; record: unknown; flow: Flow }) => Promise<void> | void;
  /** This person left before the end; the other device's staff plays their school. */
  left?: () => void;
  /** This person backed out before the game began. */
  cancel?: () => void;
  /** The screen opened: this person is in the room. */
  opened?: () => void;
  close: () => void;
};

export default function OnlineMatch(props: OnlinePlay) {
  const [online] = useState(
    () =>
      new OnlineGame({
        address: props.address,
        home: props.home,
        build: props.build,
        picking: !!props.pick,
        rated: props.pick?.rated,
      }),
  );
  useSyncExternalStore(online.subscribe, online.snapshot, online.snapshot);
  const [world, setWorld] = useState<E.World | null>(null),
    [floor, setFloor] = useState<Floor | null>(null),
    [error, setError] = useState(''),
    [done, setDone] = useState(false);
  const fullscreen = useLiveFullscreen(!done && !error);
  const canceled = useRef(false);
  const problem = online.quickProblem;
  const lobbyError = problem || online.refused || (!done && error);
  useEffect(() => {
    if (!lobbyError || !props.pick || canceled.current) return;
    canceled.current = true;
    online.cancelQuickLobby();
    online.close();
    props.cancel?.();
  }, [lobbyError, online, props]);
  useEffect(() => {
    props.opened?.();
    // a quick game starts from a random school of the person's
    const teams = props.pick?.teams ?? [];
    if (teams.length) online.pick(teams[Math.floor(Math.random() * teams.length)].name, false);
    return () => online.close();
    // one room for the screen's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // the world for the stadium and the names, once the game's start is known
  const start = online.start;
  const footballContext = useMemo(
    () =>
      'league' in props.address && world && start?.sport === 'football'
        ? showContext(world, start.match)
        : undefined,
    [props.address, world, start],
  );
  useEffect(() => {
    if (!start) return;
    let alive = true;
    void Promise.resolve(props.world(start))
      .then(async (w) => {
        if (!alive) return;
        if (props.pick) {
          if (start.sport === 'football') await loadFootball();
          else {
            const spec = campusSpec(w, start.opts.home.school);
            const brand = await brandOf(spec);
            if (alive) setFloor({ spec, brand });
          }
        }
        if (!alive) return;
        setWorld(w);
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const v = online.versus;
  /** The game is over here (the final, or this person left): it goes in once, then the screen
   *  closes. */
  const finish = async () => {
    if (done) return;
    setDone(true);
    const over = v?.phase === 'over' && !v.gone;
    try {
      if (over && v && start)
        // the sport's own record of the game (a versus record also holds its lobby): what a
        // season or a league plays again
        await props.finished?.({
          start,
          record: (v.flow.record() as { game: unknown }).game,
          flow: v.flow,
        });
      else props.left?.();
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    online.close();
    props.close();
  };
  const leaveLobby = () => {
    if (!canceled.current) {
      canceled.current = true;
      online.cancelQuickLobby();
      props.cancel?.();
      online.close();
    }
    props.close();
  };

  if (online.refused || error || problem)
    return (
      <Notice
        title={
          problem
            ? 'Match Canceled'
            : online.refused
              ? 'Can’t Join This Game'
              : 'Something Went Wrong'
        }
        message={problem || online.refused || error}
        close={() => (error && done ? props.close() : leaveLobby())}
      />
    );

  const playing = !!v && (v.k > 0 || v.phase !== 'stop');
  let lobby: ReactNode = null;
  if (!playing || !world || !start) {
    const [home, away] = start ? startSchools(start) : (props.schools ?? ['', '']);
    const me = start ? online.me : props.home ? home : away,
      them = start ? online.them : props.home ? away : home;
    if (props.pick) {
      const { mine, theirs, quickCountdown, quickPickLeft, quickPreparing } = online;
      const { teams, sport } = props.pick;
      const taken = !!theirs && theirs.school === mine.school;
      const yourSchool = me || mine.school;
      const theirSchool = them || theirs?.school || '';
      const status =
        quickCountdown !== null
          ? quickCountdown > 0
            ? 'Starting in ' + quickCountdown
            : 'Starting Game'
          : quickPreparing
            ? 'Getting the Game Ready'
            : !online.peer
              ? 'Waiting for Opponent'
              : mine.ready && !taken
                ? 'Waiting for Opponent to Lock In'
                : 'Choose Your School';
      lobby = (
        <Versus
          title="Quick Play"
          sport={sport}
          heading={
            <div className="quick-heading">
              <QuickHeading sport={sport} />
              <div className="quick-lobby-status">
                <span role="status">{status}</span>
                {quickPickLeft !== null && (
                  <time aria-label={quickPickLeft + ' seconds left'}>{`${quickPickLeft}s`}</time>
                )}
              </div>
            </div>
          }
          left={
            <VersusSide
              broadcast={sport}
              label="You"
              school={yourSchool}
              teams={teams}
              onChange={(s) => online.pick(s, false)}
              locked={quickPreparing || (mine.ready && !taken)}
              not={theirs?.school}
              status={taken ? 'School Taken' : mine.ready ? 'Ready' : undefined}
            />
          }
          right={
            <VersusSide
              broadcast={sport}
              label={props.pick.them}
              school={theirSchool}
              teams={teams}
              locked={!!theirs?.ready || quickPreparing}
              status={
                !online.peer ? 'Not Here' : theirs?.ready || quickPreparing ? 'Ready' : 'Choosing'
              }
            />
          }
        >
          <div className="quick-lobby-actions">
            {!online.peer && !quickPreparing && props.waiting}
            <div className="action-row">
              <button className="versus-leave" onClick={leaveLobby}>
                Leave Lobby
              </button>
              {!quickPreparing && (!mine.ready || taken) && (
                <button
                  className="primary"
                  disabled={taken || !online.peer || quickPickLeft === null || !mine.school}
                  onClick={() => {
                    fullscreen.enter();
                    online.pick(mine.school, true);
                  }}
                >
                  Lock In School
                </button>
              )}
            </div>
          </div>
        </Versus>
      );
      if (!v || !world || !start) return lobby;
    } else {
      const iAmIn = !!v && !v.mineToDecide,
        theyAreIn = !!v && v.theyDecided;
      return (
        <Versus
          title="Online Game"
          left={<VersusSide label="You" school={me} status={iAmIn ? 'Ready' : undefined} />}
          right={
            <VersusSide
              label="Opponent"
              school={them}
              status={
                online.linkState === 'offline'
                  ? 'Reconnecting'
                  : !online.peer
                    ? 'Not Here'
                    : theyAreIn
                      ? 'Ready'
                      : 'Here'
              }
            />
          }
        >
          {props.waiting}
          <button className="versus-leave" onClick={leaveLobby}>
            Leave Game
          </button>
          {v?.mineToDecide && (
            <button
              className="primary versus-go"
              onClick={() => {
                fullscreen.enter();
                v.decide({});
              }}
            >
              Ready
            </button>
          )}
          {(!v || !world) && !props.waiting && (
            <span className="spinner" role="status">
              {online.peer ? 'Getting the Game Ready' : `Waiting on ${them || 'Your Opponent'}`}
            </span>
          )}
        </Versus>
      );
    }
  }

  if (!world || !start) return lobby;
  const cover = lobby && <div className="quick-lobby-cover">{lobby}</div>;
  if (start.sport === 'football')
    return (
      <Suspense
        fallback={
          props.pick ? (
            <QuickLoading sport={props.pick.sport} teams={startSchools(start)} />
          ) : (
            <div className="spinner" role="status">
              Building the Stadium
            </div>
          )
        }
      >
        <LiveFootball
          // a device that caught up from the other's record opens the game again where it stands
          key={online.syncs}
          world={world}
          match={start.match}
          context={footballContext}
          online={online}
          initialLoading={
            props.pick && <QuickLoading sport={props.pick.sport} teams={startSchools(start)} />
          }
          close={() => void finish()}
        />
        {cover}
      </Suspense>
    );
  return (
    <>
      <HoopsOnline
        key={online.syncs}
        online={online}
        world={world}
        start={start}
        preparedFloor={floor}
        onLoadError={setError}
        onLeave={() => {
          online.leave();
          void finish();
        }}
        onFinal={() => void finish()}
      />
      {cover}
    </>
  );
}

/** A basketball game online: the arena, then the live court on the protocol's game. */
function HoopsOnline({
  online,
  world,
  start,
  preparedFloor,
  onLoadError,
  onLeave,
  onFinal,
}: {
  online: OnlineGame;
  world: E.World;
  start: Extract<Start, { sport: 'hoops' }>;
  preparedFloor: Floor | null;
  onLoadError: (message: string) => void;
  onLeave: () => void;
  onFinal: () => void;
}) {
  const opts = start.opts,
    home = opts.home.school,
    away = opts.away.school;
  const [floor, setFloor] = useState<Floor | null>(preparedFloor);
  useEffect(() => {
    if (preparedFloor) return;
    let alive = true;
    const spec = opts.neutral ? neutralCampus(start.ev || 'Neutral Site') : campusSpec(world, home);
    void brandOf(spec).then((brand) => alive && setFloor({ spec, brand }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [tape] = useState(() => new Tape(online.me));
  const bug = (school: string): TeamBug => {
    const c = schoolColors(school);
    return { school, abbr: schoolAbbr(school), color: c.primary };
  };
  const a = schoolColors(away),
    jersey = luminance(a.primary) <= luminance(a.secondary) ? a.primary : a.secondary;
  const flow = online.versus!.flow as HoopsFlow;
  return (
    <div className="court-stage">
      {!floor ? (
        <div className="court-wait" role="status">
          <span className="spinner" aria-hidden="true" />
          Heading to the Arena
        </div>
      ) : (
        <HoopsLiveGame
          game={flow.game}
          tape={tape}
          side={online.me}
          spec={floor.spec}
          brand={floor.brand}
          teams={[bug(home), bug(away)]}
          jerseys={[HOME_JERSEY, jersey]}
          names={{ [home]: home, [away]: away }}
          introLabel={start.ev}
          online={online}
          onLoadError={onLoadError}
          onLeave={onLeave}
          onFinal={onFinal}
        />
      )}
    </div>
  );
}
