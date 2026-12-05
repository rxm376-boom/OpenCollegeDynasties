'use client';
// The game's presentation layer: the Saturday recap after a sim step, full-screen moments for
// trophies, titles and selection day, the season in review, the trophy case and the first-run
// welcome. School colors arrive as --school-* custom properties (see schoolStyle).
import { SportIcon } from './sport-icon';
import { SchoolLogo, SchoolName } from './school-logo';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowRight, Check, Trophy, X } from 'lucide-react';
import { MomentDrawing, type MomentArt } from './champion-banner';
import { Pips, Segmented } from './ui';
import {
  GraphicActions,
  GraphicBadges,
  GraphicEyebrow,
  GraphicHeroStat,
  GraphicLine,
  GraphicList,
  GraphicStage,
  GraphicTitle,
} from './graphic';
import * as E from '../../lib/dynasty/engine';
import * as M from '../../lib/dynasty/moments';
import * as CAL from '../../lib/dynasty/calendar';
import {
  accentOn,
  contrast,
  PAGE,
  SURFACE,
  readableInk,
  schoolColors,
  stageOn,
} from '../../lib/dynasty/school-colors';
import { gameSound } from '../../lib/dynasty/sound';
import type { HoopsRecap, SelectionReveal, RevealEntry } from '../../lib/dynasty/hoops/moments';
import type { HSport } from '../../lib/dynasty/hoops/types';

import {
  commissionerIdentity,
  conferenceColor,
  type ConferenceIdentity,
} from '../../lib/dynasty/alignment';
import { ConferenceLogo } from './alignment-board';
import * as COMM from '../../lib/dynasty/commissioner';
import { BracketStage } from './bracket-stage';
import { CampusPicture } from './venue-board';
import { campusSpec, shotFor } from './campus/from-world';
import './styles/showcase.css';

/** Light text on school colors gets a soft shadow; dark text needs none. */
const halo = (ink: string) => (contrast(ink, '#000000') > 10 ? 'var(--text-halo)' : 'none');

/** The school's accent and the text that reads on it. */
function accents(c: { primary: string; secondary: string }) {
  const stage = stageOn(c.primary),
    accent = accentOn(c, [PAGE, SURFACE, stage]);
  return {
    '--school-stage': stage,
    '--school-accent': accent,
    '--school-accent-ink': readableInk(accent),
  };
}
/** A school's colors as the custom properties every themed surface reads. */
export function schoolStyle(name: string | null | undefined): CSSProperties {
  if (!name) return {};
  const c = schoolColors(name);
  return {
    '--school-primary': c.primary,
    '--school-secondary': c.secondary,
    '--school-ink': c.ink,
    '--school-halo': halo(c.ink),
    ...accents(c),
  } as CSSProperties;
}

/** Use the office's own hue for accents on both themes, including when it needs a lighter tint. */
export function conferenceStyle(c: ConferenceIdentity | undefined): CSSProperties {
  if (!c) return {};
  const primary = conferenceColor(c),
    ink = readableInk(primary);
  return {
    '--school-primary': primary,
    '--school-secondary': ink,
    '--school-ink': ink,
    '--school-halo': halo(ink),
    ...accents({ primary, secondary: primary }),
  } as CSSProperties;
}

const reduced = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * A number that counts up from where it was (or `from` on first show) to where it is now. The
 * count is a CSS animation of the number itself, timed by the clock, never by animation frames,
 * so whatever moment the screen is seen at shows the count for that moment and it always lands
 * on the real value, even when the page draws no frames for a while. The real value is in the
 * page from the first render for anything that reads it.
 */
export function CountUp({ value, from }: { value: number; from?: number }) {
  const [run, setRun] = useState({ from: from ?? value, to: value });
  // a new value counts from the last one, as a new run
  if (run.to !== value) setRun({ from: run.to, to: value });
  return (
    <span
      className="count-up"
      key={run.from + ':' + run.to}
      style={
        { '--count-from': Math.round(run.from), '--count-to': Math.round(run.to) } as CSSProperties
      }
    >
      <span className="sr-only">{Math.round(value).toLocaleString()}</span>
    </span>
  );
}

/** Falling paper in the school's colors, for titles and trophies. */
function Confetti({ school, loud }: { school: string; loud?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || reduced()) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const c = schoolColors(school),
      // paper in the school's colors with white and gold through it, so it shows on its own color
      palette = [c.secondary, c.ink, '#ffffff', '#d9b44a', c.secondary, '#ffffff'],
      dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = () => {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
    };
    size();
    const bits = Array.from({ length: loud ? 320 : 200 }, () => ({
      x: Math.random() * canvas.width,
      y: -Math.random() * canvas.height,
      w: (8 + Math.random() * 12) * dpr,
      h: (5 + Math.random() * 8) * dpr,
      vy: (1.5 + Math.random() * 2.5) * dpr,
      vx: (Math.random() - 0.5) * 1.2 * dpr,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.2,
      color: palette[Math.floor(Math.random() * palette.length)],
    }));
    let raf = 0,
      frames = 0;
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const b of bits) {
        b.x += b.vx + Math.sin((frames + b.y) / 40) * 0.4;
        b.y += b.vy;
        b.r += b.vr;
        if (b.y > canvas.height && frames < 360) b.y = -10;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.r);
        ctx.fillStyle = b.color;
        ctx.fillRect(-b.w / 2, -b.h / 2, b.w, Math.abs(Math.cos(b.r)) * b.h + 1);
        ctx.restore();
      }
      frames++;
      if (frames < 620) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', size);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', size);
    };
  }, [school, loud]);
  return <canvas className="confetti" ref={ref} aria-hidden="true" />;
}

const KIND_CUE: Record<M.MomentKind, Parameters<typeof gameSound.play>[0]> = {
  rivalry: 'trophy',
  conference: 'trophy',
  selection: 'reveal',
  'bowl-invite': 'reveal',
  bowl: 'trophy',
  playoff: 'win',
  champion: 'champion',
  awards: 'reveal',
  milestone: 'confirm',
  season: 'reveal',
  changes: 'reveal',
  vote: 'reveal',
};
const CONFETTI = new Set<M.MomentKind>(['rivalry', 'conference', 'bowl', 'champion']);

export type Show = {
  /** The step's recaps, a week at a time: each week's football recap with its basketball games,
   * or a basketball week alone. */
  weeks: M.StepRecap[];
  /** Signing deadlines the step decided, played after the recap. */
  signings: E.SigningReport[];
  moments: M.Moment[];
  review: M.SeasonReview | null;
  /** The world from before a signing deadline the show reveals, kept on the screens behind it. */
  behind?: E.World;
};

