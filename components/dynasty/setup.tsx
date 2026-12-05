'use client';
import { Notice } from './overlay';
import { RulesBoard } from './league-rules';
import { PageFrame } from './page-frame';
import { MenuTile, MenuTileGrid } from './menu-tile';
import { SportName } from './sport-icon';
import { SchoolLogo, SchoolName } from './school-logo';
import { useState } from 'react';
import * as CAL from '../../lib/dynasty/calendar';
import type { HSport } from '../../lib/dynasty/hoops/types';
import { SportPicker } from './calendar';
import { ArrowRight, Check, IdCard, Pencil, Plus } from 'lucide-react';
import { schoolColors } from '../../lib/dynasty/school-colors';
import * as E from '../../lib/dynasty/engine';
import * as DIV from '../../lib/dynasty/divisions';
import { SchoolRatingsEditor, startingGradeOf } from './school-ratings';
import { SportGradeChip, SportHead, openingStanding, type SportStanding } from './sport-grade';
import * as TR from '../../lib/dynasty/team-ratings';
import { SchoolCard } from './school-card';
import { Tabs } from './tabs';
import { BackButton, Field, Readout, ReadoutRow, Section, Toggle } from './ui';
import { defaultSchedule } from './schedule-settings';
import {
  AlignmentFields,
  HelpFields,
  defaultLeague,
  type LeagueDraft,
  type Policy,
} from './configuration';
import { ConferenceLogo } from './alignment-board';

