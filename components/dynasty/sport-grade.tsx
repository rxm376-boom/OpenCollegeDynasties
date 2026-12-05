'use client';
// A program's strength in one sport, shown the same way everywhere a school or conference is
// picked: the sport's mark and name, the grade and national rank, and the team's overall,
// offense and defense ratings as dials.
import type { CSSProperties } from 'react';
import * as CAL from '../../lib/dynasty/calendar';
import { Grade } from './app-parts';
import { SportIcon } from './sport-icon';
import * as E from '../../lib/dynasty/engine';
import * as HD from '../../lib/dynasty/hoops/data';
import * as UNI from '../../lib/dynasty/universe';
import * as HPRO from '../../lib/dynasty/hoops/program';
import { startingAttributesOf, startingGradeOf } from './school-ratings';
import * as TR from '../../lib/dynasty/team-ratings';

/** Where a program stands in one sport. */
export type SportStanding = {
  sport: CAL.Sport;
  grade?: string;
  /** National rank, 1 best, out of `of` (programs or conferences). */
  rank?: number;
  of?: number;
  /** The team's overall, offense and defense ratings. */
  ratings?: TR.TeamRatings;
  /** Where the team plays: [Football Stadium or Basketball Arena, seats]. */
  venue?: [string, number];
};

/**
 * A school's opening standing in one sport, the same on every screen that shows it: grade,
 * national rank (football among `field`, with any edited ratings), its team ratings and its
 * stadium or arena.
 */
export function openingStanding(
  sport: CAL.Sport,
  school: string,
  field: string[],
  ratings: Record<string, E.StartingAttributes> = {},
): SportStanding {
  if (sport !== 'football')
    return {
      sport,
      ...HD.startingStanding(sport, school),
      ratings: TR.teamRatings(sport, school),
      venue: ['Basketball Arena', HPRO.arenaStart(school)],
    };
  const rating = (n: string) => E.startingRating(startingAttributesOf(n, ratings[n])),
    own = rating(school),
    // the universe's own seat count, else the game's (or what a program this size seats)
    seats =
      UNI.currentUniverse()?.schools[E.originOf(school)]?.capacity ??
      E.profileDefaults(school, startingAttributesOf(school, ratings[school])).capacity;
  return {
    sport,
    grade: startingGradeOf(school, ratings[school]),
    rank: field.filter((n) => rating(n) > own).length + 1,
    of: field.length,
    ratings: TR.teamRatings(sport, school),
    venue: ['Football Stadium', seats],
  };
}

const DIALS: [keyof TR.TeamRatings, string, string][] = [
  ['overall', 'OVR', 'Overall'],
  ['offense', 'OFF', 'Offense'],
  ['defense', 'DEF', 'Defense'],
];
/** How full a rating's ring is: the rating on the game's 40 to 99 team scale. */
const ring = (v: number) => Math.max(0.04, Math.min(1, (v - 40) / 59));

/** One team rating as a ring that fills toward 99, the number inside, its short name under it. */
export function RatingDial({
  value,
  label,
  title,
}: {
  value: number;
  label: string;
  title: string;
}) {
  return (
    <span
      className="rating-dial"
      style={{ '--pct': ring(value) } as CSSProperties}
      aria-label={title + ' ' + value}
    >
      <b aria-hidden="true">{value}</b>
      <small aria-hidden="true">{label}</small>
    </span>
  );
}

/** A team's overall, offense and defense as three dials. */
export function TeamRatingDials({ ratings }: { ratings: TR.TeamRatings }) {
  return (
    <span className="rating-dials">
      {DIALS.map(([k, label, title]) => (
        <RatingDial key={k} value={ratings[k]} label={label} title={title} />
      ))}
    </span>
  );
}

/** One sport on a school or conference card: its name, grade and rank, then its three dials. */
export function SportRatingCard({
  s,
  showSportIcon = true,
}: {
  s: SportStanding;
  showSportIcon?: boolean;
}) {
  return (
    <li
      className={'sport-rating-card sport-' + s.sport}
      aria-label={
        CAL.SPORT_LABEL[s.sport] +
        ': ' +
        (s.grade ?? 'not played') +
        (s.rank ? ', number ' + s.rank + ' of ' + s.of : '')
      }
    >
      <header>
        {showSportIcon && <SportIcon sport={s.sport} size={20} />}
        <span>{CAL.SPORT_LABEL[s.sport]}</span>
        <Grade letter={s.grade ?? '—'} />
      </header>
      {s.ratings ? <TeamRatingDials ratings={s.ratings} /> : <span className="rating-dials" />}
      <footer>{s.rank ? '#' + s.rank + ' of ' + s.of : 'Not played'}</footer>
    </li>
  );
}

/** The cards in a row, one per sport. */
export function SportRatingCards({ list }: { list: SportStanding[] }) {
  return (
    <ul className="sport-rating-cards" aria-label="Team ratings">
      {list.map((s) => (
        <SportRatingCard key={s.sport} s={s} showSportIcon={list.length > 1} />
      ))}
    </ul>
  );
}

/** A compact grade for a list row: the sport's mark and the grade badge. */
export function SportGradeChip({ s }: { s: SportStanding }) {
  return (
    <span
      className={'sport-grade-chip sport-' + s.sport}
      title={CAL.SPORT_LABEL[s.sport] + ' · ' + (s.grade ?? 'not played')}
    >
      <SportIcon sport={s.sport} size={14} />
      <Grade letter={s.grade ?? '—'} />
    </span>
  );
}

/** A list column's head: the sport's mark with its name. */
export function SportHead({ sport }: { sport: CAL.Sport }) {
  return (
    <span className={'sport-head sport-' + sport}>
      <SportIcon sport={sport} size={20} />
      <small>{CAL.SPORT_LABEL[sport]}</small>
    </span>
  );
}
