'use client';

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Copy, UserPlus } from 'lucide-react';
import type * as E from '../../lib/dynasty/engine';
import { SPORT_LABEL, type Sport } from '../../lib/dynasty/calendar';
import { liveOptions, type QuickBasketballLineups } from '../../lib/dynasty/hoops/live';
import { newCode, seatToken } from '../../lib/dynasty/live/link';
import {
  applyFootballQuickDepth,
  type FootballDepth,
} from '../../lib/dynasty/live/football-lineup';
import type { FootballFlow } from '../../lib/dynasty/live/football-versus';
import type { HoopsFlow } from '../../lib/dynasty/live/hoops-versus';
import { startSchools, type Start } from '../../lib/dynasty/live/online';
import { schoolColors } from '../../lib/dynasty/school-colors';
import { InviteSheet, inviteFriend } from './friends';
import type { OnlinePlay } from './live/online-match';
import { useLiveFullscreen } from './live/live-viewport';
import { QuickBasketballLineup } from './live/quick-basketball-lineup';
import { QuickFootballLineup } from './live/quick-football-lineup';
import { Notice, Sheet } from './overlay';
import { QuickLoading } from './quick-loading';
import { SchoolLogo } from './school-logo';
import {
  FindGame,
  History,
  Leaderboards,
  reportResult,
  savePrivateGame,
  type Rated,
} from './quick-rated';
import { Tabs } from './tabs';
import { BackButton, SectionHeading } from './ui';
import { Versus, VersusSide, type Teams } from './versus';
import { PageFrame } from './page-frame';
import './live/game-management.css';

const LiveFootball = lazy(() => import('./live/live-football'));
const HoopsMatch = lazy(() => import('./live/hoops-match'));
const OnlineMatch = lazy(() => import('./live/online-match'));

export type QuickInput = Parameters<typeof E.quickGame>[0];
type Built = ReturnType<typeof E.quickGame>;
type HoopsBuilt = ReturnType<typeof E.quickHoopsGame>;
type PreparedMatchup = Built | HoopsBuilt;
type Mode = 'cpu' | 'online';

const CODE = /^[A-HJ-NP-Z2-9]{6}$/;
const randomOf = (teams: Teams) => teams[Math.floor(Math.random() * teams.length)].name;

/** Old links without a sport open football. */
export function quickInvite(query: URLSearchParams) {
  const code = query.get('play')?.toUpperCase() ?? '';
  if (!CODE.test(code)) return null;
  const sport: Sport = query.get('sport') === 'mbb' ? 'mbb' : 'football';
  return { join: code, sport };
}

function finalScore({ start, flow }: Parameters<NonNullable<OnlinePlay['finished']>>[0]) {
  const [homeTeam, awayTeam] = startSchools(start);
  if (start.sport === 'football') {
    const { homeScore, awayScore } = (flow as FootballFlow).g.m;
    return { homeTeam, awayTeam, home: homeScore, away: awayScore };
  }
  const { score } = (flow as HoopsFlow).game;
  return { homeTeam, awayTeam, home: score[homeTeam], away: score[awayTeam] };
}

