'use client';
// The versus screen of a quick game: each side's school, picked at the same time, side by side,
// with the same school card as dynasty setup (logo, conference, ratings, previous/next) and the
// full list a tap away. Head-to-head, each coach picks their own and sees the other's pick as it
// changes; against the computer, the coach picks both.
import { SchoolLogo } from './school-logo';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { List } from 'lucide-react';
import type * as E from '../../lib/dynasty/engine';

import { SPORT_LABEL, type Sport } from '../../lib/dynasty/calendar';
import { PageFrame } from './page-frame';
import { Sheet } from './overlay';
import { SchoolHero, SchoolPicker } from './school-picker';

export type Teams = E.QuickTeam[];

/** One side of the versus screen: a school card, editable on this device or the other coach's. */
export function VersusSide({
  label,
  school,
  teams,
  onChange,
  locked,
  status,
  not,
  broadcast,
}: {
  broadcast?: Sport;
  label: string;
  school: string;
  /** The schools a quick game picks from, with their ratings; a game whose schools are set
   *  shows the school alone. */
  teams?: Teams;
  /** This device picks this side. */
  onChange?: (school: string) => void;
  locked?: boolean;
  status?: string;
  /** A school this side can't take (the other side's). */
  not?: string;
}) {
  const [listOpen, setListOpen] = useState(false),
    team = teams?.find((t) => t.name === school),
    editable = !!onChange && !locked && !!teams;
  const step = (by: number) => {
    const order = teams!.filter((t) => t.name === school || t.name !== not),
      at = order.findIndex((t) => t.name === school);
    onChange!(order[(at + by + order.length) % order.length].name);
  };
  return (
    <div className={'versus-side' + (locked ? ' is-locked' : '')}>
      <span className="versus-label">
        {label}
        {status && <b className="versus-status">{status}</b>}
      </span>
      <SchoolHero
        school={school}
        logo={school ? <SchoolLogo name={school} size={96} monogram={!!broadcast} /> : undefined}
        name={school || 'Picking…'}
        line={!broadcast && team && `${team.conference} · ${team.city}, ${team.state}`}
        stats={
          team && [
            [broadcast ? 'OVR' : 'Overall', team.overall],
            [broadcast ? 'OFF' : 'Offense', team.offense],
            [broadcast ? 'DEF' : 'Defense', team.defense],
          ]
        }
        step={editable ? step : undefined}
        stepRoom
      />
      {/* the other side keeps the button's room, so both cards line up */}
      <button
        className={'versus-all' + (editable ? '' : ' is-spacer')}
        onClick={() => setListOpen(true)}
        aria-hidden={!editable || undefined}
        tabIndex={editable ? undefined : -1}
      >
        <List size={15} /> All schools
      </button>
      {listOpen && teams && (
        <SchoolList
          sport={broadcast}
          title={
            broadcast
              ? label === 'You'
                ? 'Pick your school'
                : 'Pick the opponent'
              : label + ': pick a school'
          }
          teams={teams.filter((t) => t.name !== not)}
          chosen={school}
          pick={(s) => {
            onChange!(s);
            setListOpen(false);
          }}
          close={() => setListOpen(false)}
        />
      )}
    </div>
  );
}

/** Every school with its ratings, searchable and by conference, strongest first. */
function SchoolList({
  sport,
  title,
  teams,
  chosen,
  pick,
  close,
}: {
  sport?: Sport;
  title: string;
  teams: Teams;
  chosen: string;
  pick: (school: string) => void;
  close: () => void;
}) {
  const groups = useMemo(
    () =>
      [...new Set(teams.map((t) => t.conference).filter(Boolean))]
        .sort()
        .map((c) => ({ id: c, name: c })),
    [teams],
  );
  return (
    <Sheet
      title={title}
      mark={sport && <span className="quick-sport-label">{SPORT_LABEL[sport]}</span>}
      close={close}
    >
      <SchoolPicker
        schools={teams.map((t) => ({
          id: t.name,
          name: t.name,
          detail: t.conference,
          keywords: t.city,
          group: t.conference,
          logo: <SchoolLogo name={t.name} size={sport ? 56 : 36} />,
          ratings: sport ? t : undefined,
          stats: sport ? undefined : [t.overall, t.offense, t.defense],
        }))}
        groups={groups}
        cardSport={sport}
        columns={sport ? undefined : ['OVR', 'OFF', 'DEF']}
        value={chosen}
        onPick={pick}
      />
    </Sheet>
  );
}

export function Versus({
  title,
  sport,
  colors,
  heading,
  left,
  right,
  content,
  children,
}: {
  title: string;
  sport?: Sport;
  colors?: string[];
  heading?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  content?: ReactNode;
  /** The screen's actions: Ready, Play Live, Leave. */
  children?: ReactNode;
}) {
  return (
    <section
      className={sport ? 'versus console-match' : 'panel versus'}
      data-sport={sport}
      style={
        colors
          ? ({ '--team-left': colors[0], '--team-right': colors[1] } as CSSProperties)
          : undefined
      }
    >
      {heading ?? <h2>{title}</h2>}
      {content ?? (
        <div className="versus-row">
          {left}
          <span className="versus-vs">vs</span>
          {right}
        </div>
      )}
      {children && <div className="versus-actions">{children}</div>}
    </section>
  );
}

export function QuickHeading({ sport }: { sport: Sport }) {
  return <PageFrame title="Quick Play" detail={SPORT_LABEL[sport]} className="match-heading" />;
}
