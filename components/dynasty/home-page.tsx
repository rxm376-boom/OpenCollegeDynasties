'use client';
// Home: the to-do strip, this week's game, then quick views of the scores, poll, standings and news.

import { PageFrame } from './page-frame';
import { SchoolLogo } from './school-logo';
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { phaseTitle } from '../../lib/dynasty/divisions';
import * as E from '../../lib/dynasty/engine';

import * as HUB from '../../lib/dynasty/hub';
import {
  HubCard,
  HubNews,
  HubPoll,
  HubScoreboard,
  HubStandings,
  WeekPanel,
  MatchupHero,
  weekTasks,
} from './home-hub';

import { DraftRecap } from './roster-life';

import { PostseasonFeature, RankBadge } from './college-season';
import { PlayButton, heroCols, type PlayGame } from './play-live';
import { MomentBanner } from './champion-banner';
import * as PS from '../../lib/dynasty/postseason';
import * as PORTAL from '../../lib/dynasty/portal';
import * as CAL from '../../lib/dynasty/calendar';

import './dynasty.css';
import './theme.css';

import { AdvanceChecklist, CalendarAdvance } from './calendar';
import { Segmented } from './ui';

import * as MO from '../../lib/dynasty/moments';
import { CountUp } from './showcase';

import { schoolColors } from '../../lib/dynasty/school-colors';
import { type View } from './app-parts';