export default function QuickGame({
  prepare,
  prepareHoops,
  loadTeams,
  loadLineup,
  sport,
  join,
  signedIn,
  onSignIn,
  onBack,
}: {
  prepare: (input: QuickInput) => Promise<Built>;
  prepareHoops: (input: QuickInput) => Promise<HoopsBuilt>;
  loadTeams: () => Promise<Teams>;
  loadLineup: (school: string) => Promise<E.QuickLineup>;
  sport: Sport;
  join?: string;
  signedIn: boolean;
  onSignIn: () => void;
  onBack: () => void;
}) {
  const [teams, setTeams] = useState<Teams | null>(null),
    [mode, setMode] = useState<Mode>(join ? 'online' : 'cpu'),
    [game, setGame] = useState<OnlinePlay | null>(null),
    [schools, setSchools] = useState<[string, string] | null>(null),
    [live, setLive] = useState<PreparedMatchup | null>(null),
    [lineupsOpen, setLineupsOpen] = useState(false),
    [basketballLineups, setBasketballLineups] = useState<QuickBasketballLineups>({}),
    [footballDepth, setFootballDepth] = useState<Record<string, FootballDepth | undefined>>({}),
    [sheet, setSheet] = useState<'friend' | 'history' | 'leaders' | null>(null),
    [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [teamError, setTeamError] = useState(''),
    [waiting, setWaiting] = useState(false);
  const fullscreen = useLiveFullscreen(waiting || !!live);
  const prepareGame = sport === 'mbb' ? prepareHoops : prepare;
  const localMatchup = useRef<{ key: string; promise: Promise<PreparedMatchup> }>(null);
  const rosters = useRef(new Map<string, Promise<E.QuickLineup>>());

  function prepareLineup(school: string) {
    const cached = rosters.current.get(school);
    if (cached) return cached;
    const roster = loadLineup(school).catch((error) => {
      rosters.current.delete(school);
      throw error;
    });
    rosters.current.set(school, roster);
    return roster;
  }

  function prepareLocal([home, away]: [string, string]) {
    const key = JSON.stringify([home, away]);
    if (localMatchup.current?.key === key) return localMatchup.current.promise;
    const promise = prepareGame({ home, away, user: home, seed: 'quick-' + newCode() });
    localMatchup.current = { key, promise };
    void promise.catch(() => {
      if (localMatchup.current?.promise === promise) localMatchup.current = null;
    });
    return promise;
  }

  function onlineGame(t: Teams, code: string, seat: 'home' | 'away', rated?: Rated): OnlinePlay {
    const home = seat === 'home';
    const them = rated ? '@' + rated.opponent.username : 'Your friend';
    let prepared: Promise<Built | HoopsBuilt> | undefined;
    const build = (h: string, a: string) =>
      (prepared ??= prepareGame({ home: h, away: a, user: home ? h : a, seed: 'quick-' + code }));
    const left = rated ? () => void reportResult(sport, code, { left: true }) : undefined;
    return {
      home,
      address: { code, seat, sport, token: rated?.token ?? seatToken(code, seat) },
      pick: { teams: t, them, sport, rated: !!rated },
      build: home
        ? async (h, a) => {
            const built = await build(h!, a!);
            return 'start' in built
              ? built.start
              : { sport: 'hoops', opts: liveOptions(built.world, built.live) };
          }
        : undefined,
      world: (s: Start) => build(...startSchools(s)).then((built) => built.world),
      waiting: !rated && home ? <ShareCode sport={sport} code={code} /> : undefined,
      finished: (result) => {
        const score = finalScore(result);
        if (rated) return reportResult(sport, code, score);
        savePrivateGame({
          sport,
          against: 'friend',
          team: home ? score.homeTeam : score.awayTeam,
          theirTeam: home ? score.awayTeam : score.homeTeam,
          score: home ? score.home : score.away,
          theirScore: home ? score.away : score.home,
        });
      },
      left,
      cancel: left,
      close: () => setGame(null),
    };
  }

  async function computerGame(picks: [string, string]) {
    fullscreen.enter();
    setWaiting(true);
    setError('');
    try {
      const built = await prepareLocal(picks);
      const home = picks[0];
      const lineup = basketballLineups[home];
      if ('start' in built) applyFootballQuickDepth(built.start.match, footballDepth[home]);
      setLive(
        'live' in built && lineup
          ? { ...built, live: { ...built.live, lineups: { [home]: lineup } } }
          : built,
      );
      localMatchup.current = null;
      setFootballDepth({});
      setBasketballLineups({});
    } catch (e) {
      fullscreen.exit();
      setError((e as Error).message);
    } finally {
      setWaiting(false);
    }
  }

  useEffect(() => {
    let alive = true;
    void loadTeams()
      .then((t) => {
        if (!alive) return;
        const sorted = [...t].sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));
        const home = randomOf(sorted);
        setSchools([home, randomOf(sorted.filter((team) => team.name !== home))]);
        setTeams(sorted);
        if (join) setGame(onlineGame(sorted, join, 'away'));
      })
      .catch((e: Error) => {
        if (alive) setTeamError(e.message);
      });
    return () => {
      alive = false;
    };
    // The screen is keyed by the sport and the invitation, and loads one set of schools.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loading = <QuickLoading sport={sport} teams={schools} />;
  if (live && 'live' in live)
    return (
      <Suspense fallback={loading}>
        <HoopsMatch
          initialLoading={loading}
          world={live.world}
          sport={live.live.sport}
          live={live.live}
          close={() => setLive(null)}
          onResult={(score) =>
            savePrivateGame({
              sport,
              against: 'computer',
              team: live.live.home,
              theirTeam: live.live.away,
              score: score[live.live.home],
              theirScore: score[live.live.away],
            })
          }
        />
      </Suspense>
    );
  if (live)
    return (
      <Suspense fallback={loading}>
        <LiveFootball
          initialLoading={loading}
          world={live.world}
          match={live.start.match}
          close={(m) => {
            if (m.phase === 'final')
              savePrivateGame({
                sport,
                against: 'computer',
                team: m.home,
                theirTeam: m.away,
                score: m.homeScore,
                theirScore: m.awayScore,
              });
            setLive(null);
          }}
        />
      </Suspense>
    );
  if (game)
    return (
      <Suspense fallback={<QuickLoading sport={sport} />}>
        <OnlineMatch {...game} />
      </Suspense>
    );
  if (teamError) return <Notice title="Couldn’t Load Schools" message={teamError} close={onBack} />;
  if (waiting || (mode === 'cpu' && (!teams || !schools))) return loading;

  const online = mode === 'online';
  const openRoom = (seat: 'home' | 'away', room: string) => {
    if (!teams) return;
    setSheet(null);
    setGame(onlineGame(teams, room, seat));
  };
  return (
    <Versus
      title="Quick Play"
      sport={sport}
      colors={!online && schools ? schools.map((name) => schoolColors(name).primary) : undefined}
      heading={
        <div className="quick-heading">
          <BackButton onClick={onBack} />
          <PageFrame title="Quick Play" detail={SPORT_LABEL[sport]} className="match-heading" />
          <Tabs
            level={2}
            label="Opponent"
            value={mode}
            onChange={setMode}
            items={[
              ['cpu', 'CPU'],
              ['online', 'Online'],
            ]}
          />
        </div>
      }
      content={
        online ? (
          <div className="quick-online" data-theme="dark">
            <FindGame
              key={String(signedIn)}
              sport={sport}
              disabled={!teams}
              onSignIn={onSignIn}
              onMatch={(rated) => {
                if (teams) setGame(onlineGame(teams, rated.code, rated.seat, rated));
              }}
            />
            <div className="quick-online-links">
              <button onClick={() => setSheet('friend')} disabled={!teams}>
                Play a Friend
              </button>
              <button onClick={() => setSheet('history')}>History</button>
              <button onClick={() => setSheet('leaders')}>Leaderboard</button>
            </div>
          </div>
        ) : undefined
      }
      left={
        teams &&
        schools && (
          <VersusSide
            broadcast={sport}
            label="You"
            school={schools[0]}
            teams={teams}
            not={schools[1]}
            onChange={(s) => setSchools([s, schools[1]])}
          />
        )
      }
      right={
        teams &&
        schools && (
          <VersusSide
            broadcast={sport}
            label="Computer"
            school={schools[1]}
            teams={teams}
            not={schools[0]}
            onChange={(s) => setSchools([schools[0], s])}
          />
        )
      }
    >
      {error && <Notice title="Couldn’t Start Game" message={error} close={() => setError('')} />}
      {!online && schools && (
        <div className="action-row quick-lineup-actions">
          <button onClick={() => setLineupsOpen(true)}>Edit Lineup</button>
          <button className="primary versus-go" onClick={() => void computerGame(schools)}>
            Play Live
          </button>
        </div>
      )}
      {!online && schools && lineupsOpen && (
        <QuickLineup
          school={schools[0]}
          prepare={() => prepareLineup(schools[0])}
          lineup={basketballLineups[schools[0]]}
          depth={footballDepth[schools[0]]}
          changeFootball={(depth) =>
            setFootballDepth((saved) => ({ ...saved, [schools[0]]: depth }))
          }
          change={(value) =>
            setBasketballLineups((saved) => {
              const next = { ...saved };
              if (value) next[schools[0]] = value;
              else delete next[schools[0]];
              return next;
            })
          }
          close={() => setLineupsOpen(false)}
        />
      )}
      {online && sheet && (
        <Sheet
          title={
            sheet === 'friend' ? 'Play a Friend' : sheet === 'history' ? 'History' : 'Leaderboard'
          }
          mark={<span className="quick-sport-label">{SPORT_LABEL[sport]}</span>}
          close={() => setSheet(null)}
        >
          {sheet === 'history' ? (
            <History
              key={String(signedIn)}
              sport={sport}
              onSignIn={() => {
                setSheet(null);
                onSignIn();
              }}
            />
          ) : sheet === 'leaders' ? (
            <Leaderboards sport={sport} />
          ) : (
            <>
              <div className="quick-friend">
                <SectionHeading level={3} title="Host" />
                <button className="primary" onClick={() => openRoom('home', newCode())}>
                  Create Room
                </button>
              </div>
              <form
                className="quick-friend quick-join"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (CODE.test(code)) openRoom('away', code);
                }}
              >
                <SectionHeading level={3} title="Join" />
                <label htmlFor="quick-code">Game code</label>
                <div className="quick-join-row">
                  <input
                    id="quick-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
                    maxLength={6}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="submit" disabled={!CODE.test(code)}>
                    Join Room
                  </button>
                </div>
              </form>
            </>
          )}
        </Sheet>
      )}
    </Versus>
  );
}

