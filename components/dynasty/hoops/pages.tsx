'use client';
// The basketball screens: Home, Team, Recruiting and Season (standings, polls, NET and
// bracketology, conference tournaments, the NCAA bracket, awards and history).
import { ContractCell, SchoolCell, StarsCell, useSort } from '../dense-table';
import { PageFrame } from '../page-frame';
import { RosterPlanNav, rosterPlanView } from '../roster-plan-nav';
import { useLiveFullscreen } from '../live/live-viewport';
import { SchoolList, SchoolLogo, SchoolName } from '../school-logo';
import { Suspense, lazy, useContext, useMemo, useState, type CSSProperties } from 'react';
import { useRemembered } from '../use-remembered';
import { ArrowRight, Search, Settings2, SlidersHorizontal, Trophy } from 'lucide-react';
import * as E from '../../../lib/dynasty/engine';
import * as CAL from '../../../lib/dynasty/calendar';
import type {
  HGame,
  HPlayer,
  HPoll,
  HRecruit,
  HSportState,
  Pos,
} from '../../../lib/dynasty/hoops/types';
import * as T from '../../../lib/dynasty/hoops/types';
import * as V from '../../../lib/dynasty/hoops/view';
import { schoolColors } from '../../../lib/dynasty/school-colors';
import * as SE from '../../../lib/dynasty/hoops/season';
import * as HL from '../../../lib/dynasty/hoops/live';
import * as RC from '../../../lib/dynasty/hoops/recruiting';
import * as PO from '../../../lib/dynasty/hoops/postseason';
import * as HOA from '../../../lib/dynasty/hoops/actions';
import { heightLabel, keyRatings } from '../../../lib/dynasty/hoops/players';
import { Tabs } from '../tabs';
import { CalendarAdvance } from '../calendar';
import { openBracketStage } from '../bracket-stage';
import { SimToRound } from '../bracket-board';
import {
  AbilityGrade,
  BoxScore,
  SchoolLink,
  BracketView,
  HoopsPortrait,
  NcaaBracket,
  ncaaParts,
  ncaaStart,
  ScheduleList,
  StatsTable,
  TeamName,
  OpenSchool,
  type HoopsProps,
} from './common';
import { RecruitDetail } from './recruit';
import { ProgramHistory, RecordBook, SeasonAwardsArchive, SeasonChampionsArchive } from './history';
import { NationalRivalries } from '../heritage';
import { HoopsOffice } from './office';
import { HoopsBallot } from './ballot';
import { HoopsNationalStats } from './national-stats';
import { PlayerDetail } from './player';
import { HoopsRotation } from './rotation';
import { HoopsEditor } from './editor';
import {
  Chip,
  Facts,
  Field,
  Readout,
  ReadoutRow,
  RecruitFilters,
  Section,
  Segmented,
  Select,
  StatusFlag,
  Stepper,
} from '../ui';
import { ListDetail } from '../list-detail';
import AlignmentBoard from '../alignment-board';
import ConferenceMembership from '../conference-membership';
import MediaCenter from '../media';
import { PedigreeBoard } from '../pedigree';
import DataCenter, { FootprintMap } from '../data-center';
import * as HD from '../../../lib/dynasty/hoops/data';
import { SchoolField } from '../school-picker';
import { hoopsStates } from './recruit';
import { ChampionBanner, MomentBanner } from '../champion-banner';
import { hoopsChampion, hoopsHomeMoment } from '../../../lib/dynasty/hoops/moments';
import { isHoopsHuman, isPostseasonStop, TEAM_TAB } from '../../../lib/dynasty/hoops';
import * as HH from '../../../lib/dynasty/hoops/hub';
import { BallotButton } from '../ballot';
import { ConferenceVotes } from '../conference-votes';
import * as CV from '../../../lib/dynasty/conference-votes';
import * as CM from '../../../lib/dynasty/committee';
import {
  HubCard,
  HubNews,
  HubPoll,
  HubScoreboard,
  HubStandings,
  WeekPanel,
  MatchupHero,
  PollBadge,
  weekTasks,
} from '../home-hub';
import { RetentionPanel, SummerPlanner, scoutedRating } from './program';
import * as PRO from '../../../lib/dynasty/hoops/program';
import * as STF from '../../../lib/dynasty/hoops/staff';
import { HoopsAssistantMarket, HoopsStaff } from './staff';
import { ProDraftBoard } from '../roster-life';

// a real game brings the arena and its engine: loaded only when one starts
const HoopsMatch = lazy(() => import('../live/hoops-match'));

/**
 * The person's next game played live: Play Live brings the calendar to its day when it can
 * (everything before it plays), then opens it over the whole screen. In a league the day comes
 * with the league's turn.
 */
function useLiveGame(p: HoopsProps) {
  const { world: w, sport } = p,
    s = w.hoops![p.sport]!,
    live = p.readOnly ? null : HL.nextLive(w, sport),
    // the game waiting on the calendar, and the world it was asked from
    // (`sent`: the step is done, so a world that hasn't moved means it didn't go)
    [want, setWant] = useState<{ key: string; from: E.World; sent?: boolean } | null>(null),
    [match, setMatch] = useState<HL.LiveGame | null>(null);
  const fullscreen = useLiveFullscreen(!!want || !!match);
  // once the calendar reaches the game's day (a new world), it opens
  if (want && w !== want.from) {
    const now = HL.nextLive(w, sport);
    setWant(null);
    if (now?.key === want.key && now.ready) setMatch(now);
  } else if (want?.sent) setWant(null);
  const start = async () => {
    if (!live) return;
    const day =
      w.calendar && CAL.today(w) === CAL.abs(s.year, live.wk) && (w.calendar.day ?? 0) >= live.d;
    if (!w.league && w.calendar && (!live.ready || !day)) {
      fullscreen.enter();
      setWant({ key: live.key, from: w });
      await p.run(HL.toGameDay(s, live)).catch(() => {});
      setWant((x) => x && { ...x, sent: true });
      return;
    }
    if (!live.ready) return;
    // a game against another member is played online against them
    if (live.versus) p.playOnline?.(live);
    else {
      fullscreen.enter();
      setMatch(live);
    }
  };
  const button =
    live && (live.ready || (!w.league && !!w.calendar)) && (!live.versus || p.playOnline) ? (
      <button className="primary" disabled={p.busy} onClick={() => void start()}>
        Play Live
      </button>
    ) : null;
  const screen = match ? (
    <Suspense
      fallback={
        <div className="court-stage">
          <div className="court-wait" role="status">
            <span className="spinner" aria-hidden="true" />
            Heading to the Arena
          </div>
        </div>
      }
    >
      <HoopsMatch world={w} sport={sport} live={match} run={p.run} close={() => setMatch(null)} />
    </Suspense>
  ) : null;
  return { live, button, screen };
}

function useHoops(p: HoopsProps) {
  const s = p.world.hoops![p.sport]!,
    user = HOA.actor(p.world);
  const openGame = (g: HGame) =>
    p.setModal({
      title: `${g.a} ${g.as ?? ''} at ${g.h} ${g.hs ?? ''}`.replace(/\s+/g, ' '),
      body: <BoxScore s={s} g={g} />,
    });
  return { s, user, openGame };
}

/** The Season tab that holds this stage's bracket: the conference tournaments, then the NCAA
 * bracket, the field on Selection Day. */
function bracketTab(s: HSportState, teams: string[], ev: SE.HEvent): SeasonTab {
  if (ev.key === 'conftourney') return 'conference';
  return s.post.ncaa ? 'ncaa' : s.post.field ? 'net' : 'standings';
}
const stakesOf = (x?: V.TourneyStakes) => (x ? { stakes: V.STAKES_LABEL[x] } : {});
const STAKES_TONE: Record<V.TourneyStakes, 'positive' | 'warning' | 'negative'> = {
  safe: 'positive',
  bubble: 'warning',
  'must-win': 'negative',
  out: 'negative',
};
const DUE_LABEL: Record<string, string> = {
  evaluation: 'choose your summer regions',
  showcase: 'invite prospects to visit',
  winter: 'invite prospects for winter visits',
  retention: 'pitch players to stay',
  hire: 'hire your head coach',
};