import * as HD from '../../lib/dynasty/hoops/data';
import { SaveUniverse, UniversePicker } from './universe-picker';
import { FoundSchool } from './found-school';
import {
  SchoolHero,
  SchoolPicker,
  SchoolRows,
  useSchoolFilter,
  byName,
  type PickerSchool,
} from './school-picker';
import { Grade } from './app-parts';
import { averageGrade, gradeValue } from '../../lib/dynasty/grades';
import { byText } from '../../lib/dynasty/det-math';
import { conferenceStyle } from './showcase';
import * as U from './universes';
import './commissioner.css';
type Props = {
  busy: boolean;
  /** The universe file, or none for the standard universe. */
  base?: E.UniverseFile;
  /** The chosen universe's id in the player's list, or 'standard'. */
  baseId: string;
  onBase: (id: string, file: E.UniverseFile | undefined) => void;
  onCreate: (x: Parameters<typeof E.createWorld>[0]) => void;
  /** Leaves setup for the Dynasty menu. */
  onBack: () => void;
};
export default function Setup({ busy, base, baseId, onBase, onCreate, onBack }: Props) {
  const [conferences, setConferences] = useState(
    () => E.fileAlignment(base, true) ?? E.alignments(true),
  );
  const [ratings, setRatings] = useState<Record<string, E.StartingAttributes>>({}),
    [secondTab, setSecondTab] = useState<'pick' | 'alignment' | 'rules'>('pick'),
    [role, setRole] = useState<'ad' | 'commissioner'>('ad'),
    [step, setStep] = useState(0),
    [user, setUser] = useState(() => schoolIn(conferences, E.activeName('Coral Gables'))),
    [sports, setSports] = useState<CAL.Sport[]>(['football']),
    [hoopsSchool, setHoopsSchool] = useState(() => basketballSchool(E.activeName('Spokane'))),
    [office, setOffice] = useState('c1'),
    [hoopsOffice, setHoopsOffice] = useState(
      () => HD.facts('mbb').conferences.find((c) => c.id === '4')?.short ?? '',
    ),
    [alignmentChanged, setAlignmentChanged] = useState(false),
    [policies, setPolicies] = useState<Record<string, Policy>>({}),
    [league, setLeague] = useState<LeagueDraft>(defaultLeague),
    [rules, setRules] = useState(() => defaultSchedule(base?.year ?? E.BASE_YEAR)),
    [name, setName] = useState(''),
    // An athletic director's dynasty is named after the school until the player names it.
    [named, setNamed] = useState(false),
    [seed] = useState(() => E.uid()),
    [error, setError] = useState(''),
    [building, setBuilding] = useState(false),
    [custom, setCustom] = useState(() => schoolDraft(user)),
    [founding, setFounding] = useState(false),
    [card, setCard] = useState(''),
    /** Commissioner: whether the conference plays a football title game; unset, its own call. */
    [titleGame, setTitleGame] = useState<boolean | undefined>(undefined);
  // FCS is part of football: every FCS school is placed, in its real conference unless moved
  const universe = E.withFcs(conferences),
    names = universe.flatMap((c) => c.teams);
  const filter = useSchoolFilter(),
    rename = (next: string) => {
      setNamed(true);
      setName(next);
    },
    played = CAL.SPORTS.filter((x) => sports.includes(x)),
    gradeIn = (sport: CAL.Sport, school: string) =>
      sport === 'football'
        ? startingGradeOf(school, ratings[school])
        : HD.startingGrade(sport, school),
    rated = (school: string) => sportGrades(played, school, gradeIn),
    standingIn = (sport: CAL.Sport, school: string): SportStanding =>
      openingStanding(sport, school, names, ratings),
    options: PickerSchool[] = E.DATA.schools
      .filter((s) => names.includes(s.name))
      .map((s) => ({
        id: s.name,
        name: s.name,
        detail: s.city + ', ' + s.state,
        ...rated(s.name),
        logo: <img className="school-logo" src={s.logo} alt="" width={36} height={36} />,
        group: universe.find((c) => c.teams.includes(s.name))?.id,
      }))
      .sort(byName),
    pickable = options.filter(filter.matches),
    pick = (school: string) => {
      setUser(school);
      setCustom(schoolDraft(school));
    },
    step1 = (d: number) => {
      if (!pickable.length) return;
      const i = pickable.findIndex((s) => s.id === user);
      pick(pickable[(i + d + pickable.length) % pickable.length].id);
    };
  const f = E.schoolFact(user),
    draft = schoolDraft(user),
    edited = (Object.keys(draft) as (keyof typeof draft)[]).some(
      (k) => custom[k].trim() !== draft[k],
    ),
    built: E.CustomSchool | undefined =
      edited && sports.join() === 'football'
        ? {
            replaces: E.originOf(user),
            name: custom.name.trim(),
            primary: custom.primary,
            secondary: custom.secondary,
            ...(custom.nickname.trim() ? { nickname: custom.nickname.trim() } : {}),
            ...(custom.city.trim() ? { city: custom.city.trim() } : {}),
          }
        : undefined,
    conf = universe.find((c) => c.teams.includes(user)),
    eligible = universe.filter((c) => c.teams.length >= 4),
    run =
      role === 'commissioner' ? eligible.find((c) => c.id === office) || eligible[0] : undefined,
    footballOn = sports.includes('football'),
    hoopsOnly = !footballOn && role === 'ad',
    // with football off, a commissioner runs any of the 32 basketball conferences
    hoopsConfs = footballOn ? [] : HD.facts('mbb').conferences.filter((c) => c.teams.length >= 4),
    hoopsRun =
      role === 'commissioner' && !footballOn
        ? hoopsConfs.find((c) => c.short === hoopsOffice) || hoopsConfs[0]
        : undefined;
  // A power conference skips the title game in a playoff of 12 or more (PS.hostsTitleGame).
  const titleOn =
    titleGame ?? !(run?.tier === 'power' && Number(league.rules.playoffSize ?? 24) >= 12);
  // A commissioner's dynasty is named after the conference until the player names it.
  const title = named
    ? name
    : role === 'commissioner'
      ? ((hoopsRun ?? run)?.name ?? 'Conference')
      : hoopsOnly
        ? hoopsSchool
        : user;
  function valid() {
    try {
      if (role === 'ad' && footballOn && !names.includes(user)) throw Error('Choose a school.');
      E.validateAlignment(universe, names);
      E.validateRules({ year: base?.year ?? E.BASE_YEAR, seed, conferences: universe } as E.World, {
        ...rules,
        seed: rules.seed || seed,
      });
      for (const p of Object.values(policies))
        if (Math.abs(p.weights.equal + p.weights.audience + p.weights.performance - 100) > 0.00001)
          throw Error('Every conference TV payout must total 100%.');
      if (!title.trim()) throw Error('Enter a dynasty name.');
      if (built && role === 'ad') E.validateCustomSchool(built);
      if (role === 'commissioner' && !(footballOn ? run : hoopsRun))
        throw Error('Choose a conference to run.');
      setError('');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }
  function setRatingFor(name: string, v: E.StartingAttributes | undefined) {
    setRatings((all) => {
      const next = { ...all };
      if (v) next[name] = v;
      else delete next[name];
      return next;
    });
  }
  function changeSource(id: string, file: E.UniverseFile | undefined) {
    const schoolId = E.originOf(user);
    const basketballId = E.originOf(hoopsSchool);
    // Read school names and alignment after activating the newly selected universe.
    onBase(id, file);
    const alignment = E.fileAlignment(file, true) ?? E.alignments(true);
    const next = schoolIn(alignment, E.activeName(schoolId));
    if (id !== baseId || next !== user) pick(next);
    setHoopsSchool(basketballSchool(E.activeName(basketballId)));
    setConferences(alignment);
    setAlignmentChanged(false);
    setPolicies({});
    if (id !== baseId) {
      setRatings({});
      setRules(defaultSchedule(file?.year ?? E.BASE_YEAR));
      filter.setQuery('');
      filter.setGroup('');
    }
  }
  // Keep setup on the new school, in its saved universe and with the chosen sports.
  async function founded(file: E.UniverseFile, school: string) {
    const entry = await U.saveUniverse(
      file,
      baseId === 'standard' || alignmentChanged ? undefined : baseId,
    );
    onBase(entry.id, file);
    setConferences(E.fileAlignment(file, true) ?? E.alignments(true));
    setAlignmentChanged(false);
    if (footballOn) pick(school);
    else setHoopsSchool(school);
    filter.setQuery('');
    filter.setGroup('');
    setFounding(false);
  }
  const createSchool = role === 'ad' && (
    <button type="button" onClick={() => setFounding(true)}>
      <Plus size={15} /> Create School
    </button>
  );
  const pickLabel = role === 'commissioner' ? 'Conference' : 'School';
  const picking = step === 1 && secondTab === 'pick';
  function go(next: number) {
    if (next === 2 && step < 2 && !valid()) return;
    if (next === 1 && step === 0) setSecondTab('pick');
    setStep(next);
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="dynasty-setup offline-setup" data-theme="dark">
      <div className="offline-setup-head">
        <BackButton onClick={() => (step === 0 ? onBack() : go(step - 1))} />
        <PageFrame
          title="New Dynasty"
          detail={
            step > 0 ? (role === 'commissioner' ? 'Commissioner' : 'Athletic Director') : undefined
          }
        />
      </div>
      <nav className="setup-steps" aria-label="Dynasty setup">
        {['Setup', pickLabel, 'Review'].map((label, i) => (
          <button
            type="button"
            key={label}
            aria-current={step === i ? 'step' : undefined}
            className={step === i ? 'selected' : i < step ? 'done' : ''}
            onClick={() => go(i)}
          >
            <span>{i < step ? <Check size={16} /> : i + 1}</span>
            {label}
          </button>
        ))}
      </nav>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (step < 2) return go(step + 1);
          if (!valid()) return;
          onCreate({
            name: title,
            user: run ? run.teams[0] : user,
            ...(run ? { commissioner: run.id } : {}),
            seed,
            alignment: universe,
            scheduleRules: { ...rules, seed: rules.seed || seed },
            ...league.rules,
            delegate: league.delegate,
            conferencePolicies: policies,
            ...(Object.keys(ratings).length ? { startingAttributes: ratings } : {}),
            ...(built && !run && footballOn ? { custom: built } : {}),
            ...(sports.join() !== 'football' ? { sports } : {}),
            ...(hoopsOnly ? { hoopsSchool } : {}),
            ...(hoopsRun ? { hoopsConference: hoopsRun.short } : {}),
            ...(run && footballOn ? { titleGame: titleOn } : {}),
            ...(base ? { universe: base } : {}),
          });
        }}
      >
        {step === 0 && (
          <div className="setup-choices">
            <Section title="Mode" className="setup-mode">
              <MenuTileGrid page="mode">
                <MenuTile
                  cover="director"
                  title="Athletic Director"
                  line="Run a School"
                  pressed={role === 'ad'}
                  onClick={() => setRole('ad')}
                />
                <MenuTile
                  cover="commissioner"
                  title="Commissioner"
                  line="Run a Conference"
                  pressed={role === 'commissioner'}
                  onClick={() => setRole('commissioner')}
                />
              </MenuTileGrid>
            </Section>
            <div className="setup-top">
              <UniversePicker consoleTiles value={baseId} file={base} onPick={changeSource} />
              <Section title="Sports">
                <SportPicker
                  consoleTiles
                  commissioner={role === 'commissioner'}
                  value={sports}
                  onChange={setSports}
                />
              </Section>
            </div>
          </div>
        )}
        {step === 1 && (
          <Tabs
            label="Setup options"
            value={secondTab}
            onChange={setSecondTab}
            items={[
              ['pick', pickLabel],
              ...(footballOn ? ([['alignment', 'Conference Alignment']] as const) : []),
              ['rules', 'League Rules'],
            ]}
          />
        )}
        {step === 1 && secondTab !== 'pick' && (
          <div className="setup-rules">
            {footballOn && secondTab === 'alignment' && (
              <section className="universe-alignment">
                <div className="section-heading">
                  <h2>Your conference alignment</h2>
                </div>
                <AlignmentFields
                  conferences={universe}
                  onChange={(cs) => {
                    setConferences(cs);
                    setAlignmentChanged(true);
                  }}
                  policies={policies}
                  onPolicies={setPolicies}
                  ratings={ratings}
                  onRatings={setRatingFor}
                  scheduleRules={rules}
                  onScheduleRules={setRules}
                />
                <SaveUniverse
                  file={base}
                  conferences={conferences}
                  changed={alignmentChanged}
                  onSaved={(id, file) => {
                    onBase(id, file);
                    setAlignmentChanged(false);
                  }}
                />
              </section>
            )}
            {secondTab === 'rules' && (
              <div className="setup-settings">
                <Section title="League Rules">
                  <RulesBoard
                    draft={league.rules}
                    sports={sports}
                    onChange={(key, value) =>
                      setLeague({ ...league, rules: { ...league.rules, [key]: value } })
                    }
                  />
                </Section>
                {role === 'ad' && (
                  <Section title="Recruiting">
                    <HelpFields value={league} onChange={setLeague} />
                  </Section>
                )}
              </div>
            )}
          </div>
        )}
        {picking && role === 'commissioner' && hoopsRun ? (
          <div className="setup-grid">
            <section className="panel">
              <h2>Conference</h2>
              <div className="conference-pick">
                {hoopsConfs.map((c) => (
                  <button
                    type="button"
                    key={c.short}
                    className={hoopsRun.short === c.short ? 'chosen' : ''}
                    onClick={() => setHoopsOffice(c.short)}
                  >
                    <span>
                      <b>{c.name}</b>
                      <small>{`${c.teams.length} Schools`}</small>
                      <ConferenceGrades sports={played} teams={c.teams} gradeIn={gradeIn} />
                    </span>
                  </button>
                ))}
              </div>
            </section>
            <section className="panel setup-summary">
              <SchoolHero
                school={strongest(hoopsRun.teams, played, gradeIn)}
                logo={<SchoolLogo name={strongest(hoopsRun.teams, played, gradeIn)} size={112} />}
                name={hoopsRun.name}
                line={hoopsRun.teams.length + ' Schools'}
                sports={conferenceStandings(
                  played,
                  hoopsRun.teams,
                  hoopsConfs.map((c) => c.teams),
                  gradeIn,
                )}
                stats={[['Avg Basketball Budget', E.money(hoopsBudget(hoopsRun.teams, played))]]}
              />
              <Members teams={hoopsRun.teams} sports={played} gradeIn={gradeIn} />
            </section>
          </div>
        ) : picking && role === 'commissioner' ? (
          <div className="setup-grid">
            <section className="panel">
              <h2>Conference</h2>
              <div className="conference-pick">
                {eligible.map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    className={run?.id === c.id ? 'chosen' : ''}
                    onClick={() => setOffice(c.id)}
                  >
                    <ConferenceLogo conference={c} size={40} />
                    <span>
                      <b>{c.name}</b>
                      <small>{`${c.teams.length} Schools · ${tierName(c)}`}</small>
                      <ConferenceGrades sports={played} teams={c.teams} gradeIn={gradeIn} />
                    </span>
                  </button>
                ))}
              </div>
            </section>
            <section className="panel setup-summary">
              {run && (
                <SchoolHero
                  school=""
                  style={conferenceStyle(run)}
                  logo={<ConferenceLogo conference={run} size={112} />}
                  name={run.name}
                  line={run.teams.length + ' Schools · ' + tierName(run)}
                  sports={conferenceStandings(
                    played,
                    run.teams,
                    eligible.map((c) => c.teams),
                    gradeIn,
                  )}
                  stats={[
                    [
                      'Avg Budget',
                      E.money(
                        average(run.teams.map((t) => E.startingBudget(t, DIV.isFcsTier(run.tier)))),
                      ) + '/yr',
                    ],
                  ]}
                />
              )}
              {run && <Members teams={run.teams} sports={played} gradeIn={gradeIn} />}
            </section>
          </div>
        ) : step === 1 && hoopsOnly ? (
          <HoopsSchoolPicker
            value={hoopsSchool}
            onChange={setHoopsSchool}
            sports={sports}
            create={createSchool}
            onCard={setCard}
          />
        ) : picking ? (
          <div className="setup-grid">
            <Section title="School" actions={createSchool}>
              <SchoolPicker
                schools={options}
                groups={universe}
                value={user}
                onPick={pick}
                filter={filter}
                columns={played.map((sport) => CAL.SPORT_LABEL[sport])}
              />
            </Section>
            <section className="panel setup-summary">
              <SchoolHero
                school={user}
                logo={built && built.name !== user ? E.customLogo(built) : f.logo}
                name={built?.name || user}
                line={(built?.city || f.city) + ', ' + f.state + ' · ' + (conf?.name ?? '')}
                sports={played.map((sp) => standingIn(sp, user))}
                stats={[['Budget', E.money(E.startingBudget(user, conf?.tier === 'fcs')) + '/yr']]}
                step={step1}
                actions={
                  <>
                    <button type="button" onClick={() => setCard(user)}>
                      <IdCard size={16} /> School Card
                    </button>
                    {sports.join() === 'football' && !E.isFoundedSchool(user) && (
                      <button
                        type="button"
                        aria-expanded={building}
                        onClick={() => setBuilding(!building)}
                      >
                        <Pencil size={16} />
                        {` ${building ? 'Close Editor' : 'Edit School'}`}
                      </button>
                    )}
                  </>
                }
              />
              {building && sports.join() === 'football' && (
                <div className="team-builder">
                  <label>
                    School name
                    <input
                      aria-label="School name"
                      maxLength={40}
                      placeholder={user}
                      value={custom.name}
                      onChange={(e) => setCustom({ ...custom, name: e.target.value })}
                    />
                  </label>
                  <div className="field-row">
                    <Field label="Nickname">
                      <input
                        aria-label="School nickname"
                        maxLength={30}
                        placeholder="Nickname"
                        value={custom.nickname}
                        onChange={(e) => setCustom({ ...custom, nickname: e.target.value })}
                      />
                    </Field>
                    <Field label="City">
                      <input
                        aria-label="School city"
                        maxLength={40}
                        placeholder={f.city}
                        value={custom.city}
                        onChange={(e) => setCustom({ ...custom, city: e.target.value })}
                      />
                    </Field>
                  </div>
                  <div className="field-row">
                    <Field label="Primary color">
                      <input
                        type="color"
                        aria-label="Primary color"
                        value={custom.primary}
                        onChange={(e) => setCustom({ ...custom, primary: e.target.value })}
                      />
                    </Field>
                    <Field label="Secondary color">
                      <input
                        type="color"
                        aria-label="Secondary color"
                        value={custom.secondary}
                        onChange={(e) => setCustom({ ...custom, secondary: e.target.value })}
                      />
                    </Field>
                  </div>
                  <h3>Ratings</h3>
                  <SchoolRatingsEditor
                    name={user}
                    value={ratings[user]}
                    onChange={(v) => setRatingFor(user, v)}
                  />
                </div>
              )}
            </section>
          </div>
        ) : null}
        {step === 2 && (
          <section className="panel setup-review">
            <Field label="Dynasty name">
              <input
                aria-label="Dynasty name"
                value={title}
                maxLength={80}
                required
                onChange={(e) => rename(e.target.value)}
              />
            </Field>
            <div className="school-heading">
              {hoopsRun ? (
                <SchoolLogo name={strongest(hoopsRun.teams, played, gradeIn)} size={55} />
              ) : run ? (
                <ConferenceLogo conference={run} size={55} />
              ) : hoopsOnly ? (
                <SchoolLogo name={hoopsSchool} size={55} />
              ) : (
                <img
                  src={built && built.name !== user ? E.customLogo(built) : f.logo}
                  className="school-logo"
                  alt=""
                  width={55}
                  height={55}
                />
              )}
              <div>
                <h2>
                  {run
                    ? (hoopsRun ?? run).name
                    : hoopsOnly
                      ? hoopsSchool
                      : built && built.name !== user
                        ? built.name + ' (renamed ' + user + ')'
                        : user}
                </h2>
                <p>
                  {run
                    ? 'Commissioner'
                    : hoopsOnly
                      ? hoopsConference(hoopsSchool, sports)
                      : conf?.name}
                </p>
              </div>
            </div>
            <div className="setup-review-groups">
              <section>
                <h3>Dynasty</h3>
                <Readout>
                  <ReadoutRow
                    label="Mode"
                    value={role === 'commissioner' ? 'Commissioner' : 'Athletic Director'}
                  />
                  <ReadoutRow
                    label="Sports"
                    value={
                      <span className="sport-names">
                        {sports.map((s) => (
                          <SportName key={s} sport={s} />
                        ))}
                      </span>
                    }
                  />
                  <ReadoutRow
                    label="Universe"
                    value={base ? base.name : 'Standard'}
                    note={
                      footballOn && alignmentChanged ? 'With your conference changes' : undefined
                    }
                  />
                  {base?.season && <ReadoutRow label="Starts" value={E.dropInSummary(base)} />}
                  {role === 'ad' && (
                    <ReadoutRow
                      label="Staff deadline offers"
                      value={league.delegate ? 'On' : 'Off'}
                    />
                  )}
                  {Object.keys(ratings).length > 0 && (
                    <ReadoutRow
                      label="Edited ratings"
                      value={
                        <span className="readout-list">
                          {Object.keys(ratings).map((n) => (
                            <span key={n}>
                              <SchoolName name={n} />
                              {` ${startingGradeOf(n, ratings[n])}`}
                            </span>
                          ))}
                        </span>
                      }
                    />
                  )}
                  {footballOn && (rules.locks?.length || 0) > 0 && (
                    <ReadoutRow
                      label="Locked series"
                      value={
                        <span className="readout-list">
                          {rules.locks!.map((l, i) => (
                            <span key={i}>
                              <SchoolName name={l.away} /> vs <SchoolName name={l.home} />
                            </span>
                          ))}
                        </span>
                      }
                    />
                  )}
                </Readout>
              </section>
            </div>
            {run && footballOn && (
              <section className="setup-review-rules">
                <h3>Conference Rules</h3>
                <Toggle label="Football Title Game" checked={titleOn} onChange={setTitleGame} />
              </section>
            )}
            <section className="setup-review-rules">
              <h3>League Rules</h3>
              <RulesBoard draft={league.rules} sports={sports} />
            </section>
          </section>
        )}
        {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
        {/* the step tabs above go back; the footer only moves forward */}
        <div className="setup-footer">
          <button className="primary" disabled={busy}>
            {`${
              step === 2
                ? 'Start dynasty'
                : step === 1
                  ? 'Review dynasty'
                  : role === 'commissioner'
                    ? 'Pick your conference'
                    : 'Pick your school'
            } `}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
      {card && <SchoolCard school={card} file={base} onClose={() => setCard('')} />}
      {founding && (
        <FoundSchool
          file={base}
          conferences={conferences}
          onFounded={founded}
          onClose={() => setFounding(false)}
        />
      )}
    </div>
  );
}
/** Keep the previous school when it is also in the new universe. */
function schoolIn(alignment: E.Conference[], preferred: string) {
  const schools = E.withFcs(alignment).flatMap((conference) => conference.teams);
  if (schools.includes(preferred)) return preferred;
  const standard = E.activeName('Coral Gables');
  return schools.includes(standard) ? standard : (schools[0] ?? E.DATA.schools[0].name);
}