function QuickLineup({
  school,
  prepare,
  lineup,
  depth,
  change,
  changeFootball,
  close,
}: {
  school: string;
  prepare: () => Promise<E.QuickLineup>;
  lineup: QuickBasketballLineups[string] | undefined;
  depth: FootballDepth | undefined;
  change: (value: QuickBasketballLineups[string] | undefined) => void;
  changeFootball: (value: FootballDepth | undefined) => void;
  close: () => void;
}) {
  const [read] = useState(() => prepare);
  const [built, setBuilt] = useState<E.QuickLineup>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void read().then(
      (value) => {
        if (active) setBuilt(value);
      },
      (e: Error) => {
        if (active) setError(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, [read]);
  if (error) return <Notice title="Couldn’t Load Lineup" message={error} close={close} />;
  const loading = (
    <p className="quick-lineup-loading" role="status">
      <span className="spinner" /> Loading Lineup
    </p>
  );
  return (
    <Sheet
      title="Edit Lineup"
      mark={<SchoolLogo name={school} size={42} />}
      headerEnd={<span className="quick-lineup-school">{school}</span>}
      className="quick-lineup-sheet"
      close={close}
      actions={
        <button className="primary" onClick={close}>
          Done
        </button>
      }
    >
      {!built ? (
        loading
      ) : built.sport === 'mbb' ? (
        <QuickBasketballLineup team={built.team} school={school} value={lineup} change={change} />
      ) : (
        <QuickFootballLineup
          players={built.players}
          school={school}
          depth={depth}
          change={changeFootball}
        />
      )}
    </Sheet>
  );
}

function ShareCode({ code, sport }: { code: string; sport: Sport }) {
  const [copied, setCopied] = useState(false),
    [inviting, setInviting] = useState(false);
  const copy = () => {
    const url = new URL('/', location.origin);
    url.searchParams.set('play', code);
    url.searchParams.set('sport', sport);
    void navigator.clipboard?.writeText(url.href).then(() => setCopied(true));
  };
  return (
    <div className="quick-code">
      <b className="quick-code-value" aria-label={'Game code ' + code}>
        {code}
      </b>
      <div className="action-row">
        <button onClick={copy}>
          <Copy size={15} />
          <span>{copied ? 'Link Copied' : 'Copy Link'}</span>
        </button>
        <button onClick={() => setInviting(true)}>
          <UserPlus size={15} /> Invite a Friend
        </button>
      </div>
      {inviting && (
        <InviteSheet
          title="Invite a Friend"
          invite={(username) =>
            inviteFriend(username, { code, sport }).then(() => setInviting(false))
          }
          close={() => setInviting(false)}
        />
      )}
    </div>
  );
}