export function HomePage({
  world: w,
  busy,
  readOnly,
  run,
  nav,
  profile,
  openSeason,
  go,
  play,
  onField,
}: {
  play: PlayGame;
  /** Online leagues: the opponent is in this game online, waiting. */
  onField?: (id: string) => boolean;
  world: E.World;
  busy: boolean;
  readOnly: boolean;
  run: (a: E.Action) => Promise<void>;
  nav: (v: View) => void;
  profile: (n: string) => void;
  person: (p: E.Player) => void;
  openSeason: () => void;
  go: (destination: string, section?: string, sport?: CAL.Sport) => void;
}) {
  const standing = E.standings(w),
    row = standing.find((r) => r.team === w.user)!,
    ours = (g: E.Game) => g.home === w.user || g.away === w.user,
    // this week's game stays up with its final score until the week advances
    played = w.season.games.find((g) => g.winner && g.week === w.week && ours(g)),
    next =
      played ??
      w.season.games
        .filter((g) => !g.winner && g.week >= w.week && ours(g))
        .sort((a, b) => a.week - b.week)[0];
  const [target, setTarget] = useState<'next' | 'end' | 'event'>('next');
  const // the overall record counts title games, bowls and the playoff; standings are regular season
    overall = PS.record(w, w.user),
    opponent = next ? (next.home === w.user ? next.away : next.home) : '',
    oppColors = opponent ? schoolColors(opponent) : null,
    // Sim Game plays this game: on the calendar, through its day from wherever the calendar
    // stands (the preseason included), as basketball's does
    sim = () =>
      run(
        w.calendar && next
          ? CAL.throughGame(CAL.abs(w.year, CAL.footballWeek(next.week)), next.day ?? 5)
          : { type: 'advance', target: w.week + 1 },
      );
  const label =
    w.phase === 'regular'
      ? 'Advance week'
      : w.phase === 'early'
        ? 'Resolve early signing'
        : w.phase === 'championship'
          ? 'Finish championship week'
          : w.phase === 'playoff'
            ? 'Continue to offseason'
            : w.phase === 'departures'
              ? 'Process departures'
              : w.phase === 'transfers'
                ? 'Resolve transfer window'
                : w.phase === 'development'
                  ? 'Develop players'
                  : w.phase === 'final'
                    ? 'Resolve signing day'
                    : 'Start ' + (w.year + 1);
  const advance = () =>
    w.calendar
      ? run({ type: 'advance', until: target === 'event' ? 'event' : 'week' })
      : run({ type: 'advance', target: target === 'next' ? w.week + 1 : E.seasonWeeks(w) + 1 });
  const mark = (n: string) => <SchoolLogo name={n} size={22} />,
    tasks = weekTasks(w, go),
    top = HUB.topGames(w),
    poll = HUB.pollBoard(w),
    table = HUB.standingsSnapshot(w, row.confId),
    news = w.news
      .filter(
        (n) => (!n.conference || n.conference === row.confId) && (!n.school || n.school === w.user),
      )
      .slice(0, 4);
  // The record shows once: big beside the headline, unless the headline already says it.
  const headline = MO.headline(w),
    recordText = overall.wins + '–' + overall.losses;
  return (
    <>
      <PageFrame
        title="Home"
        // the year already reads in the dateline beside every screen
        detail={phaseTitle(w, E.phaseLabel)}
      />
      <div className="home-headline-band">
        <h2 className="home-headline">{headline}</h2>
        <div className="season-record">
          {overall.wins + overall.losses > 0 && !headline.includes(recordText) && (
            <strong>
              <CountUp value={overall.wins} />
              <span>–</span>
              <CountUp value={overall.losses} />
            </strong>
          )}
        </div>
      </div>
      <WeekPanel tasks={tasks}>
        {w.calendar ? (
          <CalendarAdvance world={w} busy={busy} readOnly={readOnly} run={run} />
        ) : (
          <>
            {w.phase !== 'regular' && (
              <div className="week-advance-note">
                <b>{phaseTitle(w, E.phaseLabel)}</b>
                {w.phase === 'playoff' && !E.bracket(w).champion ? (
                  <span>Simulate the remaining playoff rounds to continue.</span>
                ) : (
                  <AdvanceChecklist world={w} />
                )}
              </div>
            )}
            <div className="week-advance-actions">
              {w.phase === 'regular' && (
                <Segmented
                  label="How far to advance"
                  value={target}
                  onChange={setTarget}
                  options={[
                    ['next', 'One Week'],
                    ['end', 'Season End'],
                  ]}
                />
              )}
              <button
                className="primary"
                disabled={busy || readOnly || (w.phase === 'playoff' && !E.bracket(w).champion)}
                onClick={advance}
              >
                {label}
                <ArrowRight size={17} />
              </button>
            </div>
          </>
        )}
      </WeekPanel>
      <div className="home-grid">
        <div className="home-now">
          <section
            className={'feature-panel' + (w.phase === 'regular' && next ? '' : ' no-opponent')}
            style={
              oppColors && w.phase === 'regular'
                ? ({
                    '--team-primary': oppColors.primary,
                    '--team-ink': oppColors.ink,
                  } as React.CSSProperties)
                : undefined
            }
          >
            <div className="section-label">
              {w.phase !== 'regular'
                ? phaseTitle(w, E.phaseLabel).toUpperCase()
                : played
                  ? played.winner === w.user
                    ? 'FINAL · WIN'
                    : 'FINAL · LOSS'
                  : ''}
              <div className="section-label-actions">
                <span>
                  {w.phase === 'regular'
                    ? 'WEEK ' +
                      (next?.week ?? w.week) +
                      // on the calendar the game names its date, so it reads against the others
                      (w.calendar
                        ? ' · ' +
                          CAL.shortDate(
                            next
                              ? CAL.gameDate(w.year, next)
                              : CAL.weekDay(w.year, CAL.footballWeek(w.week)),
                          ).toUpperCase()
                        : '')
                    : w.year}
                </span>
                {w.phase === 'regular' && next && (
                  <button className="small" onClick={openSeason}>
                    Full Season Schedule
                  </button>
                )}
              </div>
            </div>
            {w.phase === 'regular' && next ? (
              <>
                <MatchupHero
                  school={w.user}
                  opponent={opponent}
                  home={next.home === w.user}
                  score={
                    played
                      ? played.home === w.user
                        ? [played.homeScore ?? 0, played.awayScore ?? 0]
                        : [played.awayScore ?? 0, played.homeScore ?? 0]
                      : undefined
                  }
                  rank={(t) => <RankBadge world={w} team={t} />}
                  open={profile}
                />
                {!played && !w.commissioner && next.week === w.week && (
                  <div className={'home-hero-actions' + heroCols(w.league ? 1 : 2)}>
                    <PlayButton id={next.id} play={play} busy={busy || readOnly} arrow />
                    {!w.league && (
                      <button disabled={busy || readOnly} onClick={sim}>
                        Sim game
                      </button>
                    )}
                  </div>
                )}
                {w.league && !played && next.week === w.week && (
                  <p className="fine-print light">
                    {w.league.humans.includes(opponent)
                      ? onField?.(next.id)
                        ? opponent + ' is on the field, waiting for you.'
                        : 'Play it live together, or both game plans decide it when the week advances.'
                      : 'Play it now, or your game plan plays it when the week advances.'}
                  </p>
                )}
              </>
            ) : ['championship', 'playoff'].includes(w.phase) ? (
              <PostseasonFeature
                world={w}
                run={run}
                play={play}
                busy={busy}
                readOnly={readOnly}
                open={() => nav('world')}
              />
            ) : (
              <MomentBanner
                card={{
                  art:
                    w.phase === 'early' || w.phase === 'final'
                      ? 'sign'
                      : w.phase === 'transfers' || w.phase === 'departures'
                        ? 'portal'
                        : w.phase === 'development'
                          ? 'barbell'
                          : w.phase === 'review'
                            ? 'clipboard'
                            : 'climb',
                  school: w.user,
                  title: phaseTitle(w, E.phaseLabel),
                  ...momentCount(w),
                  mine: true,
                }}
              >
                <button
                  onClick={() =>
                    nav(
                      ['early', 'transfers', 'final'].includes(w.phase)
                        ? 'recruiting'
                        : w.phase === 'playoff'
                          ? 'world'
                          : 'team',
                    )
                  }
                >
                  {`Open ${
                    ['early', 'transfers', 'final'].includes(w.phase)
                      ? 'recruiting'
                      : w.phase === 'playoff'
                        ? 'World'
                        : 'team'
                  } `}
                  <ArrowRight size={16} />
                </button>
              </MomentBanner>
            )}
          </section>
        </div>
      </div>
      <div className="hub-grid">
        {top && (
          <HubCard
            title="Top games"
            eyebrow={top.label}
            link={{ label: 'Schedule', onClick: openSeason }}
          >
            <HubScoreboard games={top.games} mark={mark} />
          </HubCard>
        )}
        <HubCard
          title="Rankings"
          eyebrow={poll.label + ' media poll'}
          link={{ label: 'All rankings', onClick: () => go('world', 'rankings') }}
        >
          <HubPoll rows={poll.rows} extra={poll.extra} mark={mark} mine={[w.user]} />
        </HubCard>
        {table && (
          <HubCard
            title={table.name}
            eyebrow="Conference standings"
            link={{ label: 'Standings', onClick: () => go('world', 'standings') }}
          >
            <HubStandings rows={table.rows} mark={mark} />
          </HubCard>
        )}
        {news.length > 0 && (
          <HubCard title="News" eyebrow="Headlines">
            <HubNews
              items={news.map((n) => ({
                key: n.id,
                title: n.title,
                detail: n.detail,
                school: n.school,
              }))}
              schools={w.schools.map((x) => x.name)}
              home={w.user}
            />
          </HubCard>
        )}
        <DraftRecap world={w} open={() => go('team', 'draft')} />
      </div>
    </>
  );
}

/** The one number that matters for an offseason moment, or none: never the season record. */
function momentCount(w: E.World): { badge?: string; badgeLabel?: string } {
  const n =
    w.phase === 'early' || w.phase === 'final'
      ? ([E.commitments(w).length, 'committed'] as const)
      : w.phase === 'departures'
        ? ([PORTAL.portalWatch(w).length, 'at risk'] as const)
        : w.phase === 'transfers'
          ? ([w.transfers.filter((r) => r.status === 'open').length, 'in the portal'] as const)
          : null;
  return n && n[0] !== 0 ? { badge: String(n[0]), badgeLabel: n[1] } : {};
}
