'use client';
// The full school card: one school as its universe has it. The hero carries its team ratings per
// sport; Program holds where it plays, its money and campus and its program ratings; a Roster
// tab per sport lists its base players, the same in every dynasty (universes never change them).
// Setup's School Card button and the universe view open it.
import { PlayerPortrait } from './portrait';
import PlayerEditor from './player-editor';
import { HoopsEditor } from './hoops/editor';
import type { HoopsPatch } from '../../lib/dynasty/hoops/editor';
import { useMemo, useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as UNI from '../../lib/dynasty/universe';
import * as AL from '../../lib/dynasty/alignment';
import * as HD from '../../lib/dynasty/hoops/data';
import * as HS from '../../lib/dynasty/hoops/season';
import * as HPRO from '../../lib/dynasty/hoops/program';
import { HOOPS_SPORTS } from '../../lib/dynasty/hoops/types';
import { classLabel } from '../../lib/dynasty/classes';
import { schoolColors } from '../../lib/dynasty/school-colors';
import { Sheet } from './overlay';
import { SchoolHero } from './school-picker';
import { SchoolLogo, SchoolName } from './school-logo';
import { SportIcon, SportName } from './sport-icon';
import { openingStanding } from './sport-grade';
import { Grade } from './app-parts';
import { Tabs } from './tabs';
import { useSort } from './dense-table';
import { Section } from './ui';

export const RATING_LABELS: Record<UNI.ProfileRating, [string, string]> = {
  coaching: ['Coaching staff', 'Game results and recruiting pull'],
  development: ['Player development', 'How fast players improve'],
  appeal: ['Program appeal', 'Brand, recruiting reach and the fan base'],
  facilities: ['Facilities', 'Stadium, training and recruiting visits'],
  resources: ['Resources', 'Budget, NIL collective and staff pay'],
  academics: ['Academics', 'What recruits who care about school see'],
  tradition: ['Program history', 'Where fan support settles over time'],
};
export const TIER_LABEL: Record<string, string> = {
  power: 'Power conference',
  'non-power': 'FBS',
  fcs: 'FCS',
};

/** A school's look in this universe: its own entry, or the game's name and colors. */
export function identityOf(file: UNI.UniverseFile | undefined, id: string): UNI.SchoolIdentity {
  const own = file?.schools.find((s) => s.id === id),
    name = E.activeName(id),
    f = E.schoolFact(name) as unknown as { nickname?: string } | undefined,
    h = HD.schoolFact(name),
    colors = schoolColors(name);
  return {
    name: own?.name ?? id,
    abbr: own?.abbr ?? h?.abbr ?? E.initialsOf(name),
    nickname: own?.nickname ?? f?.nickname ?? h?.mascot ?? '',
    primary: own?.primary ?? colors.primary,
    secondary: own?.secondary ?? colors.secondary,
    ...(own?.logo ? { logo: own.logo } : {}),
  };
}

/** The sports a school plays in this universe's map: football when it is placed, basketball when
 * it plays Division I basketball. */
export function sportsOf(name: string, map: E.Conference[]): UNI.RosterSport[] {
  return [
    ...(map.some((c) => c.id !== AL.UNASSIGNED && c.teams.includes(name))
      ? (['football'] as const)
      : []),
    ...(HD.schoolFact(name) ? HOOPS_SPORTS : []),
  ];
}

export type KeepRosterEdit = (
  sport: UNI.RosterSport,
  slot: number,
  patch: E.PlayerPatch | HoopsPatch,
) => Promise<void>;

/** Only a school opened for editing in My Universes supplies a roster save destination. */
export function SchoolCard({
  school,
  file,
  initialTab = 'program',
  keepRosterEdit,
  onClose,
  onlySport,
  conferenceName,
}: {
  /** The school's name as the universe shows it. */
  school: string;
  file?: UNI.UniverseFile;
  initialTab?: 'program' | UNI.RosterSport;
  keepRosterEdit?: KeepRosterEdit;
  onClose: () => void;
  onlySport?: UNI.RosterSport;
  conferenceName?: string;
}) {
  const id = E.originOf(school),
    name = E.activeName(id),
    own = file?.schools.find((s) => s.id === id),
    look = identityOf(file, id),
    map = useMemo(() => E.fileAlignment(file, true) ?? E.alignments(true), [file]),
    home = map.find((c) => c.teams.includes(name)),
    edits = Object.fromEntries(
      (file?.schools ?? []).filter((s) => s.ratings).map((s) => [E.activeName(s.id), s.ratings!]),
    ) as Record<string, E.StartingAttributes>,
    // football ranks among every football school, FBS and FCS alike
    field = map.filter((c) => c.id !== AL.UNASSIGNED).flatMap((c) => c.teams),
    sports = onlySport ? [onlySport] : sportsOf(name, map),
    [tab, setTab] = useState<'program' | UNI.RosterSport>(onlySport ?? initialTab),
    [slot, setSlot] = useState<number>(),
    year = file?.year ?? UNI.BASE_YEAR;
  if (slot !== undefined && keepRosterEdit && tab !== 'program') {
    const cancel = () => setSlot(undefined);
    const keep = async (patch: E.PlayerPatch | HoopsPatch) => {
      await keepRosterEdit(tab, slot, patch);
      cancel();
    };
    if (tab === 'football') {
      const roster = E.baseFootballRoster(name, home?.tier === 'fcs', undefined, undefined, year),
        player = roster[slot];
      return (
        <Sheet title={'Edit ' + player.name} close={cancel}>
          <PlayerEditor
            player={player}
            roster={roster}
            year={year}
            full
            onSave={keep}
            onCancel={cancel}
          />
        </Sheet>
      );
    }
    const roster = HS.baseRoster(tab, name),
      player = roster[slot];
    return (
      <Sheet title={'Edit ' + player.name} close={cancel}>
        <HoopsEditor subject={player} roster={roster} onSave={keep} onCancel={cancel} />
      </Sheet>
    );
  }
  const logo = <SchoolLogo name={name} size={28} />;
  return (
    <Sheet title={name} mark={logo} close={onClose}>
      <div className="school-card">
        <SchoolHero
          school={name}
          logo={<SchoolLogo name={name} size={112} />}
          name={name + (look.nickname ? ' ' + look.nickname : '')}
          line={
            conferenceName ??
            (home ? home.name + ' · ' + (TIER_LABEL[home.tier] ?? 'FBS') : 'Basketball only')
          }
          sports={sports.map((sp) => openingStanding(sp, name, field, edits))}
        />
        <Tabs
          level={2}
          label="School card"
          value={tab}
          onChange={setTab}
          items={[
            ['program', 'Program'],
            ...sports.map(
              (sp) =>
                [
                  sp,
                  <span key={sp} className="named-sport">
                    <SportName sport={sp} /> Roster
                  </span>,
                ] as const,
            ),
          ]}
        />
        {tab === 'program' ? (
          <ProgramPanel id={id} own={own} sports={sports} />
        ) : (
          <RosterTable
            key={UNI.universeVersion()}
            id={id}
            sport={tab}
            fcs={home?.tier === 'fcs'}
            year={year}
            edit={keepRosterEdit ? setSlot : undefined}
          />
        )}
      </div>
    </Sheet>
  );
}

/** Where the school plays, its money and campus, its rivals and its program ratings. */
function ProgramPanel({
  id,
  own,
  sports,
}: {
  id: string;
  own?: UNI.UniverseFile['schools'][number];
  sports: UNI.RosterSport[];
}) {
  const name = E.activeName(id),
    ratings = { ...E.gameRatings(name), ...own?.ratings },
    value = {
      ...E.profileDefaults(name, ratings),
      ...Object.fromEntries(
        (Object.keys(UNI.PROFILE_LIMITS) as (keyof typeof UNI.PROFILE_LIMITS)[])
          .filter((k) => own?.[k] !== undefined)
          .map((k) => [k, own![k]]),
      ),
    },
    rivals = sports.includes('football')
      ? E.rivals({ rivalryOverrides: [] } as unknown as E.World, name)
      : [];
  return (
    <div className="school-card-program">
      <Section title="Campus">
        <ul className="program-ratings campus-facts">
          {(
            [
              ...(sports.includes('football')
                ? [
                    [
                      <span key="f" className="named-sport">
                        <SportIcon sport="football" size={18} />
                        Football Stadium
                      </span>,
                      value.capacity.toLocaleString('en-US') + ' seats',
                    ],
                  ]
                : []),
              ...(sports.includes('mbb')
                ? [
                    [
                      <span key="b" className="named-sport">
                        <SportIcon sport="mbb" size={18} />
                        Basketball Arena
                      </span>,
                      HPRO.arenaStart(name).toLocaleString('en-US') + ' seats',
                    ],
                  ]
                : []),
              ['Budget', E.money(value.revenue) + '/yr'],
              ['Endowment', E.money(value.endowment)],
              ['Enrollment', value.enrollment.toLocaleString('en-US')],
            ] as [React.ReactNode, React.ReactNode][]
          ).map(([label, v], i) => (
            <li key={i}>
              <span>{label}</span>
              <b className="rating-value">{v}</b>
            </li>
          ))}
          {rivals.length > 0 && (
            <li className="campus-rivals">
              <span>{rivals.length > 1 ? 'Rivals' : 'Rival'}</span>
              <ul>
                {rivals.map((r) => (
                  <li key={r}>
                    <SchoolName name={r} size={22} />
                  </li>
                ))}
              </ul>
            </li>
          )}
        </ul>
      </Section>
      <Section title="Ratings">
        <ul className="program-ratings">
          {[
            ...UNI.PROFILE_RATINGS.map((k) => [RATING_LABELS[k][0], ratings[k]] as const),
            ['Fan support', value.fanSupport] as const,
          ].map(([label, n]) => (
            <li key={label}>
              <span>{label}</span>
              <RatingValue value={n} />
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

/** A program rating: its grade chip and the number beside it. */
function RatingValue({ value }: { value: number }) {
  return (
    <span className="rating-value">
      <Grade letter={E.grade(value)} />
      {` ${value}`}
    </span>
  );
}

const HOOPS_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

/** One player as the school card lists him. */
type RosterRow = {
  appearance?: E.Player['appearance'];
  id: string;
  name: string;
  pos: string;
  /** 1 freshman … 5 graduate. */
  year: number;
  height?: number;
  weight?: number;
  state?: string;
  country?: string;
  ovr: number;
  pot: number;
};
/** The players a school starts every dynasty with. */
export function baseRosterOf(
  sport: UNI.RosterSport,
  id: string,
  fcs?: boolean,
  year?: number,
): RosterRow[] {
  const name = E.activeName(id);
  if (sport === 'football')
    return E.baseFootballRoster(name, fcs, undefined, undefined, year).map((p) => ({
      id: p.id,
      appearance: p.appearance,
      name: p.name,
      pos: p.position,
      year: p.year + 1,
      ...(p.height ? { height: p.height } : {}),
      ...(p.weight ? { weight: p.weight } : {}),
      state: p.state,
      ovr: Math.round(p.ability),
      pot: Math.round(p.potential),
    }));
  return HS.baseRoster(sport, name).map((p) => ({
    id: p.id,
    appearance: p.appearance,
    name: p.name,
    pos: p.pos,
    year: Math.min(5, p.year + 1 + (p.rs && p.year >= 3 ? 1 : 0)),
    height: p.ht,
    ...(p.intl ? { country: p.intl } : { state: p.state }),
    ovr: p.ovr,
    pot: p.pot,
  }));
}

/** A school's base roster in one sport as the dense table, best players first and sortable by
 * every column. */
export function RosterTable({
  id,
  sport,
  fcs,
  year,
  edit,
}: {
  id: string;
  sport: UNI.RosterSport;
  fcs?: boolean;
  year?: number;
  edit?: (slot: number) => void;
}) {
  const list = useMemo(() => baseRosterOf(sport, id, fcs, year), [sport, id, fcs, year]),
    positions = sport === 'football' ? E.POSITIONS : HOOPS_POSITIONS,
    order = (p: RosterRow) => {
      const i = positions.indexOf(p.pos);
      return i < 0 ? positions.length : i;
    },
    rows = list.map((p, i) => ({ p, i })),
    football = sport === 'football',
    { rows: sorted, head } = useSort(
      rows,
      {
        name: (r) => r.p.name,
        pos: (r) => order(r.p),
        year: (r) => r.p.year,
        height: (r) => r.p.height ?? 0,
        weight: (r) => r.p.weight ?? 0,
        ovr: (r) => r.p.ovr,
        pot: (r) => r.p.pot,
        home: (r) => r.p.country ?? r.p.state ?? '',
      },
      // best players first, like every roster in the game
      { asc: ['pos', 'year'], initial: { key: 'ovr', dir: 'desc' } },
    );
  return (
    <>
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('Player', 'name')}
              {head('Pos', 'pos')}
              {head('Class', 'year')}
              {head('Ht', 'height', 'num col-wide')}
              {football && head('Wt', 'weight', 'num col-wide')}
              {head('Ability', 'ovr', 'num')}
              {head('Potential', 'pot', 'num')}
              {head('Home', 'home', 'col-wide')}
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ p, i }) => (
              <tr key={i}>
                <td>
                  <span className="portrait-cell">
                    <PlayerPortrait
                      subject={p}
                      sport={football ? 'football' : 'basketball'}
                      school={E.activeName(id)}
                      size={30}
                      className="player-portrait"
                    />
                    <span>
                      {edit ? (
                        <button type="button" className="name-link" onClick={() => edit(i)}>
                          {p.name}
                        </button>
                      ) : (
                        p.name
                      )}
                    </span>
                  </span>
                </td>
                <td>{p.pos}</td>
                <td>{classLabel(p.year - 1, false)}</td>
                <td className="num col-wide">{p.height ? E.formatHeight(p.height) : '—'}</td>
                {football && <td className="num col-wide">{p.weight ?? '—'}</td>}
                <td className="num">{p.ovr}</td>
                <td className="num">{p.pot}</td>
                <td className="col-wide">{p.country ?? p.state ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