function basketballSchool(preferred: string) {
  const teams = HD.facts('mbb').teams;
  if (teams[preferred]) return preferred;
  const standard = E.activeName('Spokane');
  return teams[standard] ? standard : Object.keys(teams)[0];
}

/** The editable fields of a school, as it is in the game today. */
function schoolDraft(name: string) {
  const f = E.schoolFact(name) as unknown as { city: string; nickname?: string } | undefined,
    c = schoolColors(name);
  return {
    name,
    nickname: f?.nickname || '',
    city: f?.city || '',
    primary: c.primary,
    secondary: c.secondary,
  };
}

const hoopsSportsOf = (sports: CAL.Sport[]) => sports.filter((x): x is HSport => x === 'mbb');
function hoopsConference(school: string, sports: CAL.Sport[]) {
  const sport = hoopsSportsOf(sports)[0];
  return sport
    ? HD.facts(sport).conferences.find((c) => c.teams.includes(school))?.name
    : undefined;
}

/** With football off, any Division I basketball school can be yours. */
function HoopsSchoolPicker({
  value,
  onChange,
  sports,
  create,
  onCard,
}: {
  value: string;
  onChange: (school: string) => void;
  sports: CAL.Sport[];
  create?: React.ReactNode;
  /** Opens the school's full card. */
  onCard: (school: string) => void;
}) {
  const played = hoopsSportsOf(sports),
    conferences = HD.facts(played[0] ?? 'mbb').conferences,
    // a school must play every chosen sport in Division I
    gradeIn = (sp: CAL.Sport, school: string) =>
      sp === 'football' ? undefined : HD.startingGrade(sp, school),
    options: PickerSchool[] = HD.allSchools()
      .filter((s) => played.every((sp) => HD.facts(sp).teams[s.name]))
      .map((s) => ({
        id: s.name,
        name: s.name,
        detail: s.city + ', ' + s.state,
        keywords: s.mascot,
        ...sportGrades(played, s.name, gradeIn),
        logo: <SchoolLogo name={s.name} size={36} />,
        group: conferences.find((c) => c.teams.includes(s.name))?.id,
      }))
      .sort(byName),
    fact = HD.schoolFact(value),
    filter = useSchoolFilter(),
    shown = options.filter(filter.matches),
    step = (d: number) => {
      if (!shown.length) return;
      const i = shown.findIndex((s) => s.id === value);
      onChange(shown[(i + d + shown.length) % shown.length].id);
    };
  return (
    <div className="setup-grid">
      <Section title="School" actions={create}>
        <SchoolPicker
          schools={options}
          groups={conferences}
          value={value}
          onPick={onChange}
          filter={filter}
          columns={played.map((sport) => CAL.SPORT_LABEL[sport])}
        />
      </Section>
      <section className="panel setup-summary">
        <SchoolHero
          school={value}
          logo={<SchoolLogo name={value} size={112} />}
          name={value}
          line={fact?.city + ', ' + fact?.state + ' · ' + (hoopsConference(value, sports) ?? '')}
          sports={played.map((sp) => openingStanding(sp, value, []))}
          stats={[['Basketball Budget', E.money(hoopsBudget([value], played)) + '/yr']]}
          step={step}
          actions={
            <button type="button" onClick={() => onCard(value)}>
              <IdCard size={16} /> School Card
            </button>
          }
        />
      </section>
    </div>
  );
}

