'use client';
import { SchoolCell, useSort } from './dense-table';
import { Select, Facts } from './ui';
import { SchoolLogo, SchoolName } from './school-logo';
import { Tabs } from './tabs';
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import { playoffRoundOf, footballChampion, type MomentCard } from '../../lib/dynasty/moments';
import { ChampionBanner, MomentBanner } from './champion-banner';
import * as PS from '../../lib/dynasty/postseason';
import * as SEL from '../../lib/dynasty/selection';
import { CommitteeBallot } from './committee-ballot';
import * as FCS from '../../lib/dynasty/fcs';
import * as COMM from '../../lib/dynasty/commissioner';
import { isFcs } from '../../lib/dynasty/divisions';
import C from '../../lib/dynasty/competition';
import { simBracketTo } from './bracket-board';
import { openBracketStage } from './bracket-stage';
import { PollBadge } from './home-hub';
import { PlayButton, heroCols, type PlayGame } from './play-live';

/** "No. 7" when the school is in the latest media poll. */
export function RankBadge({ world, team }: { world: E.World; team: string }) {
  const fcs = !!world.fcs && isFcs(world, team),
    at = (fcs ? FCS.latestPoll(world) : PS.latestPoll(world)).teams.indexOf(team);
  return (
    <PollBadge
      rank={at >= 0 ? at + 1 : undefined}
      poll={fcs ? 'FCS poll' : 'Media poll'}
      division={fcs ? 'FCS' : undefined}
    />
  );
}

const recordText = (w: E.World, team: string) => {
  const r = PS.record(w, team);
  return r.wins + '–' + r.losses;
};