/** Plays the recap, then each moment, then hands control back. */
export function Showcase({
  show,
  world,
  user,
  done,
  box,
  viewClass,
}: {
  show: Show;
  world: E.World;
  user: string;
  done: () => void;
  box: (id: string) => void;
  viewClass: (r: E.SigningReport) => void;
}) {
  // One recap per week, every sport in it: a school's basketball results ride along with its
  // football week, and a commissioner's basketball weeks sit under the office's football week.
  const steps = [
    ...show.weeks.map((_, i) => 'w' + i),
    ...show.signings.map((_, i) => 's' + i),
    ...show.moments.map((_, i) => 'm' + i),
  ];
  const [at, setAt] = useState(0);
  const step = steps[at];
  const next = () => (at + 1 < steps.length ? setAt(at + 1) : done());
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [done]);
  if (!step) return null;
  const week = step[0] === 'w' ? show.weeks[Number(step.slice(1))] : undefined;
  if (week?.recap?.office)
    return (
      <OfficeRecap
        key={step}
        recap={week.recap}
        office={week.recap.office}
        conference={COMM.managed(world)}
        next={next}
        hoops={week.hoops}
        box={(id) => {
          done();
          box(id);
        }}
      />
    );
  if (step[0] === 's') {
    const r = show.signings[Number(step.slice(1))];
    return (
      <SigningDay
        key={r.id}
        report={r}
        close={next}
        viewClass={() => {
          done();
          viewClass(r);
        }}
      />
    );
  }
  if (week && !week.recap) return <BasketballRecap key={step} recaps={week.hoops} next={next} />;
  if (week?.recap)
    return (
      <WeekRecap
        key={step}
        recap={week.recap}
        user={user}
        next={next}
        hoops={week.hoops}
        box={(id) => {
          done();
          box(id);
        }}
      />
    );
  const m = show.moments[Number(step.slice(1))];
  if (m.bracket)
    return (
      <BracketStage
        key={m.id}
        world={world}
        which={m.bracket}
        moment={m}
        done={next}
        skip={done}
        last={at + 1 >= steps.length}
      />
    );
  if (m.reveal)
    return (
      <SelectionStage
        key={m.id}
        moment={m}
        reveal={m.reveal}
        next={next}
        last={at + 1 >= steps.length}
        skip={done}
      />
    );
  return (
    <MomentStage
      key={m.id}
      world={world}
      moment={m}
      review={m.kind === 'season' ? show.review : null}
      next={next}
      last={at + 1 >= steps.length}
      skip={done}
    />
  );
}

/** One of the school's games as a score card, in either sport. */
type ScoreCard = {
  id: string;
  sport: 'football' | HSport;
  /** The game's week or round, which the eyebrow already names when it is the only card. */
  label: string;
  /** What makes the game more than its week: a rivalry, a trophy, a round. */
  extra: string;
  school: string;
  opponent: string;
  won: boolean;
  us: number;
  them: number;
  opponentRank?: number;
  /** The school's record and poll standing after the step, in this card's sport. */
  standing: ReactNode;
};

const standingLine = (
  record: { wins: number; losses: number },
  rank: number | undefined,
  moved: number | null,
) => (
  <>
    <span>{rank ? 'No. ' + rank : 'Unranked'}</span>
    <span>{`${record.wins}–${record.losses}`}</span>
    {moved ? (
      <em className={moved > 0 ? 'up' : 'down'}>
        {moved === -99 ? 'Dropped out' : moved > 0 ? '▲' + moved : '▼' + -moved}
      </em>
    ) : null}
  </>
);

/** The school's football games of a recap as score cards. */
function footballCards(r: M.Recap, user: string): ScoreCard[] {
  const moved =
      r.rankBefore && r.rankAfter
        ? r.rankBefore - r.rankAfter
        : r.rankAfter && !r.rankBefore
          ? 26 - r.rankAfter
          : r.rankBefore && !r.rankAfter
            ? -99
            : 0,
    standing = standingLine(r.record, r.rankAfter, moved);
  return r.games.map((g) => ({
    id: g.id,
    sport: 'football',
    label: g.label,
    // a trophy game is named by its trophy; any other rivalry game says so
    extra: g.trophy ?? (g.rivalry ? 'Rivalry' : ''),
    school: user,
    opponent: g.opponent,
    won: g.won,
    us: g.us,
    them: g.them,
    opponentRank: g.opponentRank,
    standing,
  }));
}

/** A school's basketball games of a recap as score cards (not a commissioner's members). */
function hoopsCards(h: HoopsRecap): ScoreCard[] {
  if (h.conference || !h.team) return [];
  const own = h.ranked.find((x) => x.name === h.team),
    standing = standingLine(
      h.record,
      own?.rank,
      own ? (own.move === null ? 26 - own.rank : own.move) : h.dropped.length ? -99 : 0,
    );
  return h.results.map((g) => ({
    id: g.id,
    sport: h.sport,
    label: 'Week ' + g.wk,
    extra: g.label ?? '',
    school: g.team,
    opponent: g.opponent,
    won: g.won,
    us: g.us,
    them: g.them,
    opponentRank: g.opponentRank,
    standing,
  }));
}

/**
 * The week's games as score cards, one at a time: several hold for a beat each, then the next
 * slides in, with a W or L plate for each underneath. Every sport gets the same card.
 */