type GradeIn = (sport: CAL.Sport, school: string) => string | undefined;
/** Column heads for a grade per sport, when more than one sport is played. */
const gradeColumns = (sports: CAL.Sport[]) =>
  sports.length > 1 ? sports.map((s) => <SportHead key={s} sport={s} />) : undefined;
/** A list row's ratings: one grade, or a grade badge under each sport's column. */
function sportGrades(sports: CAL.Sport[], school: string, gradeIn: GradeIn) {
  if (sports.length === 1) return { grade: gradeIn(sports[0], school) };
  return {
    stats: sports.map((sp) => (
      <Grade
        key={sp}
        letter={gradeIn(sp, school) ?? '—'}
        title={CAL.SPORT_LABEL[sp] + ' · ' + (gradeIn(sp, school) ?? 'not played')}
      />
    )),
  };
}
/** A conference's grade in each sport (its members' average) and its rank among `field`. */
function conferenceStandings(
  sports: CAL.Sport[],
  teams: string[],
  field: string[][],
  gradeIn: GradeIn,
): SportStanding[] {
  const value = (members: string[], sp: CAL.Sport) =>
    average(members.map((t) => gradeValue(gradeIn(sp, t) ?? '')));
  return sports.map((sp) => {
    const own = value(teams, sp);
    return {
      sport: sp,
      grade: averageGrade(teams.map((t) => gradeIn(sp, t))),
      rank: field.filter((m) => value(m, sp) > own).length + 1,
      of: field.length,
      ratings: TR.averageRatings(teams.map((t) => TR.teamRatings(sp, t))),
    };
  });
}
/** A conference row's strength in each sport. */
function ConferenceGrades(props: { sports: CAL.Sport[]; teams: string[]; gradeIn: GradeIn }) {
  return (
    <span className="conference-grades">
      {props.sports.map((sp) => (
        <SportGradeChip
          key={sp}
          s={{ sport: sp, grade: averageGrade(props.teams.map((t) => props.gradeIn(sp, t))) }}
        />
      ))}
    </span>
  );
}
const strength = (sports: CAL.Sport[], school: string, gradeIn: GradeIn) =>
  sports.reduce((a, sp) => a + gradeValue(gradeIn(sp, school) ?? ''), 0);