// ---- Home ---------------------------------------------------------------------------------------
export function HoopsHome(
  p: HoopsProps & { go: (view: string, section?: string, sport?: CAL.Sport) => void },
) {
  const { world: w, sport } = p,
    { s, user, openGame } = useHoops(p),
    playing = useLiveGame(p),
    openSchool = useContext(OpenSchool),
    conf = V.conferenceOf(s, user),
    ev = SE.currentEvent(s),
    today = w.calendar ? w.calendar.week : 0,
    games = V.teamGames(s, user),
    // a commissioner runs the conference, so no one school's games lead the page
    week = w.commissioner
      ? []
      : games.filter(({ g }) => g.wk === today && s.year === w.calendar?.year),
    upcoming = games.find(({ g }) => !V.result(g, user)),
    // the stage's game, as on football's Home: the next one to play this week, or once the
    // week's are played the last of them with its final, until the week moves on; between game
    // weeks, the next one ahead
    hero =
      week.find(({ g }) => !V.result(g, user)) ??
      week.filter(({ g }) => V.result(g, user)).at(-1) ??
      (week.length ? undefined : upcoming),
    heroResult = hero && V.result(hero.g, user),
    // the stage's game is the one a person can play live next
    heroLive = !!hero && playing.live?.key === 'g' + hero.i,
    heroRank = (t: string) => {
      const at = (s.polls.at(-1)?.teams ?? []).slice(0, 25).findIndex((e) => e.t === t);
      return <PollBadge rank={at >= 0 ? at + 1 : undefined} poll="Media poll" />;
    },
    // Sim Game plays the calendar through the day of the next game, wherever the calendar
    // stands, the way football's does: the game's recap follows
    simGame =
      hero && !heroResult && !w.commissioner && !w.league && !p.readOnly && w.calendar
        ? () => p.run(CAL.throughGame(CAL.abs(s.year, hero.g.wk), hero.g.d))
        : undefined,
    status = V.postseasonStatus(s, user),
    // the stop before the National Tournament is the bracket's moment, not a recruiting deadline
    // a postseason stop waits for tip-off; it is not a decision to make
    due = CAL.deadlinesToday(w).includes(sport) && !isPostseasonStop(SE.currentEvent(s).key),
    commissioner = !!w.commissioner,
    office = commissioner ? HOA.linkedConference(w, s) : undefined,
    focus = office ?? conf,
    teams = office?.teams,
    me = commissioner ? '' : user,
    wk = w.calendar?.year === s.year ? today : 99,
    standings = focus ? V.standings(s, focus.id) : [],
    // conference standings wait for the first conference game
    // (a commissioner sees their members from the start)
    table = commissioner || standings.some((r) => r.cw + r.cl > 0) ? standings : null,
    // a commissioner's stage lists the members' games this week, so the top games card would
    // only repeat them
    memberWeek = teams && wk !== 99 ? HH.hoopsMemberWeek(s, wk, teams) : null,
    top = wk === 99 || commissioner ? null : HH.hoopsTopGames(s, wk, me, teams),
    poll = HH.hoopsPollBoard(s, teams ?? [user]),
    news = commissioner ? (office?.news ?? []) : (s.news?.[user] ?? []),
    tasks = weekTasks(w, p.go),
    mark = (n: string) => <SchoolLogo name={n} size={22} />,
    // the NCAA champion leads Home until the offseason starts
    champ = s.offseason ? null : hoopsChampion(s),
    // the stage's big moment: the tournament run, the conference tournament, the offseason
    moment = hoopsHomeMoment(s, teams ?? [user], ev, {
      ...(focus ? { conference: focus } : {}),
      commissioner,
      rules: w.settings,
      ...(ev.key === 'conftourney' || ev.key === 'selection'
        ? {
            projected: V.projection(s, w.hoops, (t) => isHoopsHuman(w, t), w.settings),
          }
        : {}),
      ...(ev.key === 'conftourney' && !commissioner
        ? stakesOf(V.tournamentStakes(s, user, w.hoops, (t) => isHoopsHuman(w, t), w.settings))
        : {}),
    }),
    // the conference bracket is drawn when its week plays, so until then the link is the seeding
    bracket = !!s.post.field || (ev.key === 'conftourney' && !!focus && !!s.post.conf[focus.id]),
    showMoment = !!moment && (!week.length || !!s.post.field || ev.key === 'conftourney'),
    // the stage wears the opponent's colors while it shows a game, as football's does
    stageGame = hero && !commissioner && !showMoment ? hero : undefined;
  return (
    <>
      <PageFrame
        title={commissioner ? 'Office' : 'Home'}
        detail={SE.currentEvent(s).title + ' · ' + V.seasonLabel(s.year)}
      />
      <WeekPanel tasks={tasks}>
        <CalendarAdvance world={w} busy={p.busy} readOnly={p.readOnly} run={p.run} />
      </WeekPanel>
      {playing.screen}
      <div className="home-grid">
        <div className="home-now">
          {champ && (
            <ChampionBanner
              card={champ}
              mine={(teams ?? [user]).includes(champ.school)}
              ribbon={office ? 'A national title for the ' + office.name : undefined}
            >
              <button onClick={() => openBracketStage('mbb')}>Full-Screen Bracket</button>
              <button onClick={() => p.go('world', 'ncaa')}>
                Open the bracket <ArrowRight size={16} />
              </button>
            </ChampionBanner>
          )}
          {/* a commissioner's games are the conference's, shown below; the panel names the stage */}
          <section
            className={'feature-panel hoops-feature ' + sport + (stageGame ? '' : ' no-opponent')}
            style={
              stageGame
                ? ({
                    '--team-primary': schoolColors(V.opponent(stageGame.g, user)).primary,
                    '--team-ink': schoolColors(V.opponent(stageGame.g, user)).ink,
                  } as CSSProperties)
                : undefined
            }
          >
            <div className="section-label">
              {ev.title.toUpperCase()}
              <span>
                {/* a game on the stage names its own day, which may be weeks ahead; anything
                    else names this week */}
                {(stageGame
                  ? `${V.DAYS[stageGame.g.d]} ${CAL.shortDate(
                      CAL.entryDate({ at: CAL.abs(s.year, stageGame.g.wk), day: stageGame.g.d }),
                    )}`
                  : w.calendar
                    ? CAL.weekLabel(w.calendar.year, w.calendar.week)
                    : ''
                ).toUpperCase()}
              </span>
            </div>
            {showMoment ? (
              <MomentBanner card={moment!}>
                {playing.live?.key.startsWith('b') && playing.button}
                {week
                  .filter(({ g }) => V.result(g, user))
                  .slice(-1)
                  .map(({ g, i }) => (
                    <button key={i} onClick={() => openGame(g)}>
                      {`${V.result(g, user)!.text} · box score`}
                    </button>
                  ))}
                {due && !commissioner && (
                  <button
                    className="primary"
                    onClick={() =>
                      p.go(ev.key in TEAM_TAB ? 'team' : 'recruiting', TEAM_TAB[ev.key])
                    }
                  >
                    {`${(DUE_LABEL[ev.key] ?? 'review your offers').replace(/^./, (c) =>
                      c.toUpperCase(),
                    )} `}
                    <ArrowRight size={16} />
                  </button>
                )}
                {s.post.ncaa && !champ && (
                  <button onClick={() => openBracketStage('mbb')}>Full-Screen Bracket</button>
                )}
                <button
                  onClick={() =>
                    p.go('world', bracket ? bracketTab(s, teams ?? [user], ev) : 'standings')
                  }
                >
                  {`${
                    bracket
                      ? 'Open the bracket'
                      : ev.key === 'conftourney'
                        ? 'Conference standings'
                        : 'Season'
                  } `}
                  <ArrowRight size={16} />
                </button>
              </MomentBanner>
            ) : (
              <>
                {status && <p className="hoops-status">{status}</p>}
                {hero && !commissioner ? (
                  <>
                    <MatchupHero
                      school={user}
                      opponent={V.opponent(hero.g, user)}
                      home={V.where(hero.g, user) === 'vs'}
                      score={heroResult ? [heroResult.us, heroResult.them] : undefined}
                      rank={heroRank}
                      open={(t) => openSchool?.(t)}
                    />
                    <div className="home-hero-actions">
                      {heroResult ? (
                        <button onClick={() => openGame(hero.g)}>Box Score</button>
                      ) : (
                        <>
                          {simGame && (
                            <button
                              className={heroLive ? '' : 'primary'}
                              disabled={p.busy}
                              onClick={simGame}
                            >
                              Sim Game
                            </button>
                          )}
                          {heroLive && playing.button}
                        </>
                      )}
                    </div>
                    {/* the week's other games, with their results */}
                    {week.length > 1 && (
                      <ul className="hoops-week">
                        {week
                          .filter((x) => x !== hero)
                          .map(({ g, i }) => {
                            const r = V.result(g, user);
                            return (
                              <li key={i}>
                                <span>{V.DAYS[g.d]}</span>
                                <span>
                                  {`${V.where(g, user)} `}
                                  <TeamName s={s} name={V.opponent(g, user)} size={30} />
                                </span>
                                {/* the opponent leads; the right edge holds the result, or an event's name */}
                                <b>{r ? r.text : g.ev || ''}</b>
                                {r && (
                                  <button className="text-link light" onClick={() => openGame(g)}>
                                    Box score
                                  </button>
                                )}
                              </li>
                            );
                          })}
                      </ul>
                    )}
                  </>
                ) : memberWeek ? (
                  <HubScoreboard games={memberWeek.games} mark={mark} />
                ) : (
                  <div className="phase-feature">
                    <Trophy size={44} strokeWidth={1.2} />
                    <h2>{ev.title}</h2>
                  </div>
                )}
                {due && !commissioner && (
                  <div className="home-hero-actions single">
                    <button
                      className="primary"
                      onClick={() =>
                        p.go(ev.key in TEAM_TAB ? 'team' : 'recruiting', TEAM_TAB[ev.key])
                      }
                    >
                      {`${ev.title}: ${DUE_LABEL[ev.key] ?? 'review your offers'} `}
                      <ArrowRight size={16} />
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>
      <div className="hub-grid">
        {top && (
          <HubCard
            title="Top games"
            eyebrow={top.label}
            link={{ label: 'Schedule', onClick: () => p.go('world', 'schedule') }}
          >
            <HubScoreboard games={top.games} mark={mark} />
          </HubCard>
        )}
        {poll && (
          <HubCard
            title="Rankings"
            eyebrow={poll.label + ' poll'}
            link={{ label: 'All rankings', onClick: () => p.go('world', 'polls') }}
          >
            <HubPoll rows={poll.rows} extra={poll.extra} mark={mark} mine={teams ?? [user]} />
          </HubCard>
        )}
        {table && focus && (
          <HubCard
            title={focus.name}
            eyebrow="Conference standings"
            link={{ label: 'Standings', onClick: () => p.go('world', 'standings') }}
          >
            <HubStandings
              rows={table.map((r) => ({
                name: r.t,
                conf: r.cw + '–' + r.cl,
                overall: r.w + '–' + r.l,
                mine: r.t === me,
              }))}
              mark={mark}
              limit={commissioner ? table.length : 8}
            />
          </HubCard>
        )}
        {news.length > 0 && (
          <HubCard title={commissioner ? 'League news' : 'Program news'} eyebrow="Headlines">
            <HubNews
              items={news.slice(0, 4).map((n, i) => ({ key: n.wk + '-' + i, title: n.text }))}
              schools={w.schools.map((x) => x.name)}
              home={commissioner ? undefined : user}
            />
          </HubCard>
        )}
        {!commissioner && s.departures?.[user]?.length ? (
          <HubCard title="Leaving the program" eyebrow={user}>
            <HubNews
              items={s.departures[user].map((d) => ({
                key: d.name,
                title: d.name,
                detail: d.pos + ' · ' + d.reason,
                school: user,
              }))}
              lead={false}
            />
          </HubCard>
        ) : null}
      </div>
    </>
  );
}

/**
 * A screen's tab that stays where the player left it, across visits; a link that asks for a tab
 * opens that one.
 */
function useLinkedTab<T extends string>(key: string, initial: T, linked?: T) {
  const [tab, setTab] = useRemembered<T>(key, linked ?? initial),
    [applied, setApplied] = useState<T>();
  if (linked && linked !== applied) {
    setApplied(linked);
    setTab(linked);
  }
  return [tab, setTab] as const;
}

// ---- Team ---------------------------------------------------------------------------------------
type TeamTab =
  | 'roster'
  | 'rotation'
  | 'minutes'
  | 'stats'
  | 'development'
  | 'planning'
  | 'staff'
  | 'retention'
  | 'draft';
export function HoopsTeam(
  p: HoopsProps & { initialTab?: string; findPlayers?: (pos: Pos) => void },
) {
  const { s, user } = useHoops(p),
    key = SE.currentEvent(s).key,
    // the tab stays where it was left; a link that asks for one opens it
    [tab, setTab] = useLinkedTab<TeamTab>(
      p.world.id + ':' + p.sport + ':team-tab',
      s.risk
        ? 'retention'
        : s.candidates?.[user] || s.poach?.[user] || key === 'hire'
          ? 'staff'
          : 'roster',
      p.initialTab as TeamTab | undefined,
    ),
    [hiring, setHiring] = useState<STF.Role | null>(null),
    roster = V.rosterOf(s, user),
    prog = s.programs[user],
    member = !p.world.commissioner,
    planView = member ? rosterPlanView(tab) : null;
  if (!prog) return null;
  if (hiring && member)
    return (
      <HoopsAssistantMarket {...p} s={s} user={user} role={hiring} close={() => setHiring(null)} />
    );
  return (
    <>
      <PageFrame
        title={'Team'}
        tabs={
          <Tabs
            label="Team sections"
            value={planView ? 'planning' : tab}
            onChange={setTab}
            items={[
              ['roster', 'Roster'],
              ['stats', 'Stats'],
              ['rotation', 'Game plan'],
              ...(member ? ([['minutes', 'Rotation']] as const) : []),
              ['development', 'Development'],
              ...(member
                ? ([
                    ['planning', 'Roster plan'],
                    ['staff', 'Staff'],
                  ] as const)
                : ([['draft', 'NBA draft']] as const)),
            ]}
          />
        }
      />
      {tab === 'roster' && <RosterTable {...p} s={s} roster={roster} />}
      {tab === 'development' && <DevReport p={p} s={s} user={user} roster={roster} />}
      {planView && <RosterPlanNav view={planView} onChange={setTab} draftLabel="NBA draft" />}
      {tab === 'planning' && member && <RosterPlan {...p} s={s} user={user} roster={roster} />}
      {tab === 'rotation' && <StyleEditor {...p} prog={prog} />}
      {tab === 'minutes' && member && <HoopsRotation {...p} prog={prog} roster={roster} />}
      {tab === 'stats' && <StatsTable players={roster} own={user} />}
      {tab === 'staff' && member && <HoopsStaff {...p} s={s} user={user} hire={setHiring} />}
      {tab === 'retention' && member && <RetentionPanel {...p} s={s} user={user} roster={roster} />}
      {tab === 'draft' && (
        <ProDraftBoard
          league="NBA"
          drafts={(s.drafts || []).map((d) => ({
            year: d.year,
            picks: d.picks.map((x) => ({ ...x, rating: x.ovr })),
          }))}
          school={user}
          perRound={PRO.DRAFT_PER_ROUND}
          grade={(n) => <AbilityGrade n={n} />}
        />
      )}
    </>
  );
}
/** Development: each player's training focus, and after the offseason who grew, by how much. */
function DevReport({
  p,
  s,
  user,
  roster,
}: {
  p: HoopsProps;
  s: HSportState;
  user: string;
  roster: HPlayer[];
}) {
  const list = s.devReport?.[user],
    [mode, setMode] = useState<'focus' | 'report'>('focus'),
    report = useSort(list || [], {
      name: (x) => x.name,
      pos: (x) => x.pos,
      before: (x) => x.before,
      after: (x) => x.after,
      change: (x) => x.after - x.before,
    }),
    focus = useSort(roster, {
      name: (x) => x.name,
      pos: (x) => x.pos,
      year: (x) => x.year,
      ability: (x) => x.ovr,
      potential: (x) => x.pot,
      focus: (x) => (x.focus === undefined ? '' : T.RATING_LABELS[x.focus]),
    }),
    disabled = !canEdit(p) || p.busy || !!p.world.commissioner;
  return (
    <>
      <div className="section-heading">
        <h2>
          {mode === 'report' && list?.length ? s.year + ' offseason report' : 'Training Focus'}
        </h2>
        {!!list?.length && (
          <Segmented
            label="Development view"
            value={mode}
            onChange={setMode}
            options={[
              ['focus', 'Outlook'],
              ['report', 'Last cycle'],
            ]}
          />
        )}
      </div>
      {mode === 'report' && list?.length ? (
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {report.head('Player', 'name')}
                {report.head('Pos', 'pos')}
                {report.head('Before', 'before', 'num')}
                {report.head('After', 'after', 'num')}
                {report.head('Change', 'change', 'num')}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((x) => (
                <tr key={x.id}>
                  <td>{x.name}</td>
                  <td>{x.pos}</td>
                  <td className="num">
                    <AbilityGrade n={x.before} />
                  </td>
                  <td className="num">
                    <AbilityGrade n={x.after} />
                  </td>
                  <td
                    className={
                      'num' + (x.after > x.before ? ' up' : x.after < x.before ? ' down' : '')
                    }
                  >
                    {`${x.after - x.before >= 0 ? '+' : ''}${x.after - x.before}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {focus.head('Player', 'name')}
                {focus.head('Pos', 'pos')}
                {focus.head('Class', 'year', 'col-wide')}
                {focus.head('Ability', 'ability', 'num')}
                {focus.head('Potential', 'potential', 'num col-wide')}
                {focus.head('Focus', 'focus')}
              </tr>
            </thead>
            <tbody>
              {focus.rows.map((pl) => (
                <tr key={pl.id}>
                  <td>{pl.name}</td>
                  <td>{pl.pos}</td>
                  <td className="col-wide">{V.classLabel(pl)}</td>
                  <td className="num">
                    <AbilityGrade n={pl.ovr} />
                  </td>
                  <td className="num col-wide">
                    <AbilityGrade n={pl.pot} />
                  </td>
                  <td>
                    <Select
                      aria-label={'Training focus for ' + pl.name}
                      value={pl.focus ?? ''}
                      disabled={disabled}
                      onChange={(e) =>
                        p.run({
                          type: 'hoopsFocus',
                          sport: p.sport,
                          id: pl.id,
                          focus: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                    >
                      <option value="">Position</option>
                      {keyRatings(pl.pos).map((i) => (
                        <option key={i} value={i}>
                          {T.RATING_LABELS[i]}
                        </option>
                      ))}
                    </Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
const canEdit = (p: HoopsProps) => !p.readOnly && !p.world.league;
/** A player of yours who hasn't played this season can sit it out as a redshirt. */
const canRedshirt = (p: HoopsProps, s: HSportState, pl: HPlayer) =>
  !p.readOnly &&
  !s.offseason &&
  !p.world.commissioner &&
  pl.school === HOA.actor(p.world) &&
  !pl.rs &&
  pl.st[T.GP] === 0;
/** A player's card, with the editor a click away. */
function openPlayer(p: HoopsProps, s: HSportState, pl: HPlayer) {
  p.setModal({
    title: pl.school,
    body: (
      <>
        <PlayerDetail s={s} p={pl} />
        {(canEdit(p) || canRedshirt(p, s, pl)) && (
          <div className="action-row">
            {canRedshirt(p, s, pl) && (
              <button
                disabled={p.busy || p.readOnly}
                onClick={async () => {
                  await p.run({ type: 'hoopsRedshirt', sport: p.sport, id: pl.id, on: !pl.red });
                  p.setModal(null);
                }}
              >
                {pl.red ? 'Remove Redshirt' : 'Redshirt'}
              </button>
            )}
            {canEdit(p) && (
              <button
                onClick={() =>
                  p.setModal({
                    title: 'Edit ' + pl.name,
                    body: (
                      <HoopsEditor
                        subject={pl}
                        roster={V.rosterOf(s, pl.school)}
                        onCancel={() => openPlayer(p, s, pl)}
                        onSave={async (patch) => {
                          await p.run({
                            type: 'hoopsEditPlayer',
                            sport: p.sport,
                            id: pl.id,
                            patch,
                          });
                          p.setModal(null);
                        }}
                      />
                    ),
                  })
                }
              >
                Edit Player
              </button>
            )}
          </div>
        )}
      </>
    ),
  });
}
/** A basketball roster as a table, the same columns as football's. Team and every school's card
 * use it. */
export function RosterTable(p: HoopsProps & { s: HSportState; roster: HPlayer[] }) {
  const { s, roster } = p,
    numbers = V.hoopsNumbers(roster),
    { rows, head } = useSort(roster, {
      name: (pl) => pl.name,
      pos: (pl) => pl.pos,
      year: (pl) => pl.year,
      height: (pl) => pl.ht,
      weight: (pl) => pl.wt,
      ability: (pl) => pl.ovr,
      potential: (pl) => pl.pot,
      home: (pl) => pl.intl || pl.state || '',
      salary: (pl) => (pl.end > s.year ? pl.sal || 0 : 0),
      status: (pl) => (pl.red ? 1 : 0),
    });
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {head('Player', 'name')}
            {head('Pos', 'pos')}
            {head('Class', 'year')}
            {head('Ht', 'height', 'num col-wide')}
            {head('Wt', 'weight', 'num col-wide')}
            {head('Ability', 'ability', 'num')}
            {head('Potential', 'potential', 'num')}
            {head('Home', 'home', 'col-wide')}
            {head('Contract', 'salary', 'num col-wide')}
            {head('Status', 'status')}
          </tr>
        </thead>
        <tbody>
          {rows.map((pl) => (
            <tr key={pl.id}>
              <td>
                <span className="hoops-player">
                  <HoopsPortrait p={pl} school={pl.school} number={numbers.get(pl.id)} />
                  <span>
                    <button className="name-link" onClick={() => openPlayer(p, s, pl)}>
                      {pl.name}
                    </button>
                  </span>
                </span>
              </td>
              <td>{pl.pos}</td>
              <td>{V.classLabel(pl)}</td>
              <td className="num col-wide">{heightLabel(pl.ht)}</td>
              <td className="num col-wide">{pl.wt}</td>
              <td className="num">
                <AbilityGrade n={pl.ovr} />
              </td>
              <td className="num">
                <AbilityGrade n={pl.pot} label="Potential" />
              </td>
              <td className="col-wide">{pl.intl || pl.state}</td>
              <ContractCell amount={pl.end > s.year ? pl.sal || 0 : 0} years={pl.end - s.year} />
              <td>{pl.red ? 'Redshirt' : 'Active'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
/** Players a position should carry: the roster limit spread across the five spots. */
const POSITION_TARGET = RC.ROSTER_LIMIT / T.POSITIONS.length;
/** Next season's roster by position, like football's: who returns, who leaves and who's signed. */
function RosterPlan(
  p: HoopsProps & {
    s: HSportState;
    user: string;
    roster: HPlayer[];
    findPlayers?: (pos: Pos) => void;
  },
) {
  const { s, user, roster } = p,
    numbers = V.hoopsNumbers(roster),
    returning = RC.returningIn(s),
    portal = new Set(
      s.transfers
        .filter((x) => x.from === user && x.status === 'open' && x.player)
        .map((x) => x.player!.id),
    ),
    signed = RC.incoming(s, user),
    status = (pl: HPlayer) =>
      pl.draft === 'declared'
        ? 'Declared for the draft'
        : pl.draft === 'testing'
          ? 'Testing the draft'
          : !returning(pl)
            ? 'Eligibility ends'
            : portal.has(pl.id)
              ? 'In transfer portal'
              : pl.end <= s.year
                ? 'Contract expires'
                : '',
    leaving = (pl: HPlayer) => !returning(pl) || portal.has(pl.id),
    plan = T.POSITIONS.map((pos) => {
      const players = roster.filter((x) => x.pos === pos).sort((a, b) => b.ovr - a.ovr),
        gone = players.filter(leaving),
        incoming = signed.filter((x) => x.pos === pos),
        projected = players.length - gone.length + incoming.length;
      return {
        pos,
        players,
        gone,
        incoming,
        projected,
        shortage: Math.max(0, POSITION_TARGET - projected),
      };
    }),
    sum = (f: (d: (typeof plan)[number]) => number) => plan.reduce((n, d) => n + f(d), 0);
  return (
    <>
      <Section title="Next season">
        <Readout>
          <ReadoutRow label="Current roster" value={roster.length + ' of ' + RC.ROSTER_LIMIT} />
          <ReadoutRow label="Eligibility departures" value={sum((d) => d.gone.length)} />
          <ReadoutRow label="Signed arrivals" value={signed.length} />
          <ReadoutRow label="Projected next roster" value={sum((d) => d.projected)} />
        </Readout>
      </Section>
      <div className="position-board">
        {plan.map((d) => (
          <section
            className={'position-column ' + (d.shortage ? 'needs-players' : '')}
            key={d.pos}
            aria-label={d.pos + ' roster plan'}
          >
            <header>
              <h2>{d.pos}</h2>
              <span>{`${d.projected} / ${POSITION_TARGET} planned`}</span>
            </header>
            <div className="position-outlook">
              <b>{d.shortage ? d.shortage + ' below depth target' : 'Depth target covered'}</b>
              <Facts
                items={[
                  { label: 'Returning', value: d.players.length - d.gone.length },
                  { label: 'Incoming', value: d.incoming.length },
                  { label: 'Departing', value: d.gone.length },
                ]}
              />
            </div>
            <div className="position-players">
              {d.players.map((pl) => {
                const label = status(pl);
                return (
                  <button
                    key={pl.id}
                    className={'planning-player ' + (leaving(pl) ? 'departing' : '')}
                    onClick={() => openPlayer(p, s, pl)}
                  >
                    <HoopsPortrait
                      p={pl}
                      school={pl.school}
                      number={numbers.get(pl.id)}
                      size={40}
                    />
                    <div>
                      <b>{pl.name}</b>
                      <small>
                        {`${V.classLabel(pl)} · ${E.formatSize({ height: pl.ht, weight: pl.wt })}`}
                      </small>
                      {label && <small className="risk-label">{label}</small>}
                    </div>
                    <span>
                      <AbilityGrade n={pl.ovr} />
                      <small>Ability</small>
                      <AbilityGrade n={pl.pot} label="Potential" />
                      <small>Potential</small>
                    </span>
                  </button>
                );
              })}
              {!d.players.length && <p className="empty-state">No roster players</p>}
            </div>
            {d.incoming.length > 0 && (
              <div className="position-incoming">
                <h3>Signed arrivals</h3>
                {d.incoming.map((x) => {
                  const offer = x.offers.find((o) => o.school === user);
                  return (
                    <div key={x.id}>
                      <b>{x.name}</b>
                      <Facts
                        items={[
                          <span key="stars" className="recruit-stars">
                            {'★'.repeat(x.stars)}
                          </span>,
                          x.from ? 'Transfer from ' + x.from : 'High school',
                          !x.from && (x.intl || x.state),
                        ]}
                      />
                      <small>
                        {`${E.exactMoney(offer?.amount || 0)}/yr · ${E.yearsLabel(offer?.years ?? 1)}`}
                      </small>
                    </div>
                  );
                })}
              </div>
            )}
            {p.findPlayers && (
              <button className="small position-recruit" onClick={() => p.findPlayers!(d.pos)}>
                {`Recruit ${d.pos}`}
              </button>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
function StyleEditor(p: HoopsProps & { prog: T.HProgram }) {
  const [style, setStyle] = useState(p.prog.style),
    locked = p.busy || p.readOnly || !!p.world.commissioner;
  return (
    <section className="panel">
      <div className="section-heading">
        <h3>Style</h3>
        <div className="section-heading-actions">
          <button
            className="primary"
            disabled={locked}
            onClick={() => p.run({ type: 'hoopsStyle', sport: p.sport, ...style })}
          >
            Save Style
          </button>
        </div>
      </div>
      <div className="hoops-field">
        <span>Pace</span>
        <Stepper
          label="Pace"
          value={Math.round(style.pace)}
          min={62}
          max={78}
          text={Math.round(style.pace) + ' possessions'}
          disabled={locked}
          onChange={(pace) => setStyle({ ...style, pace })}
        />
      </div>
      <div className="hoops-field">
        <span>Three-Point Attempts</span>
        <Stepper
          label="Three-point attempts"
          value={style.three}
          min={0.8}
          max={1.25}
          step={0.05}
          text={Math.round(style.three * 100) + '% of average'}
          disabled={locked}
          onChange={(three) => setStyle({ ...style, three })}
        />
      </div>
      <Tabs
        label="Defense"
        level={2}
        value={style.defense}
        onChange={(d) => setStyle({ ...style, defense: d })}
        items={[
          ['man', 'Man-to-man'],
          ['zone', 'Zone'],
          ['press', 'Full-court press'],
        ]}
      />
      <p className="fine-print">
        {style.defense === 'zone'
          ? 'A zone gives up more threes and offensive rebounds.'
          : style.defense === 'press'
            ? 'The press forces turnovers and speeds the game up.'
            : 'Straight-up defense; your perimeter defenders matter most.'}
      </p>
    </section>
  );
}

// ---- Recruiting ----------------------------------------------------------------------------------
type RecScope = 'all' | 'board' | 'offered' | 'signed' | 'open';
export function HoopsRecruiting(
  p: HoopsProps & { initialPos?: Pos; initialScope?: Extract<RecScope, 'signed'> },
) {
  const { s, user } = useHoops(p),
    [view, setView] = useRemembered<'players' | 'rankings' | 'school'>(
      p.world.id + ':' + p.sport + ':recruit-view',
      'players',
    ),
    [scope, setScope] = useRemembered<RecScope>(
      p.world.id + ':' + p.sport + ':recruit-scope',
      'all',
    ),
    // Each tab keeps its own filters, so a filter set on All players never hides Your offers.
    tab = p.world.id + ':' + p.sport + ':recruit:' + scope,
    [market, setMarket] = useRemembered(
      tab + ':market',
      // the offseason's lists open on the portal; your class lists everyone you signed
      scope !== 'signed' && s.offseason && s.transfers.length ? 'transfers' : 'all',
    ),
    [pos, setPos] = useRemembered<'' | Pos>(tab + ':position', p.initialPos ?? ''),
    // a roster plan's Recruit button opens the player list on its position
    [posApplied, setPosApplied] = useState<Pos>(),
    // a signing day's View Class opens the Players list on Your Class
    [scopeApplied, setScopeApplied] = useState<RecScope>(),
    [query, setQuery] = useRemembered(tab + ':query', ''),
    [state, setState] = useRemembered(tab + ':state', ''),
    [stars, setStars] = useRemembered(tab + ':stars', ''),
    [pickedId, setPickedId] = useState<string | null>(null),
    prog = s.programs[user],
    roster = s.players.filter((x) => x.school === user),
    boardIds = s.boards[user],
    board = new Set(boardIds || []);
  if (p.initialPos && p.initialPos !== posApplied) {
    setPosApplied(p.initialPos);
    setView('players');
    setScope('all');
    setPos(p.initialPos);
  }
  if (p.initialScope && p.initialScope !== scopeApplied) {
    setScopeApplied(p.initialScope);
    setView('players');
    setScope(p.initialScope);
  }
  // plain render values: the lists are a few hundred prospects, and the React compiler
  // can't keep a manual memo over a world it can't prove unchanged
  const pool = (() => {
    const base =
      market === 'transfers'
        ? s.transfers
        : market === 'class'
          ? s.recruits
          : [...s.recruits, ...s.transfers];
    const q = query.trim().toLowerCase();
    return base.filter(
      (x) =>
        (scope === 'all' ||
          (scope === 'board' && board.has(x.id)) ||
          (scope === 'offered' && x.offers.some((o) => o.school === user)) ||
          (scope === 'signed' && x.commit === user) ||
          (scope === 'open' && x.status === 'open')) &&
        (!pos || x.pos === pos) &&
        (!stars || x.stars === Number(stars)) &&
        (!state || (x.intl ? 'intl' : x.state) === state) &&
        (!q || x.name.toLowerCase().includes(q) || x.state.toLowerCase() === q),
    );
  })();
  const prospects = useSort(
    pool,
    {
      rank: (x) => x.rank || 9999,
      name: (x) => x.name,
      pos: (x) => x.pos,
      origin: (x) => x.from || '',
      height: (x) => x.ht,
      weight: (x) => x.wt,
      stars: (x) => x.stars,
      rating: (x) => x.rating,
      scouted: (x) => (x.player ? x.player.ovr : PRO.scouted(s, user, x) ? x.ovr : -1),
      home: (x) => x.intl || x.state,
      offers: (x) => x.offers.length,
      leader: (x) => leaderOf(x) || '~',
      status: (x) => recruitStatus(x, user),
    },
    { asc: ['rank'] },
  );
  const classes = useSort(
    useMemo(() => classTable(s), [s]),
    {
      rank: (c) => c.rank,
      name: (c) => c.t,
      signed: (c) => c.recruits + c.transfers,
      recruits: (c) => c.recruits,
      transfers: (c) => c.transfers,
      five: (c) => c.stars[0],
      four: (c) => c.stars[1],
      three: (c) => c.stars[2],
    },
    { asc: ['rank'] },
  );
  const exposure = RC.offerExposure(s, user, roster);
  const picked = [...s.recruits, ...s.transfers].find((x) => x.id === pickedId);
  const openRecruit = (x: HRecruit) =>
    p.setModal({
      title: x.from ? 'Transfer portal' : 'Recruit',
      body: (
        <>
          <RecruitDetail s={s} x={x} user={user} />
          {canEdit(p) && !x.player && (
            <div className="action-row">
              <button
                onClick={() =>
                  p.setModal({
                    title: 'Edit ' + x.name,
                    body: (
                      <HoopsEditor
                        subject={x}
                        onCancel={() => openRecruit(x)}
                        onSave={async (patch) => {
                          await p.run({
                            type: 'hoopsEditRecruit',
                            sport: p.sport,
                            id: x.id,
                            patch,
                          });
                          p.setModal(null);
                        }}
                      />
                    ),
                  })
                }
              >
                Edit recruit
              </button>
            </div>
          )}
        </>
      ),
    });
  const filters = [market !== 'all', pos, state, stars].filter(Boolean).length,
    filterRow = (
      <div className="field-row recruit-filter-row">
        <Field label="Player type">
          <Select value={market} onChange={(e) => setMarket(e.target.value)}>
            <option value="all">All incoming players</option>
            <option value="class">High-school recruits</option>
            <option value="transfers">Transfer portal</option>
          </Select>
        </Field>
        <RecruitFilters
          positions={T.POSITIONS}
          states={hoopsStates([...s.recruits, ...s.transfers])}
          position={pos}
          state={state}
          onPosition={(v) => setPos(v as '' | Pos)}
          onState={setState}
        />
        <Field label="Stars">
          <Select
            aria-label="Recruit stars"
            value={stars}
            onChange={(e) => setStars(e.target.value)}
          >
            <option value="">All ratings</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {`${n} stars`}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    );
  if (!prog) return null;
  if (p.world.commissioner)
    return (
      <div className="empty-state">
        Member schools recruit for themselves. Commissioners shape the conference.
      </div>
    );
  return (
    <>
      <PageFrame
        title={'Recruiting'}
        detail={s.year + 1 + ' class'}
        tabs={
          <Tabs
            label="Recruiting sections"
            value={view}
            onChange={setView}
            items={[
              ['players', 'Players'],
              ['rankings', 'Team rankings'],
              ['school', 'Team overview'],
            ]}
          />
        }
      />
      {view === 'school' && (
        <TeamOverview {...p} s={s} user={user} rankings={() => setView('rankings')} />
      )}
      {view === 'rankings' && (
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {classes.head('#', 'rank', 'num')}
                {classes.head('School', 'name')}
                {classes.head('Signed', 'signed', 'num')}
                {classes.head('Recruits', 'recruits', 'num col-wide')}
                {classes.head('Transfers', 'transfers', 'num col-wide')}
                {classes.head('5★', 'five', 'num col-wide')}
                {classes.head('4★', 'four', 'num col-wide')}
                {classes.head('3★', 'three', 'num col-wide')}
              </tr>
            </thead>
            <tbody>
              {classes.rows.map((c) => (
                <tr key={c.t} className={c.t === user ? 'own-row' : ''}>
                  <td className="num">{c.rank}</td>
                  <td>
                    <SchoolLink name={c.t}>
                      <SchoolCell name={c.t} />
                    </SchoolLink>
                  </td>
                  <td className="num">{c.recruits + c.transfers}</td>
                  <td className="num col-wide">{c.recruits}</td>
                  <td className="num col-wide">{c.transfers}</td>
                  <td className="num col-wide">{c.stars[0]}</td>
                  <td className="num col-wide">{c.stars[1]}</td>
                  <td className="num col-wide">{c.stars[2]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!classes.rows.length && <p className="empty-state">Nobody has signed yet.</p>}
        </div>
      )}
      {view === 'players' && (
        <>
          {exposure.offers > 0 && (
            <p className={'fine-print' + (exposure.atRisk.length ? ' risk-label' : '')}>
              {`Open offers ${E.exactMoney(exposure.total)} a season against ${E.exactMoney(exposure.room)} of NIL room. ${
                exposure.atRisk.length
                  ? `If every prospect says yes, the best decide first and ${exposure.atRisk.length} lower-ranked offer${
                      exposure.atRisk.length === 1 ? '' : 's'
                    } would run out of budget or roster spots: ${exposure.atRisk
                      .slice(0, 6)
                      .join(
                        ', ',
                      )}${exposure.atRisk.length > 6 ? ` and ${exposure.atRisk.length - 6} more` : ''}.`
                  : 'Every offer fits even if all of them are accepted.'
              }`}
            </p>
          )}
          <div className="recruit-window-bar">
            <SummerPlanner {...p} s={s} user={user} />
          </div>
          <Tabs
            level={2}
            label="Recruiting view"
            value={scope}
            onChange={setScope}
            items={[
              ['all', 'All players'],
              ['board', 'Your board'],
              ['offered', 'Your offers'],
              ['signed', 'Your class'],
              ['open', 'Unsigned'],
            ]}
          />
          <div className="recruit-search-row">
            <div className="search-control">
              <Search size={17} />
              <input
                aria-label="Search recruits"
                placeholder="Search players…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <Select
              className="desktop-only"
              aria-label="Position"
              value={pos}
              onChange={(e) => setPos(e.target.value as '' | Pos)}
            >
              <option value="">All positions</option>
              {T.POSITIONS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </Select>
            <Select
              className="desktop-only"
              aria-label="Recruit stars"
              value={stars}
              onChange={(e) => setStars(e.target.value)}
            >
              <option value="">All stars</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {`${n} stars`}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => p.setModal({ title: 'Filters', body: () => filterRow })}
            >
              <SlidersHorizontal size={16} />
              {` Filters${filters ? ' · ' + filters : ''}`}
            </button>
          </div>
          <div className="recruit-list-header">
            <b>{`${pool.length.toLocaleString()} players`}</b>
          </div>
          {pool.length ? (
            <ListDetail
              title={picked?.name ?? ''}
              close={() => setPickedId(null)}
              empty={
                <p>
                  <ArrowRight size={18} aria-hidden="true" /> No player picked
                </p>
              }
              detail={
                picked && (
                  <div className="hoops-recruit-panel" key={picked.id}>
                    <RecruitDetail s={s} x={picked} user={user} />
                    <OfferControls
                      {...p}
                      x={picked}
                      user={user}
                      onBoard={board.has(picked.id)}
                      room={RC.offerRoom(s, user, roster, picked.id)}
                      edit={canEdit(p) && !picked.player ? () => openRecruit(picked) : undefined}
                    />
                  </div>
                )
              }
              list={
                <div className="table-wrap dense-table">
                  <table>
                    <thead>
                      <tr>
                        {prospects.head('#', 'rank', 'num')}
                        {prospects.head('Pos', 'pos')}
                        {prospects.head('Player', 'name')}
                        {market !== 'class' && prospects.head('From', 'origin', 'col-wide')}
                        {prospects.head('Ht', 'height', 'num col-wide')}
                        {prospects.head('Wt', 'weight', 'num col-wide')}
                        {prospects.head('Stars', 'stars', 'col-wide')}
                        {prospects.head('Rating', 'rating', 'num col-wide')}
                        {prospects.head(
                          'Scouted',
                          'scouted',
                          'num',
                          'True ability and potential, once your staff has seen the player',
                        )}
                        {prospects.head('Offers', 'offers', 'num col-wide')}
                        {prospects.head('Leader', 'leader')}
                        {prospects.head('Status', 'status', 'col-wide')}
                      </tr>
                    </thead>
                    <tbody>
                      {prospects.rows.slice(0, 100).map((x) => (
                        <ProspectRow
                          key={x.id}
                          {...p}
                          market={market}
                          x={x}
                          user={user}
                          picked={x.id === pickedId}
                          pick={() => setPickedId(x.id)}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              }
            />
          ) : (
            <div className="empty-state">
              {market === 'transfers' && !s.transfers.length
                ? 'The portal opens after the season.'
                : scope === 'board'
                  ? 'Add players to your board to follow them.'
                  : 'No players match these filters.'}
            </div>
          )}
        </>
      )}
    </>
  );
}
const leaderOf = (x: HRecruit) =>
  x.status === 'signed' ? x.commit : x.standing?.[0]?.school || x.interest[0];
/** A recruit's status in the board table, the same words as football. */
function recruitStatus(x: HRecruit, user: string) {
  const mine = x.offers.find((o) => o.school === user);
  return x.status === 'signed'
    ? x.commit === user
      ? 'Signed here'
      : 'Signed'
    : mine
      ? 'Offered ' + E.exactMoney(mine.amount)
      : '—';
}
/** Every school's signed class, ranked the way the class rank is. */
function classTable(s: HSportState) {
  const out = new Map<
    string,
    { t: string; recruits: number; transfers: number; stars: number[] }
  >();
  for (const x of [...s.recruits, ...s.transfers])
    if (x.status === 'signed' && x.commit) {
      const c = out.get(x.commit) || { t: x.commit, recruits: 0, transfers: 0, stars: [0, 0, 0] };
      if (x.player) c.transfers++;
      else c.recruits++;
      if (x.stars >= 3) c.stars[5 - x.stars]++;
      out.set(x.commit, c);
    }
  return [...out.values()]
    .map((c) => ({ ...c, rank: SE.classRank(s, c.t) }))
    .sort((a, b) => a.rank - b.rank);
}
/**
 * Any school's recruiting board, like football's Team overview: its class rank, who it has
 * signed, and the players it is after.
 */
function TeamOverview(p: HoopsProps & { s: HSportState; user: string; rankings: () => void }) {
  const { s, user } = p,
    [school, setSchool] = useState(user),
    [pickedId, setPickedId] = useState<string | null>(null),
    pool = [...s.recruits, ...s.transfers],
    signed = pool.filter((x) => x.status === 'signed' && x.commit === school),
    targets = pool.filter((x) => x.status === 'open' && x.offers.some((o) => o.school === school)),
    rank = SE.classRank(s, school),
    pick = (x: HRecruit) => {
      setPickedId(x.id);
      p.setModal({ title: x.name, body: <RecruitDetail s={s} x={x} user={user} /> });
    },
    conf = V.conferenceOf(s, school);
  return (
    <>
      <div className="school-recruit-selector">
        <SchoolField
          label="School"
          value={school}
          schools={Object.keys(s.programs)}
          onChange={setSchool}
          detail={(n) => V.conferenceOf(s, n)?.name}
        />
      </div>
      <Section title="Recruiting class">
        <Readout>
          <ReadoutRow label="Conference" value={conf?.name ?? '—'} />
          <ReadoutRow label="Head coach" value={s.programs[school]?.coach.name ?? '—'} />
          <ReadoutRow
            label="Incoming class rank"
            value={
              <>
                {signed.length ? rank : '—'}
                <button className="small" onClick={p.rankings}>
                  See All
                </button>
              </>
            }
          />
          <ReadoutRow label="Recruits signed" value={signed.filter((x) => !x.player).length} />
          <ReadoutRow label="Transfers signed" value={signed.filter((x) => x.player).length} />
        </Readout>
      </Section>
      <h3 className="recruit-section-title">Signed class</h3>
      {signed.length ? (
        <BoardTable {...p} list={signed} user={user} picked={pickedId} pick={pick} />
      ) : (
        <p className="empty-state">No signed players yet.</p>
      )}
      <h3 className="recruit-section-title">{`Targets and offers (${targets.length})`}</h3>
      {targets.length ? (
        <BoardTable {...p} list={targets} user={user} picked={pickedId} pick={pick} />
      ) : (
        <p className="empty-state">No active targets yet.</p>
      )}
    </>
  );
}
/** A list of prospects in the board table's columns, best ranked first. */
function BoardTable(
  p: HoopsProps & {
    s: HSportState;
    list: HRecruit[];
    user: string;
    picked: string | null;
    pick: (x: HRecruit) => void;
  },
) {
  const { rows, head } = useSort(
    p.list,
    {
      rank: (x) => x.rank || 9999,
      name: (x) => x.name,
      pos: (x) => x.pos,
      origin: (x) => x.from || '',
      height: (x) => x.ht,
      weight: (x) => x.wt,
      stars: (x) => x.stars,
      rating: (x) => x.rating,
      scouted: (x) => (x.player ? x.player.ovr : PRO.scouted(p.s, p.user, x) ? x.ovr : -1),
      offers: (x) => x.offers.length,
      leader: (x) => leaderOf(x) || '~',
      status: (x) => recruitStatus(x, p.user),
    },
    { asc: ['rank'], initial: { key: 'rank', dir: 'asc' } },
  );
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {head('#', 'rank', 'num')}
            {head('Pos', 'pos')}
            {head('Player', 'name')}
            {head('From', 'origin', 'col-wide')}
            {head('Ht', 'height', 'num col-wide')}
            {head('Wt', 'weight', 'num col-wide')}
            {head('Stars', 'stars', 'col-wide')}
            {head('Rating', 'rating', 'num col-wide')}
            {head('Scouted', 'scouted', 'num')}
            {head('Offers', 'offers', 'num col-wide')}
            {head('Leader', 'leader')}
            {head('Status', 'status', 'col-wide')}
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <ProspectRow
              key={x.id}
              {...p}
              market="all"
              x={x}
              user={p.user}
              picked={x.id === p.picked}
              pick={() => p.pick(x)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
function ProspectRow(
  p: HoopsProps & {
    market: string;
    x: HRecruit;
    user: string;
    picked: boolean;
    pick: () => void;
  },
) {
  const { x, user } = p;
  return (
    <tr
      className={'pickable' + (p.picked ? ' picked' : '') + (x.commit === user ? ' own-row' : '')}
      onClick={p.pick}
    >
      <td className="num">{x.rank || '—'}</td>
      <td>{x.pos}</td>
      <td>
        <button
          className="name-link"
          aria-pressed={p.picked}
          onClick={(e) => {
            e.stopPropagation();
            p.pick();
          }}
        >
          {x.name}
        </button>
      </td>
      {p.market !== 'class' && (
        <td className="col-wide">{x.from ? <SchoolCell name={x.from} short /> : 'HS'}</td>
      )}
      <td className="num col-wide">{heightLabel(x.ht)}</td>
      <td className="num col-wide">{x.wt}</td>
      <StarsCell stars={x.stars} />
      <td className="num col-wide">{x.rating ? E.formatRating(x.rating * 100) : '—'}</td>
      <td className="num">
        {x.player ? (
          <>
            <AbilityGrade n={x.player.ovr} /> <AbilityGrade n={x.player.pot} label="Potential" />
          </>
        ) : (
          scoutedRating(p.world.hoops![p.sport]!, user, x)
        )}
      </td>
      <td className="num col-wide">{x.offers.length}</td>
      <td>{leaderOf(x) ? <SchoolCell name={leaderOf(x)!} short /> : '—'}</td>
      <td className="col-wide">{recruitStatus(x, user)}</td>
    </tr>
  );
}

/** The picked prospect's offer: NIL a season, a starter promise, and the buttons. */
function OfferControls(
  p: HoopsProps & {
    x: HRecruit;
    user: string;
    onBoard: boolean;
    room: number;
    edit?: () => void;
  },
) {
  const { x, user } = p,
    mine = x.offers.find((o) => o.school === user),
    value = RC.marketValue(p.sport, x),
    [amount, setAmount] = useState(
      String(Math.round((mine?.amount ?? Math.min(value, Math.max(0, p.room))) / 1000)),
    ),
    [promise, setPromise] = useState(!!mine?.promise),
    locked = p.busy || p.readOnly || x.status !== 'open';
  if (x.status !== 'open')
    return x.commit === user ? <StatusFlag tone="positive">Signed with you</StatusFlag> : null;
  return (
    <div className="hoops-offer">
      <Field label="NIL per season">
        <span className="hoops-money-input">
          <span aria-hidden="true">$</span>
          <input
            inputMode="numeric"
            value={amount}
            disabled={locked}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))}
          />
          <span aria-hidden="true">K</span>
        </span>
      </Field>
      {!x.player && (
        <Chip checked={promise} disabled={locked} onChange={setPromise}>
          Promise starter
        </Chip>
      )}
      <Readout>
        <ReadoutRow
          label="Left for This Offer"
          value={E.exactMoney(Math.max(0, p.room))}
          tone={Number(amount || 0) * 1000 > p.room ? 'negative' : undefined}
        />
      </Readout>
      <div className="action-row">
        {p.edit && <button onClick={p.edit}>Edit Recruit</button>}
        {mine ? (
          <button
            disabled={locked}
            onClick={() => p.run({ type: 'hoopsWithdraw', sport: p.sport, id: x.id })}
          >
            Withdraw
          </button>
        ) : (
          <button
            disabled={p.busy || p.readOnly}
            onClick={() => p.run({ type: 'hoopsBoard', sport: p.sport, id: x.id, on: !p.onBoard })}
          >
            {p.onBoard ? 'Remove From Board' : 'Add to Board'}
          </button>
        )}
        <button
          className="primary"
          disabled={locked}
          onClick={() =>
            p.run({
              type: 'hoopsOffer',
              sport: p.sport,
              id: x.id,
              amount: Number(amount || 0) * 1000,
              promise: !x.player && promise,
            })
          }
        >
          {mine ? 'Update Offer' : 'Make Offer'}
        </button>
      </div>
    </div>
  );
}

// ---- Season --------------------------------------------------------------------------------------
type SeasonTab =
  | 'schedule'
  | 'rosters'
  | 'player-stats'
  | 'team-stats'
  | 'standings'
  | 'polls'
  | 'committee'
  | 'net'
  | 'ballot'
  | 'conference'
  | 'ncaa'
  | 'awards'
  | 'history'
  | 'program'
  | 'records'
  | 'pastAwards'
  | 'champions'
  | 'rivalries'
  | 'rules'
  | 'votes'
  | 'alignment'
  | 'membership'
  | 'media'
  | 'pedigree'
  | 'data';
/** Basketball's conferences in the shape the alignment board and data tables read. */
const boardConferences = (s: HSportState): E.Conference[] =>
  s.conferences.map((c) => ({
    id: c.id,
    name: c.name,
    tier: c.power ? 'power' : 'non-power',
    teams: c.teams,
  }));
/** Each basketball school's facts for the data table: the school's own figures where the game
 * has them, and its arena's seats where football's stadium would be. */
function hoopsFacts(w: E.World, s: HSportState) {
  const football = Object.fromEntries(
    (E.DATA.schools as unknown as Record<string, unknown>[]).map((f) => [String(f.name), f]),
  );
  return Object.fromEntries(
    s.conferences
      .flatMap((c) => c.teams)
      .map((n) => {
        const f = HD.schoolFact(n);
        return [
          n,
          {
            ...football[n],
            name: n,
            city: f?.city,
            state: f?.state,
            stadiumCapacity: PRO.arenaOf(w.hoops, n),
          },
        ];
      }),
  );
}
export function HoopsSeason(
  p: HoopsProps & {
    initialTab?: string;
    selectedSchool: string;
    setSelectedSchool: (school: string) => void;
  },
) {
  const { world: w } = p,
    { s, user, openGame } = useHoops(p),
    seat = !!HOA.ballotVoter(w, s),
    [savedTab, setTab] = useLinkedTab<SeasonTab>(
      w.id + ':' + p.sport + ':season-tab',
      s.post.ncaa ? 'ncaa' : 'standings',
      p.initialTab as SeasonTab | undefined,
    ),
    own = V.conferenceOf(s, user),
    linked = HOA.linkedConference(w, s),
    // The former school-side World settings page opened its schedule editor.
    tab = savedTab === 'rules' && !linked ? 'schedule' : savedTab,
    firstSchool =
      linked?.teams.find((name) => s.programs[name]) ??
      (s.programs[user] ? user : Object.keys(s.programs)[0]),
    school = s.programs[p.selectedSchool] ? p.selectedSchool : firstSchool,
    [conf, setConf] = useState(linked?.id || own?.id || s.conferences[0].id),
    [part, setPart] = useRemembered(w.id + ':ncaa-part', ncaaStart(s, user)),
    [pollAt, setPollAt] = useState(-1),
    [committeeAt, setCommitteeAt] = useState(-1),
    record = tab === 'schedule' ? V.recordOf(s, school) : undefined,
    member = !w.commissioner,
    stakes =
      member && tab === 'conference'
        ? V.tournamentStakes(s, user, w.hoops, (t) => isHoopsHuman(w, t), w.settings)
        : undefined,
    votes = member && (CV.hasVotes(w, user) || CM.seated(w)),
    profile = useContext(OpenSchool) ?? (() => {}),
    footballOn = CAL.hasSport(w, 'football'),
    // the same sections as football: each heading holds its own row of pages
    groups: [string, string, [SeasonTab, string][]][] = [
      ['schedule', 'Schedule', []],
      ['rosters', 'Rosters', []],
      [
        'stats',
        'Stats',
        [
          ['player-stats', 'Player stats'],
          ['team-stats', 'Team stats'],
        ],
      ],
      ['standings', 'Standings', []],
      [
        'rankings',
        'Rankings',
        [
          ['polls', 'Media poll'],
          ['committee', 'Committee rankings'],
          ['net', s.post.field ? 'NET and selection' : 'NET and bracketology'],
          ...(seat ? [['ballot', 'Your ballot'] as [SeasonTab, string]] : []),
          ['awards', 'Awards'],
        ],
      ],
      [
        'postseason',
        'Postseason',
        [
          ['ncaa', 'National Tournament'],
          ['conference', 'Conference tournaments'],
        ],
      ],
      [
        'conferences',
        'Conferences',
        [
          ['alignment', 'Alignment'],
          // membership, TV and pedigree are the conference's business, shared with football
          ...(footballOn
            ? ([
                ['membership', 'Membership & expansion'],
                ['media', 'TV deals'],
                ['pedigree', 'Pedigree & trophies'],
              ] as [SeasonTab, string][])
            : []),
        ],
      ],
      ...(votes ? [['votes', 'Votes', []] as [string, string, [SeasonTab, string][]]] : []),
      ['data', 'Data & map', []],
      [
        'history',
        'History',
        [
          ['history', 'Season archive'],
          ['pastAwards', 'Awards'],
          ['champions', 'Conference champions'],
          ['program', 'Program history'],
          ['records', 'Record book'],
          ['rivalries', 'Rivalries'],
        ],
      ],
    ],
    group = groups.find(([k, , sub]) => k === tab || sub.some(([x]) => x === tab)) ?? groups[0];
  return (
    <>
      <PageFrame
        title={'World'}
        actions={
          linked && (
            <button aria-label="World settings" onClick={() => setTab('rules')}>
              <Settings2 size={16} /> Settings
            </button>
          )
        }
        tabs={
          <Tabs
            label="World sections"
            value={group[0]}
            onChange={(k) => {
              const g = groups.find(([x]) => x === k)!;
              setTab(g[2].length ? g[2][0][0] : (k as SeasonTab));
            }}
            items={groups.map(([k, label]) => [k, label] as [string, string])}
          />
        }
      />
      {group[2].length > 0 && (
        <Tabs
          level={2}
          label={group[1] + ' sections'}
          value={tab}
          onChange={setTab}
          items={group[2]}
        />
      )}
      {(tab === 'schedule' || tab === 'rosters') && (
        <div className="school-recruit-selector">
          <SchoolField
            label="School"
            value={school}
            schools={Object.keys(s.programs)}
            groups={s.conferences}
            groupOf={(name) => V.conferenceOf(s, name)?.id}
            detail={(name) => V.conferenceOf(s, name)?.name}
            onChange={p.setSelectedSchool}
          />
        </div>
      )}
      {tab === 'schedule' && record && (
        <>
          <Section title="Record">
            <Readout>
              <ReadoutRow label="Overall" value={record.w + '–' + record.l} />
              <ReadoutRow label="Conference" value={record.cw + '–' + record.cl} />
            </Readout>
          </Section>
          <ScheduleList s={s} team={school} open={openGame} />
        </>
      )}
      {tab === 'rosters' && <RosterTable {...p} s={s} roster={V.rosterOf(s, school)} readOnly />}
      {(tab === 'player-stats' || tab === 'team-stats') && (
        <HoopsNationalStats
          s={s}
          kind={tab === 'team-stats' ? 'teams' : 'players'}
          own={member ? user : undefined}
        />
      )}
      {(tab === 'standings' || tab === 'conference') && (
        <div className="filter-bar">
          <Select aria-label="Conference" value={conf} onChange={(e) => setConf(e.target.value)}>
            {s.conferences.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {tab === 'standings' && <Standings s={s} conf={conf} user={user} />}
      {tab === 'polls' && (
        <PollView
          s={s}
          polls={s.polls}
          at={pollAt}
          setAt={setPollAt}
          user={user}
          empty="The preseason poll comes out in October."
        />
      )}
      {tab === 'committee' && (
        <PollView
          s={s}
          polls={s.committee}
          at={committeeAt}
          setAt={setCommitteeAt}
          user={user}
          label="Committee week"
          note="Picks and seeds the NCAA field on Selection Day."
          empty="The committee’s first top 25 comes out after the first week of conference play."
        />
      )}
      {tab === 'net' && <NetView w={w} s={s} user={user} />}
      {tab === 'ballot' && seat && (
        <HoopsBallot key={s.year + ':' + HOA.ballotWeek(s)} p={p} s={s} />
      )}
      {tab === 'votes' && votes && (
        <ConferenceVotes world={w} run={p.run} disabled={p.busy || p.readOnly} />
      )}
      {tab === 'conference' &&
        (s.post.conf[conf] ? (
          <>
            {stakes && s.conferences.find((c) => c.id === conf)?.teams.includes(user) && (
              <StatusFlag tone={STAKES_TONE[stakes]}>{V.STAKES_LABEL[stakes]}</StatusFlag>
            )}
            <BracketView s={s} b={s.post.conf[conf]} user={user} open={openGame} />
            {s.post.champions[conf] && (
              <p className="fine-print">{`Champion: ${s.post.champions[conf]} (automatic bid)`}</p>
            )}
          </>
        ) : (
          <div className="empty-state">
            Conference tournaments are played the second week of March.
          </div>
        ))}
      {tab === 'ncaa' &&
        (s.post.ncaa ? (
          <>
            <Tabs
              level={3}
              label="Tournament part"
              value={part}
              onChange={setPart}
              items={ncaaParts(s)}
            />
            {!p.readOnly && !w.league && (
              <SimToRound
                world={w}
                bracket="mbb"
                // rounds that open a new week on the calendar: the sim plays a week at a time
                rounds={[3, 5, 6].map((r) => ({
                  round: r,
                  name: PO.roundNames(s.post.field)[r],
                }))}
                busy={p.busy}
                run={p.run}
              />
            )}
            <NcaaBracket
              s={s}
              user={user}
              open={openGame}
              part={part === 'first' || part === 'final' ? part : Number(part)}
              expand={() => openBracketStage('mbb')}
            />
          </>
        ) : (
          <div className="empty-state">{`The field of ${PO.fieldSize(w.settings)} is revealed on Selection Day. Until then, follow the bracketology.`}</div>
        ))}
      {tab === 'alignment' && (
        <AlignmentBoard
          conferences={boardConferences(s)}
          onChange={() => {}}
          world={w}
          readOnly
          onSchool={profile}
          onMap={(c) =>
            p.setModal({
              title: c.name + ' footprint',
              body: <FootprintMap teams={c.teams} profile={profile} />,
            })
          }
          sport={{
            school: (n) => ({ state: HD.schoolFact(n)?.state ?? '', rating: V.teamAbility(s, n) }),
            grade: V.abilityGrade,
            division: 'Division I',
          }}
        />
      )}
      {tab === 'membership' && footballOn && (
        <ConferenceMembership
          world={w}
          run={p.run}
          readOnly={p.readOnly}
          busy={p.busy}
          commissioner={!!w.commissioner}
          setModal={p.setModal}
        />
      )}
      {tab === 'media' && footballOn && (
        <MediaCenter
          world={w}
          run={p.run}
          readOnly={p.readOnly}
          busy={p.busy}
          setModal={p.setModal}
          commissioner={!!w.commissioner}
          onMembership={() => setTab('membership')}
        />
      )}
      {tab === 'pedigree' && footballOn && (
        <PedigreeBoard
          world={w}
          mine={w.commissioner ? w.commissioner.conference : E.conferenceOf(w, w.user)?.id}
        />
      )}
      {tab === 'data' && (
        <DataCenter
          world={w}
          profile={profile}
          conferences={boardConferences(s)}
          facts={hoopsFacts(w, s)}
          venue="Arena seats"
        />
      )}
      {tab === 'awards' && <Awards s={s} user={user} />}
      {tab === 'history' && <History s={s} user={user} />}
      {tab === 'pastAwards' && <SeasonAwardsArchive s={s} />}
      {tab === 'champions' && <SeasonChampionsArchive s={s} />}
      {tab === 'rivalries' && <NationalRivalries world={w} />}
      {tab === 'program' && <ProgramHistory s={s} school={user} />}
      {tab === 'records' && <RecordBook s={s} user={user} />}
      {tab === 'rules' && linked && <HoopsOffice {...p} bare />}
    </>
  );
}
function Standings({ s, conf, user }: { s: HSportState; conf: string; user: string }) {
  const { rows, head } = useSort(
    V.standings(s, conf).map((r, i) => ({ ...r, place: i + 1 })),
    {
      place: (r) => r.place,
      name: (r) => r.t,
      conf: (r) => r.cw - r.cl,
      overall: (r) => r.w - r.l,
      net: (r) => s.net?.[r.t] ?? 999,
    },
    { asc: ['place', 'net'] },
  );
  const c = s.conferences.find((x) => x.id === conf),
    tie = c ? SE.leaderTiebreak(s, c) : null;
  return (
    <>
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('#', 'place', 'num')}
              {head('School', 'name')}
              {head('Conf', 'conf', 'num')}
              {head('Overall', 'overall', 'num')}
              {head('NET', 'net', 'num')}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.t} className={r.t === user ? 'own-row' : ''}>
                <td className="num">{r.place}</td>
                <td>
                  <SchoolLink name={r.t}>
                    <TeamName s={s} name={r.t} />
                  </SchoolLink>
                </td>
                <td className="num">{`${r.cw}–${r.cl}`}</td>
                <td className="num">{`${r.w}–${r.l}`}</td>
                <td className="num">{s.net?.[r.t] ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tie && (
        <Section title="Tiebreaker">
          <Readout
            items={[
              { label: 'Tied for First', value: <SchoolList names={[tie.leader, ...tie.tied]} /> },
              { label: 'Decided By', value: tie.rule },
              { label: 'Leader', value: <SchoolName name={tie.leader} /> },
            ]}
          />
        </Section>
      )}
    </>
  );
}
function PollView({
  s,
  polls,
  at,
  setAt,
  user,
  label = 'Poll week',
  note,
  empty,
}: {
  s: HSportState;
  polls: HPoll[];
  at: number;
  setAt: (n: number) => void;
  user: string;
  label?: string;
  note?: string;
  empty: string;
}) {
  const i = at < 0 || at >= polls.length ? polls.length - 1 : at,
    poll = polls[i],
    prev = polls[i - 1],
    { rows, head } = useSort(
      (poll?.teams || []).map((e, k) => {
        const before = prev ? prev.teams.findIndex((x) => x.t === e.t) : -2,
          r = V.recordOf(s, e.t);
        return { e, k, before, r };
      }),
      {
        rank: (x) => x.k,
        name: (x) => x.e.t,
        record: (x) => x.r.w - x.r.l,
        points: (x) => x.e.pts,
        last: (x) => (x.before < 0 ? -99 : x.before - x.k),
      },
      { asc: ['rank'] },
    );
  if (!polls.length) return <div className="empty-state">{empty}</div>;
  return (
    <>
      <div className="filter-bar">
        <Select aria-label={label} value={i} onChange={(e) => setAt(Number(e.target.value))}>
          {polls.map((x, k) => (
            <option key={k} value={k}>
              {x.label}
            </option>
          ))}
        </Select>
        {note && <span className="fine-print">{note}</span>}
      </div>
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('#', 'rank', 'num')}
              {head('School', 'name')}
              {head('Record', 'record', 'num')}
              {head('Points', 'points', 'num')}
              {head('Last', 'last', 'num col-wide')}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ e, k, before, r }) => {
              return (
                <tr key={e.t} className={e.t === user ? 'own-row' : ''}>
                  <td className="num">{k + 1}</td>
                  <td>
                    <SchoolLink name={e.t}>
                      <SchoolCell name={e.t} />
                    </SchoolLink>
                  </td>
                  <td className="num">{`${r.w}–${r.l}`}</td>
                  <td className="num">
                    {e.pts}
                    {e.first ? <small>{` (${e.first})`}</small> : null}
                  </td>
                  <td
                    className={
                      'num col-wide' +
                      (before > k ? ' up' : before >= 0 && before < k ? ' down' : '')
                    }
                  >
                    {before === -2
                      ? '—'
                      : before < 0
                        ? 'NR'
                        : before === k
                          ? '–'
                          : before > k
                            ? '▲' + (before - k)
                            : '▼' + (k - before)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
function NetView({ w, s, user }: { w: E.World; s: HSportState; user: string }) {
  const rows = useMemo(() => V.resumeTable(s), [s]),
    proj = useMemo(
      () =>
        s.games.some((g) => g.hs !== undefined)
          ? V.projection(s, w.hoops, (t) => isHoopsHuman(w, t), w.settings)
          : null,
      [w, s],
    ),
    seed = new Map((proj?.field || []).map((f) => [f.t, f])),
    net = useSort(
      rows.slice(0, 120),
      {
        name: (r) => r.t,
        net: (r) => r.net,
        record: (r) => r.w - r.l,
        q1: (r) => r.q[0][0] - r.q[0][1],
        q2: (r) => r.q[1][0] - r.q[1][1],
        q3: (r) => r.q[2][0] - r.q[2][1],
        q4: (r) => r.q[3][0] - r.q[3][1],
        seed: (r) => seed.get(r.t)?.seed ?? 99,
      },
      { asc: ['net', 'seed'] },
    );
  return (
    <>
      {proj && (
        <Section title="Projected field">
          <Readout>
            <ReadoutRow
              label="Field"
              value={proj.final ? 'Selection Day' : 'If the season ended today'}
            />
            <ReadoutRow
              label="Last four in"
              value={<SchoolList names={proj.bubble.lastIn} size={16} />}
            />
            <ReadoutRow
              label="First four out"
              value={<SchoolList names={proj.bubble.firstOut} size={16} />}
            />
          </Readout>
        </Section>
      )}
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {net.head('School', 'name')}
              {net.head('NET', 'net', 'num')}
              {net.head('Record', 'record', 'num')}
              {net.head('Q1', 'q1', 'num')}
              {net.head('Q2', 'q2', 'num col-wide')}
              {net.head('Q3', 'q3', 'num col-wide')}
              {net.head('Q4', 'q4', 'num col-wide')}
              {net.head(proj?.final ? 'Seed' : 'Proj. seed', 'seed', 'num')}
            </tr>
          </thead>
          <tbody>
            {net.rows.map((r) => {
              const f = seed.get(r.t);
              return (
                <tr key={r.t} className={r.t === user ? 'own-row' : ''}>
                  <td>
                    <SchoolLink name={r.t}>
                      <TeamName s={s} name={r.t} />
                    </SchoolLink>
                  </td>
                  <td className="num">{r.net}</td>
                  <td className="num">{`${r.w}–${r.l}`}</td>
                  {r.q.map((q, k) => (
                    <td key={k} className={'num' + (k ? ' col-wide' : '')}>
                      {`${q[0]}–${q[1]}`}
                    </td>
                  ))}
                  <td className="num">
                    {f
                      ? `${f.seed}${f.first4 ? '*' : ''} ${PO.REGION_NAMES[f.region].slice(0, 1)}`
                      : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Awards({ s, user }: { s: HSportState; user: string }) {
  const list = s.awards || s.history[s.history.length - 1]?.awards || [],
    aa = s.allAmerica || s.history[s.history.length - 1]?.allAmerica || [],
    own = s.conferences.find((c) => c.teams.includes(user)) ?? s.conferences[0],
    [conf, setConf] = useState(own.id),
    honors = s.confAwards?.[conf];
  if (!list.length)
    return <div className="empty-state">Awards are announced after the national championship.</div>;
  return (
    <>
      <div className="hoops-awards">
        {list.map((a) => (
          <article key={a.id} className="panel">
            <p className="eyebrow">{a.name.toUpperCase()}</p>
            <h3>{a.winner}</h3>
            <p>
              <TeamName s={s} name={a.school} />
            </p>
            <p className="fine-print">{a.detail}</p>
          </article>
        ))}
      </div>
      <h3 className="section-title">All-America</h3>
      <div className="table-wrap dense-table">
        {/* fixed order: award teams in order */}
        <table>
          <thead>
            <tr>
              <th>Team</th>
              <th>Player</th>
              <th>School</th>
            </tr>
          </thead>
          <tbody>
            {aa.map((x) => (
              <tr key={x.pid}>
                <td>{['First', 'Second', 'Third'][x.team - 1]}</td>
                <td>{x.name}</td>
                <td>
                  <TeamName s={s} name={x.school} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.freshmen?.length ? (
        <>
          <h3 className="section-title">Freshman All-America</h3>
          <ul className="hoops-plain">
            {s.freshmen.map((x) => (
              <li key={x.pid}>
                {`${x.name} `}
                <small>
                  <SchoolName name={x.school} size={16} />
                </small>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {s.confAwards && (
        <>
          <h3 className="section-title">Conference honors</h3>
          <div className="filter-bar">
            <Select
              aria-label="Conference honors"
              value={conf}
              onChange={(e) => setConf(e.target.value)}
            >
              {s.conferences.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          {honors && (
            <>
              <div className="hoops-awards">
                {[honors.poy, honors.coy].filter(Boolean).map((a) => (
                  <article key={a!.id} className="panel">
                    <p className="eyebrow">{a!.name.toUpperCase()}</p>
                    <h3>{a!.winner}</h3>
                    <p>
                      <SchoolName name={a!.school} />
                    </p>
                    <p className="fine-print">{a!.detail}</p>
                  </article>
                ))}
              </div>
              <div className="table-wrap dense-table">
                {/* fixed order: award teams in order */}
                <table>
                  <thead>
                    <tr>
                      <th>All-conference</th>
                      <th>Player</th>
                      <th>School</th>
                    </tr>
                  </thead>
                  <tbody>
                    {honors.teams.map((x) => (
                      <tr key={x.pid} className={x.school === user ? 'own-row' : ''}>
                        <td>{x.team === 1 ? 'First team' : 'Second team'}</td>
                        <td>{x.name}</td>
                        <td>
                          <SchoolCell name={x.school} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
function History({ s, user }: { s: HSportState; user: string }) {
  if (!s.history.length)
    return <div className="empty-state">Champions are recorded here after each season.</div>;
  return (
    <div className="table-wrap dense-table">
      {/* fixed order: season by season */}
      <table>
        <thead>
          <tr>
            <th>Season</th>
            <th>Champion</th>
            <th>Runner-up</th>
            <th>Semifinalists</th>
            <th>
              <SchoolName name={user} />
            </th>
          </tr>
        </thead>
        <tbody>
          {[...s.history].reverse().map((h) => {
            const l = h.lines[user];
            return (
              <tr key={h.year}>
                <td>{V.seasonLabel(h.year)}</td>
                <td>
                  <TeamName s={s} name={h.champion} />
                </td>
                <td>
                  <SchoolCell name={h.runnerUp} />
                </td>
                <td>
                  <SchoolList names={h.finalFour} />
                </td>
                <td>
                  {l
                    ? `${l[0]}–${l[1]}${l[4] ? ` · No. ${l[4]} seed, ${l[5]} tournament win${l[5] === 1 ? '' : 's'}` : ''}`
                    : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function Rules(p: HoopsProps & { s: HSportState }) {
  const c = HOA.linkedConference(p.world, p.s)!,
    n = c.teams.length,
    [games, setGames] = useState(c.games),
    [size, setSize] = useState(c.format.size),
    [site, setSite] = useState(c.format.site),
    [byes, setByes] = useState(String(c.format.byes ?? 0)),
    rules: E.Action = {
      type: 'hoopsConference',
      sport: p.sport,
      games,
      size,
      site,
      byes: Number(byes),
    },
    locked = p.busy || p.readOnly;
  return (
    <section className="panel">
      <div className="section-heading">
        <h3>{`${c.name} basketball`}</h3>
        <div className="section-heading-actions">
          <BallotButton
            world={p.world}
            action={rules}
            label="Save Basketball Rules"
            disabled={locked}
            onClick={() => p.run(rules)}
          />
        </div>
      </div>
      <div className="hoops-field">
        <span>Conference Games</span>
        <Stepper
          label="Conference games"
          value={games}
          min={Math.min(n - 1, 14)}
          max={Math.min(22, 2 * (n - 1))}
          disabled={locked}
          onChange={setGames}
        />
      </div>
      <div className="hoops-field">
        <span>Tournament Field</span>
        <Stepper
          label="Tournament field"
          value={size === 0 ? n : size}
          min={4}
          max={n}
          text={size === 0 || size >= n ? 'Everyone' : size + ' teams'}
          disabled={locked}
          onChange={(v) => setSize(v >= n ? 0 : v)}
        />
      </div>
      <Tabs
        label="Tournament site"
        level={2}
        value={site}
        onChange={setSite}
        items={[
          ['neutral', 'Neutral site'],
          ['rotating', 'Campus, neutral final'],
          ['campus', 'Higher seed hosts'],
        ]}
      />
      <Tabs
        label="Byes"
        level={2}
        value={byes}
        onChange={setByes}
        items={[
          ['0', 'Everyone starts together'],
          ['4', 'Top four skip to the quarterfinals'],
        ]}
      />
    </section>
  );
}