function PollTable({
  world: w,
  poll,
  previous,
  profile,
}: {
  world: E.World;
  poll: PS.Poll;
  previous?: PS.Poll;
  profile: (n: string) => void;
}) {
  const rows = poll.teams.map((t, i) => {
      const before = previous ? previous.teams.indexOf(t) : -2,
        r = PS.record(w, t);
      return { t, i, before, move: before >= 0 ? before - i : 0, wins: r.wins - r.losses };
    }),
    { rows: sorted, head } = useSort(
      rows,
      {
        rank: (r) => r.i,
        name: (r) => r.t,
        record: (r) => r.wins,
        points: (r) => poll.points[r.i],
        last: (r) => (r.before < 0 ? -99 : r.move),
      },
      { asc: ['rank'] },
    );
  return (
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
          {sorted.map(({ t, i, before, move }) => (
            <tr key={t} className={t === w.user ? 'own-row' : ''}>
              <td className="num">{i + 1}</td>
              <td>
                <button className="name-link" onClick={() => profile(t)}>
                  <SchoolCell name={t} />
                </button>
              </td>
              <td className="num">{recordText(w, t)}</td>
              <td className="num">
                {poll.points[i]}
                {poll.first[i] ? <small>{` (${poll.first[i]})`}</small> : null}
              </td>
              <td className={'num col-wide' + (move > 0 ? ' up' : move < 0 ? ' down' : '')}>
                {before === -2
                  ? '—'
                  : before < 0
                    ? 'NR'
                    : move
                      ? (move > 0 ? '▲' : '▼') + Math.abs(move)
                      : '–'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AwardCard({ award, profile }: { award: PS.Award; profile: (n: string) => void }) {
  return (
    <article className="panel award-card">
      <p className="eyebrow">{award.name.toUpperCase()}</p>
      <h3>{award.winner.name}</h3>
      <p>
        {award.winner.position ? award.winner.position + ' · ' : ''}
        <button className="name-link inline" onClick={() => profile(award.winner.school)}>
          <SchoolName name={award.winner.school} />
        </button>
      </p>
      <p className="fine-print">{award.winner.detail}</p>
      {award.finalists.length > 1 && (
        <ol className="finalists">
          {award.finalists.map((f) => (
            <li key={(f.id || f.name) + f.school}>
              {`${f.name} · `}
              <SchoolName name={f.school} />
              {f.points !== undefined && (
                <small>
                  {` ${f.points.toLocaleString('en-US')} pts${f.first ? ' · ' + f.first + ' first' : ''}`}
                </small>
              )}
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

export function AllAmericaTable({ team }: { team: PS.AllAmerican[] }) {
  return (
    <div className="table-wrap dense-table">
      {/* fixed order: award teams in position order */}
      <table>
        <thead>
          <tr>
            <th>Pos</th>
            <th>Player</th>
            <th>School</th>
          </tr>
        </thead>
        <tbody>
          {team.map(([id, name, position, school]) => (
            <tr key={id + position}>
              <td>{position}</td>
              <td>{name}</td>
              <td>
                <SchoolCell name={school} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RACES: [string, string][] = [
  ['poy', 'Player of the Year'],
  ['qb', 'Quarterback'],
  ['rb', 'Running back'],
  ['wr', 'Receiver'],
  ['te', 'Tight end'],
  ['def', 'Defense'],
  ['dl', 'Defensive line'],
  ['lb', 'Linebacker'],
  ['db', 'Defensive back'],
  ['fr', 'Freshman'],
  ['ret', 'Return specialist'],
];

export default function RankingsCenter({
  world: w,
  profile,
  run,
  disabled = true,
}: {
  world: E.World;
  profile: (n: string) => void;
  run?: (a: E.Action) => unknown;
  disabled?: boolean;
}) {
  const seat = !!SEL.voterOf(w);
  const rk = PS.rankingsOf(w),
    polls = rk?.polls.length ? rk.polls : [PS.preseasonPoll(w)],
    committee = rk?.committee || [],
    ps = PS.postseasonOf(w),
    [view, setView] = useState(seat && SEL.ballotDue(w) ? 'ballot' : 'poll'),
    [pollAt, setPollAt] = useState(-1),
    [fcsAt, setFcsAt] = useState(-1),
    fcsSeason = FCS.fcsSeason(w),
    fcsPolls = fcsSeason?.polls.length ? fcsSeason.polls : w.fcs ? [FCS.latestPoll(w)] : [],
    fi = fcsAt < 0 || fcsAt >= fcsPolls.length ? fcsPolls.length - 1 : fcsAt,
    [committeeAt, setCommitteeAt] = useState(-1),
    [race, setRace] = useState('poy'),
    pi = pollAt < 0 || pollAt >= polls.length ? polls.length - 1 : pollAt,
    ci = committeeAt < 0 || committeeAt >= committee.length ? committee.length - 1 : committeeAt,
    start = PS.committeeStart(w);
  return (
    <div className="rankings-center">
      <Tabs
        level={2}
        label="Rankings"
        value={view}
        onChange={setView}
        items={[
          ['poll', 'Media poll'],
          ['committee', 'Committee rankings'],
          ...(seat && run ? [['ballot', 'Your ballot'] as [string, string]] : []),
          ['awards', ps?.awards.length ? 'Awards' : 'Award races'],
          ...(w.fcs ? [['fcs', 'FCS poll'] as [string, string]] : []),
        ]}
      />
      {view === 'ballot' && run && (
        <CommitteeBallot key={SEL.ballotWeek(w)} world={w} run={run} disabled={disabled} />
      )}
      {view === 'fcs' && fcsPolls.length > 0 && (
        <>
          <div className="filter-bar">
            <Select
              aria-label="FCS poll week"
              value={fi}
              onChange={(e) => setFcsAt(Number(e.target.value))}
            >
              {fcsPolls.map((p, i) => (
                <option key={p.label + i} value={i}>
                  {p.label}
                </option>
              ))}
            </Select>
            <span className="fine-print">
              The FCS media poll. The FCS committee seeds its 24-team playoff after the regular
              season.
            </span>
          </div>
          <PollTable world={w} poll={fcsPolls[fi]} previous={fcsPolls[fi - 1]} profile={profile} />
          {!!fcsSeason?.awards.length && (
            <div className="award-grid">
              {fcsSeason.awards.map((a) => (
                <AwardCard key={a.id} award={a} profile={profile} />
              ))}
            </div>
          )}
        </>
      )}
      {view === 'poll' && (
        <>
          <div className="filter-bar">
            <Select
              aria-label="Poll week"
              value={pi}
              onChange={(e) => setPollAt(Number(e.target.value))}
            >
              {polls.map((p, i) => (
                <option key={p.label + i} value={i}>
                  {p.label}
                </option>
              ))}
            </Select>
          </div>
          <PollTable world={w} poll={polls[pi]} previous={polls[pi - 1]} profile={profile} />
        </>
      )}
      {view === 'committee' &&
        (committee.length ? (
          <>
            <div className="filter-bar">
              <Select
                aria-label="Committee week"
                value={ci}
                onChange={(e) => setCommitteeAt(Number(e.target.value))}
              >
                {committee.map((p, i) => (
                  <option key={p.label + i} value={i}>
                    {p.label === 'Final' ? 'Final · selection day' : p.label}
                  </option>
                ))}
              </Select>
              <span className="fine-print">
                Seeds the playoff. Rewards record, schedule strength and wins over ranked teams,
                with no preseason bias.
              </span>
            </div>
            <PollTable
              world={w}
              poll={committee[ci]}
              previous={committee[ci - 1]}
              profile={profile}
            />
          </>
        ) : (
          <>
            <p className="info-note">{`The selection committee publishes its first ranking after week ${start}. This is how it would rank teams today.`}</p>
            <PollTable
              world={w}
              poll={PS.committeePoll(w, 'Projection', w.week)}
              profile={profile}
            />
          </>
        ))}
      {view === 'awards' &&
        (ps?.awards.length ? (
          <>
            <div className="award-grid">
              {ps.awards.map((a) => (
                <AwardCard key={a.id} award={a} profile={profile} />
              ))}
            </div>
            <h2 className="section-title">All-America first team</h2>
            <AllAmericaTable team={ps.allAmerica} />
          </>
        ) : (
          <>
            <div className="filter-bar">
              <Select
                aria-label="Award race"
                value={race}
                onChange={(e) => setRace(e.target.value)}
              >
                {RACES.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
              <span className="fine-print">Awards are announced after championship week.</span>
            </div>
            <ol className="award-race">
              {PS.awardRace(w, race, 8).map((c) => (
                <li key={c.id}>
                  <b>{c.name}</b>
                  <Facts
                    items={[
                      c.position,
                      <button
                        key="school"
                        className="name-link inline"
                        onClick={() => profile(c.school)}
                      >
                        <SchoolName name={c.school} />
                      </button>,
                    ]}
                  />
                  <small>{c.detail}</small>
                </li>
              ))}
            </ol>
          </>
        ))}
    </div>
  );
}

/** Title games or bowls as game cards, with live play and box scores. */
export function PostseasonGames({
  world: w,
  games,
  play,
  box,
  busy,
  readOnly,
}: {
  world: E.World;
  games: PS.PostGame[];
  play: PlayGame;
  box: (id: string) => void;
  busy: boolean;
  readOnly: boolean;
}) {
  const active = (g: PS.PostGame) => w.phase === (g.kind === 'bowl' ? 'playoff' : 'championship'),
    ranks = PS.rankMap(w);
  return (
    <div className="bracket-games">
      {games.map((g) => {
        // A commissioner watches every game; no school is theirs to play.
        const mine = !w.commissioner && [g.home, g.away].includes(w.user);
        return (
          <article className={'panel native-playoff-game' + (mine ? ' user-game' : '')} key={g.id}>
            <Facts
              items={[
                g.name.toUpperCase(),
                g.site,
                !!g.payout && { label: 'Each', value: E.money(g.payout) },
              ]}
            />
            {[g.home, g.away].map((n) => (
              <div className={'bracket-team ' + (g.winner === n ? 'winner' : '')} key={n}>
                <span>{ranks.get(n) || ''}</span>
                <SchoolLogo name={n} size={30} />
                <b>{n}</b>
                <em>{g.winner ? (n === g.home ? g.homeScore : g.awayScore) : recordText(w, n)}</em>
              </div>
            ))}
            {mine && !g.winner && !readOnly && active(g) && (
              <PlayButton id={g.id} play={play} busy={busy} />
            )}
            {w.statistics?.boxes[g.id] && (
              <button className="text-link" onClick={() => box(g.id)}>
                Box score
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
}

/** Home page card for championship week and the postseason. */
export function PostseasonFeature({
  world: w,
  play,
  run,
  open,
  busy,
  readOnly,
}: {
  world: E.World;
  play: PlayGame;
  run?: (a: E.Action) => Promise<void>;
  open: () => void;
  busy: boolean;
  readOnly: boolean;
}) {
  // A commissioner has no school of their own, so nothing here is theirs to play.
  const game = w.commissioner
      ? undefined
      : w.phase === 'championship'
        ? PS.userTitleGame(w)
        : PS.userBowl(w),
    seed = w.commissioner ? -1 : w.field.indexOf(w.user),
    size = w.field.length || PS.playoffSize(w),
    b = E.bracket(w),
    // the user's next playoff game, once both teams are known
    pg =
      w.phase === 'playoff' && seed >= 0
        ? b.rounds
            .flat()
            .find((g) => !g.bye && !g.winner && g.a && g.b && [g.a, g.b].includes(w.user))
        : undefined,
    pgOther = pg ? (pg.a === w.user ? pg.b! : pg.a!) : '',
    alive =
      seed >= 0 &&
      !b.rounds.flat().some((g) => g.winner && [g.a, g.b].includes(w.user) && g.winner !== w.user);
  // the season's champion: the user's own division, the whole map for a commissioner
  const fcsUser = !w.commissioner && isFcs(w, w.user),
    champ = !pg && !game ? footballChampion(w, fcsUser) : null;
  if (champ) {
    const members = w.commissioner
        ? w.conferences.find((c) => c.id === w.commissioner!.conference)?.teams || []
        : [w.user],
      mine = members.includes(champ.school);
    return (
      <ChampionBanner
        card={champ}
        mine={mine}
        ribbon={w.commissioner ? 'A title for your conference' : undefined}
      >
        <button onClick={() => openBracketStage(fcsUser ? 'fcs' : 'fbs')}>
          Full-Screen Bracket
        </button>
        <button onClick={open}>
          Open bowls & playoff <ArrowRight size={16} />
        </button>
      </ChampionBanner>
    );
  }
  const fcs = !w.commissioner && !game && fcsUser ? fcsMoment(w) : null;
  if (fcs)
    return (
      <MomentBanner card={fcs.card}>
        {fcs.next && !readOnly && (
          <div className="home-hero-actions single">
            <PlayButton id={fcs.next} play={play} busy={busy} arrow />
          </div>
        )}
        <button onClick={() => openBracketStage('fcs')}>Full-Screen Bracket</button>
        <button onClick={open}>
          Open bowls & playoff <ArrowRight size={16} />
        </button>
      </MomentBanner>
    );
  // the round being played and the next one, so a sim plays the calendar through to it
  const openRound = b.rounds.findIndex((r) => r.some((g) => !g.bye && !g.winner)),
    names: string[] = C.roundNames(size),
    simNext = (from: number) => {
      const to = from + 1 < b.rounds.length ? from + 1 : ('champion' as const);
      return simBracketTo(w, run!, 'fbs', to, to === 'champion' ? 'Champion Crowned' : names[to]);
    };
  const card = postseasonMoment(w, { game, pg, pgOther, seed, size, alive });
  return (
    <MomentBanner card={card}>
      {pg && !readOnly && (
        <div className={'home-hero-actions' + heroCols(run && !w.league ? 2 : 1)}>
          <PlayButton id={'playoff:' + pg.id} play={play} busy={busy} arrow />
          {run && !w.league && (
            <button
              disabled={busy}
              onClick={() => simNext(Number(pg.id.slice(1, pg.id.indexOf('g'))))}
            >
              Sim game
            </button>
          )}
        </div>
      )}
      {game && !game.winner && !readOnly && (
        <div className="home-hero-actions single">
          <PlayButton id={game.id} play={play} busy={busy} arrow />
        </div>
      )}
      {!pg && w.phase === 'playoff' && !b.champion && run && !readOnly && !w.league && (
        <div className="home-hero-actions single">
          <button disabled={busy} onClick={() => simNext(openRound)}>
            Sim next round
          </button>
        </div>
      )}
      {w.field.length > 0 && w.phase === 'playoff' && (
        <button onClick={() => openBracketStage('fbs')}>Full-Screen Bracket</button>
      )}
      <button onClick={open}>
        {`Open ${w.phase === 'championship' ? 'championship week' : 'bowls & playoff'} `}
        <ArrowRight size={16} />
      </button>
    </MomentBanner>
  );
}

/** An FCS school's own playoff run on Home: its next game and round, or where it went out.
 * `next` is the game to play now, when it is this week's. */
function fcsMoment(w: E.World): { card: MomentCard; next?: string } | null {
  const field = w.fcs?.year === w.year ? w.fcs.field : [],
    seed = field.indexOf(w.user);
  if (seed < 0) return null;
  const b = FCS.bracket(w),
    games = b.rounds.flat().filter((g) => !g.bye && g.a && g.b && [g.a, g.b].includes(w.user)),
    next = games.find((g) => !g.winner),
    lost = games.find((g) => g.winner && g.winner !== w.user),
    base: MomentCard = {
      art: 'bracket-football',
      mark: String(seed + 1),
      school: w.user,
      title: `${field.length}-team FCS playoff`,
      badge: `No. ${seed + 1}`,
      badgeLabel: 'seed',
      mine: true,
    };
  if (next) {
    const other = next.a === w.user ? next.b! : next.a!,
      open = FCS.openRound(w),
      now =
        b.rounds[open]?.some((g) => g.id === next.id) &&
        ['championship', 'playoff'].includes(w.phase);
    return {
      card: {
        ...base,
        eyebrow: `${field.length}-team FCS playoff`,
        title: playoffRoundOf(w, next.id, true),
        versus: other,
        versusLine: `No. ${field.indexOf(other) + 1} seed`,
      },
      ...(now ? { next: FCS.gameId(next.id) } : {}),
    };
  }
  if (lost)
    return {
      card: {
        ...base,
        line:
          (b.rounds[b.rounds.length - 1].some((g) => g.id === lost.id)
            ? 'FCS runner-up'
            : `Out in the ${playoffRoundOf(w, lost.id, true).toLowerCase()}`) + ` · ${lost.winner}`,
      },
    };
  return { card: base };
}

/** A final from one school's side: its points, then the opponent's. */
const sides = (g: PS.PostGame, t: string): [number, number] =>
  g.home === t ? [g.homeScore ?? 0, g.awayScore ?? 0] : [g.awayScore ?? 0, g.homeScore ?? 0];
/** Championship week and the bowls and playoff as a Home moment: the matchup, the seed, the
 * result. A commissioner sees their conference's. */
export function postseasonMoment(
  w: E.World,
  {
    game,
    pg,
    pgOther,
    seed,
    size,
    alive,
  }: {
    game?: PS.PostGame;
    pg?: ReturnType<typeof E.bracket>['rounds'][number][number];
    pgOther: string;
    seed: number;
    size: number;
    alive: boolean;
  },
): MomentCard {
  const rank = (t: string) => w.field.indexOf(t) + 1;
  if (pg)
    return {
      art: 'bracket-football',
      mark: String(seed + 1),
      school: w.user,
      eyebrow: `${size}-team playoff`,
      title: playoffRoundOf(w, pg.id),
      badge: `No. ${seed + 1}`,
      badgeLabel: 'seed',
      versus: pgOther,
      versusLine: `No. ${rank(pgOther)} seed`,
      mine: true,
    };
  if (game) {
    const other = game.home === w.user ? game.away : game.home,
      title = game.kind === 'championship',
      won = game.winner === w.user;
    return {
      art: title ? 'cup' : 'bowl',
      school: w.user,
      eyebrow: title ? 'Conference championship' : 'Bowl game',
      title: game.name,
      ...(game.winner
        ? { versus: other, scores: sides(game, w.user) }
        : { versus: other, versusLine: recordText(w, other), line: game.site }),
      mine: true,
      ...(won
        ? { ribbon: title ? 'Conference champions' : 'Bowl champions', celebrate: true }
        : {}),
    };
  }
  const office = w.commissioner
    ? w.conferences.find((c) => c.id === w.commissioner!.conference)
    : undefined;
  if (office) {
    const tg = PS.postseasonOf(w)?.titleGames.find((g) => office.teams.includes(g.home));
    if (w.phase === 'championship' && tg)
      return {
        art: 'cup',
        school: tg.winner ?? tg.home,
        eyebrow: office.name,
        title: tg.name,
        ...(tg.winner
          ? {
              versus: tg.winner === tg.home ? tg.away : tg.home,
              scores: sides(tg, tg.winner),
            }
          : { versus: tg.away, line: tg.site }),
        mine: true,
        ...(tg.winner ? { ribbon: 'Conference champions', celebrate: true } : {}),
      };
    const ins = COMM.playoffMembers(w, office);
    return {
      art: w.phase === 'championship' ? 'cup' : 'bracket-football',
      mark: String(ins.length),
      school: ins[0] ?? office.teams[0],
      eyebrow: office.name,
      title: w.phase === 'championship' ? 'Championship week' : `${size}-team playoff`,
      ...(w.phase === 'playoff' ? { badge: String(ins.length), badgeLabel: 'in the playoff' } : {}),
      mine: true,
    };
  }
  if (seed >= 0) {
    const rounds = E.bracket(w).rounds,
      lost = rounds
        .flat()
        .find((g) => g.winner && [g.a, g.b].includes(w.user) && g.winner !== w.user);
    return {
      art: 'bracket-football',
      mark: String(seed + 1),
      school: w.user,
      title: `${size}-team playoff`,
      badge: `No. ${seed + 1}`,
      badgeLabel: 'seed',
      ...(alive
        ? {}
        : lost
          ? {
              line:
                (rounds[rounds.length - 1].some((g) => g.id === lost.id)
                  ? 'National runner-up'
                  : `Out in the ${playoffRoundOf(w, lost.id).toLowerCase()}`) + ` · ${lost.winner}`,
            }
          : {}),
      mine: true,
    };
  }
  if (w.phase === 'playoff' && !w.commissioner && isFcs(w, w.user)) {
    const fcsSeed = FCS.fcsSeason(w)?.field.indexOf(w.user) ?? -1;
    return {
      art: 'bracket-football',
      school: w.user,
      title: 'FCS Playoffs',
      ...(fcsSeed >= 0
        ? { badge: `No. ${fcsSeed + 1}`, badgeLabel: 'seed' }
        : { badge: recordText(w, w.user), badgeLabel: 'record' }),
    };
  }
  if (w.phase === 'playoff' && w.field.length) {
    const r = E.bracket(w).rounds.findIndex((x) => x.some((g) => !g.bye && !g.winner));
    return {
      art: 'bracket-football',
      school: w.user,
      eyebrow: `${size}-team National Playoff`,
      title: r >= 0 ? C.roundNames(size)[r] : 'National Championship',
      badge: String(size),
      badgeLabel: 'playoff teams',
    };
  }
  return {
    art: w.phase === 'championship' ? 'cup' : 'bracket-football',
    school: w.user,
    title: w.phase === 'championship' ? 'Championship week' : 'Bowl Season',
    ...(w.phase === 'playoff'
      ? { badge: String(size), badgeLabel: 'playoff teams' }
      : { badge: recordText(w, w.user), badgeLabel: 'record' }),
  };
}