function ScoreCards({
  cards,
  at,
  setAt,
  showSport,
}: {
  cards: ScoreCard[];
  at: number;
  setAt: (i: number) => void;
  showSport: boolean;
}) {
  const c = cards[Math.min(at, cards.length - 1)];
  useEffect(() => {
    if (at >= cards.length - 1) return;
    const t = setTimeout(() => setAt(at + 1), 1900);
    return () => clearTimeout(t);
  }, [at, cards.length, setAt]);
  useEffect(() => {
    if (c) gameSound.play(c.won ? 'win' : 'loss');
  }, [c]);
  if (!c) return null;
  // what the game was for; with several games and nothing at stake, which week it was (one
  // card: the eyebrow has already said)
  const label = c.extra || (cards.length > 1 ? c.label : '');
  return (
    <div className="recap-stage" key={c.id}>
      <article className={'recap-result ' + (c.won ? 'is-win' : 'is-loss')}>
        <header className="recap-head">
          <p className="recap-label named-sport">
            {showSport && <SportIcon sport={c.sport} size={14} />}
            {label}
          </p>
          <p className="recap-stamp">{c.won ? 'Win' : 'Loss'}</p>
        </header>
        <div className="recap-score">
          <div>
            <SchoolLogo name={c.school} size={96} />
            <b>{c.school}</b>
            <small className="recap-standing">{c.standing}</small>
          </div>
          <strong>
            <span className={c.won ? '' : 'lost'}>
              <CountUp value={c.us} from={0} />
            </span>
            <i>–</i>
            <span className={c.won ? 'lost' : ''}>
              <CountUp value={c.them} from={0} />
            </span>
          </strong>
          <div>
            <SchoolLogo name={c.opponent} size={96} />
            <b>{c.opponent}</b>
            <small className="recap-standing">
              <span>{c.opponentRank ? `No. ${c.opponentRank}` : 'Unranked'}</span>
            </small>
          </div>
        </div>
      </article>
      {cards.length > 1 && (
        <div className="recap-dots" aria-label={`Game ${at + 1} of ${cards.length}`}>
          {cards.map((x, k) => (
            <button
              key={x.id}
              className={(k === at ? 'on ' : '') + (x.won ? 'w' : 'l')}
              aria-label={`${x.label}: ${x.won ? 'win' : 'loss'} ${x.us}–${x.them}`}
              onClick={() => setAt(k)}
            >
              {x.won ? 'W' : 'L'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const weeksLabel = (w: [number, number]) =>
  w[0] === w[1] ? 'Week ' + w[0] : `Weeks ${w[0]}–${w[1]}`;

/** A school in a result row: its logo, its poll rank or seed on a plate (the plate's place is
 * kept when it has none, so a list's names line up) and its name. */
function RowSchool({
  name,
  rank,
  lost,
  you,
}: {
  name: string;
  rank?: number;
  lost?: boolean;
  you?: boolean;
}) {
  return (
    <span className={'row-school' + (lost ? ' is-lost' : '') + (you ? ' is-you' : '')}>
      {/* a play-in pair or an open slot has no one mark */}
      {name.includes(' / ') || name === 'TBD' ? (
        <span className="row-nomark" />
      ) : (
        <SchoolLogo name={name} size={24} />
      )}
      <i>{rank || ''}</i>
      <b>{name}</b>
    </span>
  );
}

/**
 * One game in a graphic's list, the same in every recap: a mark (Upset, W, L) in its own column,
 * the winner or member at the left, the score, and the other school at the right edge.
 */
function ResultRow({
  mark,
  left,
  score,
  right,
  note,
  pairing,
  yours,
}: {
  mark?: ReactNode;
  left: ReactNode;
  score: ReactNode;
  right: ReactNode;
  note?: string;
  /** Two schools yet to play: both names stay, at every size. */
  pairing?: boolean;
  /** The row has one of the player's schools in it. */
  yours?: boolean;
}) {
  return (
    <li className={'result-row' + (pairing ? ' is-pairing' : '') + (yours ? ' is-yours' : '')}>
      <span className="result-mark">{mark}</span>
      {left}
      <span className="result-score">{score}</span>
      <span className="result-right">
        {note && <small>{note}</small>}
        {right}
      </span>
    </li>
  );
}

const continueButton = (go: () => void) => (
  <button className="primary" onClick={go} autoFocus>
    {'Continue '}
    <ArrowRight size={17} />
  </button>
);

export function WeekRecap({
  recap: r,
  user,
  next,
  box,
  hoops = [],
}: {
  recap: M.Recap;
  user: string;
  next: () => void;
  box: (id: string) => void;
  /** The same week's basketball recaps: the school's games join the football ones as cards. */
  hoops?: HoopsRecap[];
}) {
  const mixed = hoops.length > 0,
    cards = [...footballCards(r, user), ...hoops.flatMap(hoopsCards)],
    [at, setAt] = useState(0),
    c = cards[Math.min(at, cards.length - 1)],
    upsets = r.around.some((x) => x.upset);
  return (
    <GraphicStage
      kind={'kind-recap' + (cards.length ? '' : ' no-card')}
      label="Week recap"
      style={schoolStyle(user)}
      tone={c && !c.won ? 'quiet' : 'lit'}
      ghost={<SchoolLogo name={user} size={640} />}
    >
      <GraphicEyebrow>
        {mixed ? (
          // each sport counts its own season's weeks, so each names its own
          <span className="named-sport">
            {`${r.year} · `}
            {[{ sport: 'football' as const, weeks: r.weeks }, ...hoops].map((x) => (
              <Fragment key={x.sport}>
                <SportIcon sport={x.sport} size={14} />
                {`${weeksLabel(x.weeks)} `}
              </Fragment>
            ))}
            recap
          </span>
        ) : (
          `${r.year} · ${r.round ?? weeksLabel(r.weeks)} recap`
        )}
      </GraphicEyebrow>
      {/* a round the school sat out has no card of its own: the round is the headline */}
      {!cards.length && <GraphicTitle title={r.round ?? weeksLabel(r.weeks)} />}
      <ScoreCards cards={cards} at={at} setAt={setAt} showSport={mixed} />
      {r.around.length > 0 && (
        <GraphicList
          title={
            <span className="named-sport">
              {mixed && <SportIcon sport="football" size={14} />}
              {cards.length ? (r.round ?? 'Around the country') : 'Results'}
            </span>
          }
        >
          <>
            {/* a playoff round shows every game; the list keeps the rows that fit */}
            {r.around.slice(0, r.round ? undefined : 6).map((x) => (
              <ResultRow
                key={x.winner + x.loser}
                mark={upsets ? x.upset && <span className="tag word">Upset</span> : undefined}
                left={<RowSchool name={x.winner} rank={x.winnerRank} />}
                score={
                  <>
                    {x.winScore}
                    <i>{`–${x.loseScore}`}</i>
                  </>
                }
                right={<RowSchool name={x.loser} rank={x.loserRank} lost />}
              />
            ))}
          </>
        </GraphicList>
      )}
      <GraphicActions
        secondary={c?.sport === 'football' && <button onClick={() => box(c.id)}>Box Score</button>}
        primary={continueButton(next)}
      />
    </GraphicStage>
  );
}

export function BasketballRecap({ recaps, next }: { recaps: HoopsRecap[]; next: () => void }) {
  const r = recaps[0],
    many = recaps.length > 1,
    cards = recaps.flatMap(hoopsCards),
    [at, setAt] = useState(0),
    c = cards[Math.min(at, cards.length - 1)],
    office = recaps.find((h) => h.conference);
  return (
    <GraphicStage
      kind={'kind-recap' + (cards.length ? '' : ' no-card')}
      label="Basketball recap"
      style={schoolStyle(r.team ?? office?.ranked[0]?.name)}
      tone={c && !c.won ? 'quiet' : 'lit'}
      ghost={r.team ? <SchoolLogo name={r.team} size={640} /> : undefined}
    >
      <GraphicEyebrow>
        {!many && (
          <>
            <SportIcon sport={r.sport} size={14} />
            {` ${r.label} · `}
          </>
        )}
        {r.conference || r.team}
        {` · ${weeksLabel(r.weeks)} recap`}
      </GraphicEyebrow>
      {!cards.length && <GraphicTitle title={weeksLabel(r.weeks)} />}
      <ScoreCards cards={cards} at={at} setAt={setAt} showSport={many} />
      {recaps
        .filter((h) => h.conference)
        .map((h) => (
          <HoopsWeek key={h.sport} r={h} named={many} />
        ))}
      <GraphicActions primary={continueButton(next)} />
    </GraphicStage>
  );
}

/** A member's game as a row: W or L, the member, the score and who it played. Where it played
 * ("vs" or "at") is the row's one note; the event a game belongs to heads its list instead. */
function memberRow(g: {
  id: string;
  won: boolean;
  name: string;
  rank?: number;
  us: number;
  them: number;
  home?: boolean;
  neutral?: boolean;
  opponent: string;
  opponentRank?: number;
  box?: () => void;
}) {
  const score = (
    <>
      {g.us}
      <i>{`–${g.them}`}</i>
    </>
  );
  return (
    <ResultRow
      key={g.id}
      mark={<span className={'tag ' + (g.won ? 'win' : 'loss')}>{g.won ? 'W' : 'L'}</span>}
      left={<RowSchool name={g.name} rank={g.rank} />}
      score={
        g.box ? (
          <button className="text-link" onClick={g.box}>
            {score}
          </button>
        ) : (
          score
        )
      }
      note={g.home || g.neutral ? 'vs' : 'at'}
      right={<RowSchool name={g.opponent} rank={g.opponentRank} lost />}
    />
  );
}

/**
 * Games as lists by the event they belong to: the season's games under `title`, and each
 * tournament round, title game or bowl under its own name, in the order the games come. An
 * event's name heads its rows; it never sits in a row, where it would crowd the schools out.
 */
function EventLists<T extends { id: string; event?: string }>({
  games,
  title,
  sport,
  row,
  limit,
}: {
  games: T[];
  title: string;
  /** The sport's mark beside each title, when more than one sport shares the stage. */
  sport?: CAL.Sport;
  row: (g: T) => ReactNode;
  limit: number;
}) {
  const groups: { name: string; games: T[] }[] = [];
  for (const g of games.slice(0, limit)) {
    const name = g.event || title,
      group = groups.find((x) => x.name === name);
    if (group) group.games.push(g);
    else groups.push({ name, games: [g] });
  }
  return (
    <>
      {groups.map((x) => (
        <GraphicList
          key={x.name}
          title={
            <span className="named-sport">
              {sport && <SportIcon sport={sport} size={14} />}
              {x.name}
            </span>
          }
        >
          <>{x.games.map(row)}</>
        </GraphicList>
      ))}
    </>
  );
}

/** Members by national rank (the poll, recruiting classes), each with its move when it has one. */
function PollList({
  ranked,
  title = 'In the poll',
}: {
  ranked: { name: string; rank: number; move?: number | null }[];
  title?: string;
}) {
  return (
    <GraphicList title={title}>
      <>
        {ranked.map((x) => (
          <li key={x.name} className="poll-row">
            <b className="poll-rank">{x.rank}</b>
            <SchoolLogo name={x.name} size={24} />
            <span>{x.name}</span>
            {x.move === null ? (
              <span className="tag word">New</span>
            ) : x.move ? (
              <em className={x.move > 0 ? 'up' : 'down'}>
                {x.move > 0 ? '▲ ' + x.move : '▼ ' + -x.move}
              </em>
            ) : null}
          </li>
        ))}
      </>
    </GraphicList>
  );
}

/** One basketball sport's week inside a recap; `named` heads it with the sport when others share the stage. */
function HoopsWeek({ r, named }: { r: HoopsRecap; named?: boolean }) {
  const own = r.team ? r.ranked.find((x) => x.name === r.team) : undefined,
    played = r.record.wins + r.record.losses;
  return (
    <>
      <GraphicLine
        items={[
          {
            value: played || !r.conference ? r.record.wins + '–' + r.record.losses : '—',
            label: r.conference ? 'outside the conference' : 'record',
          },
          // only a poll taken this step: no new poll, no poll numbers
          ...(!r.poll
            ? []
            : [
                r.conference
                  ? {
                      value: r.ranked.length,
                      label: 'ranked members',
                      delta: r.dropped.length
                        ? { text: r.dropped.length + ' dropped out', up: false }
                        : undefined,
                    }
                  : {
                      value: own ? 'No. ' + own.rank : 'Unranked',
                      label: 'in the poll',
                      delta:
                        own && own.move
                          ? {
                              text: own.move > 0 ? '▲ ' + own.move : '▼ ' + -own.move,
                              up: own.move > 0,
                            }
                          : !own && r.dropped.length > 0
                            ? { text: 'Dropped out', up: false }
                            : undefined,
                    },
              ]),
        ]}
      />
      <EventLists
        games={r.results.map((g) => ({ ...g, name: g.team, event: g.label }))}
        title={r.conference ? 'Member results' : 'Results'}
        sport={named ? r.sport : undefined}
        row={memberRow}
        limit={14}
      />
      {r.conference && r.ranked.length > 0 && <PollList ranked={r.ranked} />}
    </>
  );
}

/** A commissioner's recap: every member's results, then the members in the poll. */
export function OfficeRecap({
  recap: r,
  office: o,
  conference,
  next,
  box,
  hoops = [],
}: {
  recap: M.Recap;
  office: M.OfficeRecap;
  /** The conference the office runs, for its mark and colors. */
  conference?: E.Conference;
  next: () => void;
  box: (id: string) => void;
  /** The same step's basketball weeks, shown beside the football week on the same stage. */
  hoops?: HoopsRecap[];
}) {
  const outside = r.record.wins + r.record.losses,
    mixed = hoops.length > 0;
  return (
    <GraphicStage
      kind="kind-office"
      label="Conference recap"
      style={
        conference
          ? conferenceStyle(conference)
          : schoolStyle(o.ranked[0]?.name ?? o.results[0]?.member)
      }
      ghost={conference && <ConferenceLogo conference={conference} size={640} />}
    >
      <GraphicEyebrow>{`${r.year} · ${o.conference}`}</GraphicEyebrow>
      <GraphicTitle title={weeksLabel(r.weeks)} />
      <div className="moment-mark">
        {conference && <ConferenceLogo conference={conference} size={132} />}
        <GraphicHeroStat
          value={outside ? r.record.wins + '–' + r.record.losses : '—'}
          caption="Outside the conference"
        />
      </div>
      {/* only a poll taken this step: no new poll, no poll numbers */}
      {o.poll && (
        <GraphicLine
          items={[
            {
              value: o.ranked.length,
              label: 'ranked members',
              delta: o.dropped.length
                ? { text: o.dropped.length + ' dropped out', up: false }
                : undefined,
            },
          ]}
        />
      )}
      <EventLists
        games={o.results.map((g) => ({
          ...g,
          name: g.member,
          event: g.kind !== 'regular' ? g.label : undefined,
          box: () => box(g.id),
        }))}
        title="Member results"
        sport={mixed ? 'football' : undefined}
        row={memberRow}
        limit={12}
      />
      {o.ranked.length > 0 && <PollList ranked={o.ranked} />}
      {hoops.map((h) => (
        <HoopsWeek key={h.sport} r={h} named />
      ))}
      <GraphicActions primary={continueButton(next)} />
    </GraphicStage>
  );
}

/** The trophy drawn beside the school's mark when a moment wins one. */
function momentArt(m: M.Moment): MomentArt | null {
  const hoops = m.id.startsWith('h:');
  if (m.kind === 'champion') return hoops ? 'trophy-hoops' : 'trophy-football';
  if (m.kind === 'awards') return m.trophy ? 'medal' : null;
  if (m.kind === 'bowl') return 'bowl';
  return m.trophy ? 'cup' : null;
}

export function MomentStage({
  world,
  moment: m,
  review,
  next,
  last,
  skip,
}: {
  /** The world the moment happened in, for a venue's picture. */
  world?: E.World;
  moment: M.Moment;
  review: M.SeasonReview | null;
  next: () => void;
  last: boolean;
  skip: () => void;
}) {
  useEffect(() => {
    gameSound.play(KIND_CUE[m.kind]);
  }, [m.kind]);
  const net = review ? review.income - review.spending : 0,
    art = momentArt(m),
    // a moment about the whole conference stands in its colors and carries its mark
    league = (m.vote?.conference ?? m.classes?.conference) as E.Conference | undefined;
  return (
    <GraphicStage
      kind={'kind-' + m.kind}
      label={m.title}
      style={league ? conferenceStyle(league) : schoolStyle(m.school)}
      tone={m.tone ?? (m.kind === 'champion' ? 'gold' : 'lit')}
      ghost={
        league ? (
          <ConferenceLogo conference={league} size={640} />
        ) : (
          <SchoolLogo name={m.school} size={640} />
        )
      }
      behind={CONFETTI.has(m.kind) && <Confetti school={m.school} loud={m.kind === 'champion'} />}
    >
      <GraphicEyebrow>{m.eyebrow}</GraphicEyebrow>
      <GraphicTitle title={m.title} line={m.line} />
      <div className="moment-mark">
        {m.vote ? (
          <>
            <ConferenceLogo conference={m.vote.conference as E.Conference} size={132} />
            {m.vote.committee ? (
              <GraphicHeroStat
                value={m.vote.committee.yes + '–' + m.vote.committee.no}
                caption="Weighted · Over 50 Needed"
              />
            ) : m.vote.executive ? (
              m.vote.yes.length + m.vote.no.length > 0 && (
                <GraphicHeroStat value={m.vote.no.length} caption="Members Against" />
              )
            ) : (
              <GraphicHeroStat
                value={m.vote.yes.length + '–' + m.vote.no.length}
                caption={m.vote.need + ' needed'}
              />
            )}
            <span
              className={
                'vote-stamp ' + (m.vote.executive || m.vote.passed ? 'is-passed' : 'is-failed')
              }
            >
              {m.vote.executive ? 'Decided' : m.vote.passed ? 'Passed' : 'Failed'}
            </span>
          </>
        ) : league ? (
          <ConferenceLogo conference={league} size={132} />
        ) : m.venue && world ? (
          <div className="moment-venue">
            <CampusPicture
              spec={campusSpec(world, m.school)}
              shot={shotFor(m.venue.sport, m.venue.slot, m.venue.piece)}
              label={E.VENUE_NAME[m.venue.sport]}
            />
          </div>
        ) : m.versus ? (
          <div className="hero-versus">
            <SchoolLogo name={m.school} size={132} />
            <b>vs</b>
            <SchoolLogo name={m.versus} size={132} />
          </div>
        ) : (
          <div className="hero-logo">
            <SchoolLogo name={m.school} size={132} />
            {art && <MomentDrawing art={art} />}
          </div>
        )}
        {m.stat && (
          <GraphicHeroStat
            value={
              m.stat.level ? (
                <Pips value={m.stat.level.value} max={m.stat.level.max} />
              ) : (
                m.stat.value
              )
            }
            caption={m.stat.caption}
            words={m.stat.words}
          />
        )}
        {review && (
          <GraphicHeroStat
            value={review.wins + '–' + review.losses}
            caption={review.rank ? 'No. ' + review.rank + ' in the final poll' : 'Unranked'}
          />
        )}
      </div>
      {review && (
        <GraphicLine
          items={[
            { value: (net >= 0 ? '+' : '−') + E.money(Math.abs(net)), label: 'net income' },
            { value: E.money(review.cash), label: 'school funds' },
          ]}
        />
      )}
      <GraphicBadges items={review ? review.trophies : []} />
      {m.asks && m.asks.length > 0 && (
        <GraphicList title="The asks">
          {m.asks.map((a) => (
            <li key={a.title} className="ask-row">
              <span
                className={'tag ' + (a.met ? 'win' : 'loss')}
                aria-label={a.met ? 'Met' : 'Missed'}
              >
                {a.met ? <Check size={16} /> : <X size={16} />}
              </span>
              <b>{a.title}</b>
            </li>
          ))}
        </GraphicList>
      )}
      {m.changes && <ChangeLists changes={m.changes} />}
      {m.classes && <PollList title="Member Classes" ranked={m.classes.rows} />}
      {m.vote && m.vote.yes.length + m.vote.no.length > 0 && <VoteLists vote={m.vote} />}
      <GraphicActions
        secondary={!last && <button onClick={skip}>Skip All</button>}
        primary={continueButton(next)}
      />
    </GraphicStage>
  );
}

/** How each member voted: the yes side and the no side, each school by its logo. */
function VoteLists({ vote }: { vote: M.VoteResult }) {
  const side = (title: string, list: string[], tone: string) => (
    // a committee side is weighted: each conference carries its share, and the hero holds the
    // totals, so its band names the side alone
    <GraphicList title={vote.committee ? title : title + ' · ' + list.length}>
      <>
        {list.map((n) => (
          <li key={n} className={'vote-school ' + tone}>
            {vote.committee?.marks[n] ? (
              <ConferenceLogo conference={vote.committee.marks[n] as E.Conference} size={26} />
            ) : (
              <SchoolLogo name={n} size={26} />
            )}
            <span>{n}</span>
            {vote.committee && <b className="vote-share">{`${vote.committee.shares[n]}%`}</b>}
          </li>
        ))}
      </>
    </GraphicList>
  );
  return (
    <div className="vote-sides">
      {side(vote.executive ? 'Agree' : 'Yes', vote.yes, 'is-yes')}
      {side(vote.executive ? 'Disagree' : 'No', vote.no, 'is-no')}
    </div>
  );
}

/** A new season's changes: league rules, then conferences, each row marked with its sport. */
function ChangeLists({ changes }: { changes: M.SeasonChanges }) {
  // a rule: its sport, the rule, and its new setting standing big at the right
  const rule = (c: M.ChangeRow) => (
    <li key={c.id} className="change-row is-rule">
      <span className="change-sport">
        {c.sport === 'both' ? (
          <>
            <SportIcon sport="football" size={18} />
            <SportIcon sport="mbb" size={18} />
          </>
        ) : (
          c.sport && <SportIcon sport={c.sport} size={18} />
        )}
      </span>
      <span className="change-label">{c.label ?? c.text}</span>
      {c.label && <b className="change-value">{c.text}</b>}
    </li>
  );
  // a conference change: the school's or conference's mark, its name, then what changed
  const conference = (c: M.ChangeRow) => (
    <li key={c.id} className="change-row is-conference">
      <span className="change-logo">
        {c.school ? (
          <SchoolLogo name={c.school} size={32} />
        ) : (
          c.conference && <ConferenceLogo conference={c.conference as E.Conference} size={32} />
        )}
      </span>
      <b className="change-name">{c.label}</b>
      <span className="change-move">{c.text}</span>
    </li>
  );
  return (
    <>
      {changes.rules.length > 0 && (
        <GraphicList title="League Rules">{changes.rules.map(rule)}</GraphicList>
      )}
      {changes.conferences.length > 0 && (
        <GraphicList title="Conferences">{changes.conferences.map(conference)}</GraphicList>
      )}
    </>
  );
}

function entryLine(e: RevealEntry, r: SelectionReveal) {
  if (e.seed)
    return [
      `${e.region} region`,
      e.overall ? `No. ${e.overall} overall` : '',
      e.playIn ? r.playInRound : e.auto ? 'automatic bid' : 'at-large',
    ]
      .filter(Boolean)
      .join(', ');
  return e.bubble === 'first-out' ? 'First four out' : 'Not selected';
}

/** Selection Day: the field and its No. 1 seeds, the bubble, then where you landed and your
 * region's bracket, one reveal at a time. */
export function SelectionStage({
  moment: m,
  reveal: r,
  next,
  last,
  skip,
}: {
  moment: M.Moment;
  reveal: SelectionReveal;
  next: () => void;
  last: boolean;
  skip: () => void;
}) {
  const [stage, setStage] = useState(0),
    office = !!r.conference,
    me = r.mine[0],
    mine = new Set(r.mine.map((e) => e.t)),
    bids = r.mine.filter((e) => e.seed);
  useEffect(() => {
    if (stage < 2) gameSound.play('reveal');
    else
      gameSound.play(office ? (bids.length ? 'signed' : 'missed') : me?.seed ? 'signed' : 'missed');
  }, [stage, office, bids.length, me?.seed]);
  const go = () => setStage((x) => x + 1),
    root = useRef<HTMLDivElement>(null);
  // each stage starts at its title, even where focusing its button scrolled a phone down
  useEffect(() => {
    root.current?.scrollTo({ top: 0 });
  }, [stage]);
  return (
    <GraphicStage
      rootRef={root}
      kind={'kind-selection selection-stage stage-' + stage}
      label={m.title}
      style={schoolStyle(m.school)}
      ghost={<SchoolLogo name={m.school} size={640} />}
      bodyKey={stage}
    >
      <>
        <GraphicEyebrow>{m.eyebrow}</GraphicEyebrow>
        {stage === 0 && (
          <>
            <GraphicTitle
              title={'The field of ' + (r.auto + r.atLarge)}
              line={r.auto + ' automatic bids · ' + r.atLarge + ' at-large'}
            />
            <ol className="reveal-ones">
              {r.ones.map((o, i) => (
                <li key={o.region} style={{ '--x-step': i } as CSSProperties}>
                  <small>{o.region}</small>
                  <SchoolLogo name={o.t} size={72} />
                  <b>{o.t}</b>
                </li>
              ))}
            </ol>
          </>
        )}
        {stage === 1 && (
          <>
            <GraphicTitle title="On the bubble" />
            {(
              [
                ['Last four in', r.lastIn],
                ['First four out', r.firstOut],
              ] as const
            ).map(([title, list]) => (
              <GraphicList key={title} title={title}>
                {list.map((t) => (
                  <li key={t} className={'field-row' + (mine.has(t) ? ' is-yours' : '')}>
                    <RowSchool name={t} you={mine.has(t)} />
                  </li>
                ))}
              </GraphicList>
            ))}
          </>
        )}
        {stage === 2 && !office && me && (
          <>
            <GraphicTitle title={m.title} line={entryLine(me, r)} />
            <div className="moment-mark">
              <div className="hero-logo">
                <SchoolLogo name={me.t} size={132} />
              </div>
              {me.seed ? <GraphicHeroStat value={'No. ' + me.seed} caption="Seed" /> : null}
            </div>
            {me.opponent && (
              <GraphicList title={me.playIn ? r.playInRound : 'First round'}>
                <ResultRow
                  left={<RowSchool name={me.t} rank={me.seed} you />}
                  score="vs"
                  right={<RowSchool name={me.opponent} rank={me.opponentSeed} />}
                  pairing
                />
              </GraphicList>
            )}
          </>
        )}
        {stage === 2 && office && (
          <>
            <GraphicTitle title={m.title} line={r.conference} />
            <GraphicList title="Members">
              {r.mine
                .filter((e) => e.seed || e.bubble)
                .map((e) => (
                  <li key={e.t} className={'field-row' + (e.seed ? ' is-yours' : '')}>
                    <RowSchool name={e.t} rank={e.seed} you={!!e.seed} />
                    <span className="muted">{entryLine(e, r)}</span>
                  </li>
                ))}
            </GraphicList>
          </>
        )}
        {stage === 3 && (
          <>
            <GraphicTitle title={'The ' + r.region.name + ' region'} />
            <GraphicList title="First-round games">
              {r.region.games.map((g, i) => (
                <ResultRow
                  key={i}
                  yours={mine.has(g.a.t) || mine.has(g.b.t)}
                  left={<RowSchool name={g.a.t} rank={g.a.seed} you={mine.has(g.a.t)} />}
                  score="vs"
                  right={<RowSchool name={g.b.t} rank={g.b.seed} you={mine.has(g.b.t)} />}
                  pairing
                />
              ))}
            </GraphicList>
          </>
        )}
        <GraphicActions
          secondary={!last && <button onClick={skip}>Skip All</button>}
          primary={
            stage < 3 ? (
              <button className="primary" onClick={go} autoFocus>
                {'Reveal '}
                <ArrowRight size={17} />
              </button>
            ) : (
              continueButton(next)
            )
          }
        />
      </>
    </GraphicStage>
  );
}
/** The School tab's trophy case and banner wall. */
export function TrophyCase({ world: w }: { world: E.World }) {
  const all = M.trophyCase(w),
    rec = all.filter((t) => t.kind !== 'rivalry' && t.kind !== 'award'),
    rivals = all.filter((t) => t.kind === 'rivalry'),
    awards = all.filter((t) => t.kind === 'award');
  if (!all.length)
    return (
      <section className="trophy-case empty" style={schoolStyle(w.user)}>
        <Trophy size={28} strokeWidth={1.4} />
        <div>
          <h3>Trophy case</h3>
        </div>
      </section>
    );
  return (
    <section className="trophy-case" style={schoolStyle(w.user)}>
      <div className="section-heading">
        <h2>Trophy case</h2>
        <small>{`${all.length} won in this dynasty`}</small>
      </div>
      {rec.length > 0 && (
        <div className="banner-wall">
          {rec.map((t, i) => (
            <div className={'banner kind-' + t.kind} key={i}>
              <b>{t.year}</b>
              <span>{t.name}</span>
            </div>
          ))}
        </div>
      )}
      {rivals.length > 0 && (
        <div className="trophy-row">
          <h3>Rivalry trophies</h3>
          <ul>
            {rivals.slice(0, 12).map((t, i) => (
              <li key={i}>
                <Trophy size={14} />
                {` ${t.name} `}
                <small>{t.year}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {awards.length > 0 && (
        <div className="trophy-row">
          <h3>National awards</h3>
          <ul>
            {awards.slice(0, 12).map((t, i) => (
              <li key={i}>
                <Trophy size={14} />
                {` ${t.name} `}
                <small>{t.year}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** The wait while a new dynasty is built: the school, its colors and a few facts. */
export function LoadingStage({ school, mode }: { school?: string; mode: 'ad' | 'commissioner' }) {
  const facts = school ? schoolFacts(school) : [];
  const [i, setI] = useState(0);
  useEffect(() => {
    if (facts.length < 2) return;
    const t = setInterval(() => setI((k) => (k + 1) % facts.length), 2600);
    return () => clearInterval(t);
  }, [facts.length]);
  return (
    <div className="showcase loading-stage" role="status" style={schoolStyle(school)}>
      <div className="loading-body">
        <GraphicEyebrow>
          {mode === 'commissioner' ? 'Opening the league office' : 'Building your dynasty'}
        </GraphicEyebrow>
        <GraphicTitle title={school || 'College football'} />
        {school && <SchoolLogo name={school} size={120} />}
        {facts.length > 0 && (
          <p className="loading-fact" key={i}>
            {facts[i]}
          </p>
        )}
        <div className="loading-bar" aria-hidden="true">
          <i />
        </div>
      </div>
    </div>
  );
}

function schoolFacts(name: string): string[] {
  const f = E.schoolFact(name);
  if (!f) return [];
  const out: string[] = [];
  if (f.institution && f.institution !== name) out.push(f.institution);
  if (f.city) out.push(`${f.city}, ${f.state}`);
  if (f.enrollment) out.push(`${f.enrollment.toLocaleString()} students on campus`);
  out.push('Setting the depth chart');
  out.push('Printing the recruiting board');
  out.push('Mowing the field');
  return out;
}

/** First visit to a new dynasty: a welcome card with three pointers. */
export function Welcome({ world: w, close }: { world: E.World; close: () => void }) {
  const office = commissionerIdentity(w),
    football = CAL.hasSport(w, 'football'),
    // one line each: what there is to do, never how the screens work
    tips = w.commissioner
      ? [
          ['Advance the week', 'Every member plays'],
          ['Members', 'Invite and approve'],
          ['Conference tree', 'Invest the treasury'],
        ]
      : [
          ['Play or sim', football ? 'Coach any game in 3D' : 'Every game has a box score'],
          ['Recruiting', 'Land your class'],
          ['School tree', 'Invest in the program'],
        ];
  return (
    <GraphicStage
      kind="welcome"
      label="Welcome"
      style={office ? conferenceStyle(office) : schoolStyle(w.user)}
      ghost={
        office ? (
          <ConferenceLogo conference={office} size={640} />
        ) : (
          <SchoolLogo name={w.user} size={640} />
        )
      }
    >
      <GraphicEyebrow>
        {office ? 'Welcome to the ' + office.name + ' office' : 'Welcome to ' + w.user}
      </GraphicEyebrow>
      <GraphicTitle
        title={w.commissioner ? 'Your conference. Your rules.' : 'Your program starts now'}
      />

      <div className="moment-mark">
        <div className="hero-logo">
          {office ? (
            <ConferenceLogo conference={office} size={132} />
          ) : (
            <SchoolLogo name={w.user} size={132} />
          )}
        </div>
      </div>

      <GraphicList title="First things">
        {tips.map(([t, d], i) => (
          <li key={t} className="tip-row">
            <span className="tag">{i + 1}</span>
            <b>{t}</b>
            <span className="muted">{d}</span>
          </li>
        ))}
      </GraphicList>
      <GraphicActions
        primary={
          <button className="primary" onClick={close} autoFocus>
            Let’s Go <ArrowRight size={17} />
          </button>
        }
      />
    </GraphicStage>
  );
}

const signingStage = (r: E.SigningReport) =>
  r.stage === 'early'
    ? 'Early Signing Day'
    : r.stage === 'transfers'
      ? 'Transfer Decisions'
      : r.sport
        ? 'Spring Signing Day'
        : 'National Signing Day';
/** A national rank worth showing: the top of the class, not a long tail number. */
const nationalRank = (rank: number) =>
  rank > 0 && rank <= 300 ? 'No. ' + rank + ' nationally' : '';
/**
 * A signing deadline as a big moment: each decision is sealed until its reveal, then the
 * school he picked arrives, and the class recap closes it. Your class first, then the nation.
 */
export function SigningDay({
  report: r,
  close,
  viewClass,
}: {
  report: E.SigningReport;
  close: () => void;
  viewClass: () => void;
}) {
  const [mode, setMode] = useState<'school' | 'national'>(r.rows.length ? 'school' : 'national'),
    [index, setIndex] = useState(0),
    [revealed, setRevealed] = useState(false),
    [summary, setSummary] = useState(false),
    rows = mode === 'school' ? r.rows : r.national,
    d = rows[index];
  function all() {
    setSummary(true);
    gameSound.play(r.signed + r.retained ? 'signed' : 'confirm');
  }
  function step() {
    if (!d) return all();
    if (!revealed) {
      setRevealed(true);
      gameSound.play(mode === 'national' ? 'reveal' : d.outcome === 'missed' ? 'missed' : 'signed');
    } else if (index + 1 < rows.length) {
      setIndex(index + 1);
      setRevealed(false);
      gameSound.play('tap');
    } else all();
  }
  const rank = d ? nationalRank(d.rank) : '';
  return (
    <GraphicStage
      kind="signing-stage"
      label={signingStage(r)}
      style={schoolStyle(r.school)}
      ghost={<SchoolLogo name={r.school} size={640} />}
    >
      <GraphicEyebrow>
        {r.sport && <SportIcon sport={r.sport} size={14} />}
        {`${r.year + 1} Class`}
        {!summary && d ? ` · ${index + 1} of ${rows.length}` : ''}
      </GraphicEyebrow>
      <GraphicTitle title={signingStage(r)} />
      {!summary ? (
        <>
          {r.rows.length > 0 && r.national.length > 0 && (
            <Segmented
              label="Whose decisions"
              value={mode}
              options={[
                ['school', 'Your Class'],
                ['national', 'National'],
              ]}
              onChange={(v) => {
                setMode(v);
                setIndex(0);
                setRevealed(false);
              }}
            />
          )}
          {d && (
            <div className={'signing-card' + (revealed ? ' is-revealed' : '')} key={mode + index}>
              <div className="signing-recruit">
                <span className="signing-position">{d.position}</span>
                <h3>{d.name}</h3>
                <p className="recruit-stars" aria-label={d.stars + ' stars'}>
                  {'★'.repeat(d.stars)}
                </p>
                <p className="signing-from">{`${d.state}${rank && ' · ' + rank}`}</p>
              </div>
              <div
                className="signing-destination"
                aria-live="polite"
                style={revealed ? schoolStyle(d.school) : undefined}
              >
                {revealed ? (
                  <>
                    <SchoolLogo name={d.school} size={112} />
                    <p className="signing-verb">
                      {mode === 'school' && d.outcome === 'retained'
                        ? 'Staying with'
                        : mode === 'school' && d.outcome === 'missed'
                          ? 'Chooses'
                          : 'Commits to'}
                    </p>
                    <h4>{d.school}</h4>
                    {d.annual !== null && (
                      <p className="signing-deal">
                        {`${E.money(d.annual)} a year · `}
                        {d.years}
                        {` ${d.years === 1 ? 'year' : 'years'}`}
                      </p>
                    )}
                    {d.reason && (
                      <ul className="signing-reasons">
                        {d.reason.split(' · ').map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <div className="signing-sealed">
                    <b>?</b>
                    <span>{r.stage === 'transfers' ? 'In the Portal' : 'Decision Sealed'}</span>
                  </div>
                )}
              </div>
            </div>
          )}
          <GraphicActions
            secondary={<button onClick={all}>Skip to Class</button>}
            primary={
              <button className="primary" onClick={step} autoFocus>
                {!d
                  ? 'Class Recap'
                  : !revealed
                    ? 'Reveal'
                    : index + 1 < rows.length
                      ? 'Continue'
                      : 'Class Recap'}
                <ArrowRight size={17} />
              </button>
            }
          />
        </>
      ) : (
        <>
          <div className="moment-mark">
            <div className="hero-logo">
              <SchoolLogo name={r.school} size={132} />
            </div>
            {r.rankAfter || r.signed + r.retained > 0 ? (
              <GraphicHeroStat
                value={r.rankAfter ? 'No. ' + r.rankAfter : r.classGrade}
                caption={
                  <>
                    {r.rankAfter ? 'Class rank · ' + r.classGrade + ' grade' : 'Class grade'}
                    {r.rankAfter && r.rankBefore && r.rankBefore !== r.rankAfter && (
                      <em className={r.rankBefore > r.rankAfter ? 'up' : 'down'}>
                        {r.rankBefore > r.rankAfter
                          ? '▲ ' + (r.rankBefore - r.rankAfter)
                          : '▼ ' + (r.rankAfter - r.rankBefore)}
                      </em>
                    )}
                  </>
                }
              />
            ) : (
              // a deadline that brought nobody: the count is the whole story
              <GraphicHeroStat value={0} caption="Signed" />
            )}
          </div>
          {(r.rankAfter || r.signed + r.retained > 0) && (
            <GraphicLine
              items={[
                {
                  value: r.signed + r.retained,
                  label: r.retained ? 'signed or kept' : 'signed',
                  delta: r.missed ? { text: r.missed + ' went elsewhere', up: false } : undefined,
                },
              ]}
            />
          )}
          {r.rows.length > 0 && (
            <GraphicList title="Decisions">
              {r.rows.map((x) => (
                <li key={x.id}>
                  <span className={'tag ' + (x.outcome === 'missed' ? 'loss' : 'win')}>
                    {x.position}
                  </span>
                  <b>{x.name}</b>
                  <span className="recruit-stars">{'★'.repeat(x.stars)}</span>
                  {/* your signings are yours: only one who went elsewhere names a school */}
                  {x.outcome === 'missed' && <SchoolName name={x.school} size={18} />}
                </li>
              ))}
            </GraphicList>
          )}
          <GraphicActions
            secondary={<button onClick={viewClass}>View Class</button>}
            primary={continueButton(close)}
          />
        </>
      )}
    </GraphicStage>
  );
}