/** Members strongest first, ties by name. */
const byStrength = (teams: string[], sports: CAL.Sport[], gradeIn: GradeIn) =>
  [...teams].sort(
    (a, b) => strength(sports, b, gradeIn) - strength(sports, a, gradeIn) || byText(a, b),
  );
const strongest = (teams: string[], sports: CAL.Sport[], gradeIn: GradeIn) =>
  byStrength(teams, sports, gradeIn)[0] ?? '';
/** The picked conference's members as rated rows. */
function Members({
  teams,
  sports,
  gradeIn,
}: {
  teams: string[];
  sports: CAL.Sport[];
  gradeIn: GradeIn;
}) {
  return (
    <SchoolRows
      label="Members"
      columns={gradeColumns(sports)}
      schools={byStrength(teams, sports, gradeIn).map((t) => ({
        id: t,
        name: t,
        ...sportGrades(sports, t, gradeIn),
        logo: <SchoolLogo name={t} size={36} />,
      }))}
    />
  );
}
const tierName = (c: E.Conference) =>
  c.tier === 'power' ? 'Power' : DIV.isFcsTier(c.tier) ? 'FCS' : 'Group of Five';
const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** A school's basketball revenue a season across the sports played, averaged over schools. */
const hoopsBudget = (teams: string[], sports: CAL.Sport[]) =>
  average(
    teams.map((t) =>
      sports
        .filter((sp): sp is HSport => sp !== 'football')
        .reduce((a, sp) => {
          const conf = HD.facts(sp).conferences.find((c) => c.teams.includes(t));
          return a + HD.moneyOf(sp, t, conf?.teams).revenue;
        }, 0),
    ),
  );

/** The review's rule lines for one sport, or for both: what the league picked at setup. */
