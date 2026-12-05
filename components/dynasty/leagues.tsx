'use client';
import { PageFrame } from './page-frame';
import { MenuTile, MenuTileGrid } from './menu-tile';
import { SignInContent, type CredentialsMode } from '../account/sign-in';
import { SportIcon } from './sport-icon';
import { SchoolLogo } from './school-logo';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InviteSheet, inviteFriend } from './friends';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Crown,
  Flag,
  Globe2,
  Lock,
  MessageSquare,
  Plus,
  Send,
  Shield,
  Trash2,
  UserPlus,
  VolumeX,
  Eye,
} from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as Net from '../../lib/dynasty/league-client';
import * as T from '../../lib/dynasty/telemetry';
import { CONF_SLOT, HOOPS_SLOT, leagueMap, slotName } from '../../lib/dynasty/league';
import * as LG from '../../lib/dynasty/league';
import * as STOP from '../../lib/dynasty/stops';
import * as Universes from './universes';
import * as Share from '../../lib/dynasty/universe-share';
import { leagueUniverseFile } from '../../lib/dynasty/universe';
import { UniversePicker } from './universe-picker';
import type { LeagueSession } from './use-league';
import { SportPicker } from './calendar';
import * as CAL from '../../lib/dynasty/calendar';
import './dynasty.css';
import './theme.css';
import './league.css';

import { ConfirmHost, Notice, Sheet, askConfirm } from './overlay';
import { Empty } from './app-parts';
import { SchoolHero, SchoolPicker, type PickerSchool } from './school-picker';
import { openingStanding } from './sport-grade';
import { UniverseEditor } from './universe-editor';
import {
  PublicLeagueDirectory,
  LeagueTileUniverse,
  SportTags,
  when,
  paceLabel,
  samePace,
} from './league-directory';
import { LeagueUniverse, type LeaguePreview } from './league-universe-preview';
import * as HD from '../../lib/dynasty/hoops/data';
import {
  BackButton,
  ChoiceGroup,
  Section,
  Toggle,
  Select,
  Facts,
  Readout,
  StatusFlag,
  Field,
} from './ui';

// Seats are school ids (the game's own names); screens show each in the league universe's names.
const byName = (a: string, b: string) => seat(a).localeCompare(seat(b));
const footballSeats = () => E.alignments(true).flatMap((c) => c.teams.map(E.originOf));
/** Seats in a league without football: every Division I school that plays all its sports. */
const hoopsSeats = (sports: CAL.Sport[]) =>
  HD.allSchools()
    .map((s) => s.name)
    .filter((n) => sports.every((sp) => sp === 'football' || HD.facts(sp).teams[n]))
    .map(E.originOf);
const seatsFor = (sports?: CAL.Sport[]) =>
  (sports?.length && !sports.includes('football') ? hoopsSeats(sports) : footballSeats())
    .slice()
    .sort(byName);
/** Commissioner league seats: conferences with at least four schools, in the league's map. */
const conferencesOf = (alignment?: Net.LeagueAlignment) =>
  leagueMap(alignment)
    .filter((c) => c.teams.length >= 4)
    .map((c) => CONF_SLOT + c.id);
/** Without football, commissioners run basketball conferences instead. */
const hoopsConferences = () =>
  HD.facts('mbb')
    .conferences.filter((c) => c.teams.length >= 4)
    .map((c) => HOOPS_SLOT + E.conferenceOrigin(c.short))
    .sort(byName);
const conferenceSeats = (sports?: CAL.Sport[], alignment?: Net.LeagueAlignment) =>
  sports?.length && !sports.includes('football') ? hoopsConferences() : conferencesOf(alignment);
/** The default seat: a school id, shown in the league's own names. */
const HOME = 'Coral Gables';
/** Set when this device just made a league: its lobby opens the host's school pick. */
const PICK_SEAT = 'cfb-league-pick-seat';
const isConferenceSeat = (s?: string) => !!s?.startsWith(CONF_SLOT);
/** A universe file's conference map as the league stores it. */
const alignmentOf = (file?: E.UniverseFile): Net.LeagueAlignment =>
  file?.alignment?.length ? { name: file.name, conferences: file.alignment } : 'standard';
function seat(s: string, alignment?: Net.LeagueAlignment) {
  return slotName(undefined, s, alignment);
}
const timerLabel = (s: number) =>
  Net.TIMER_OPTIONS.find(([v]) => v === s)?.[1] ??
  (s >= 3600 ? Math.round(s / 3600) + ' hours' : Math.round(s / 60) + ' minutes');
/** The league's pace: a ready-made set of turn timers, or each kind of turn set by hand. */
function TurnTimersField({
  value,
  onChange,
}: {
  value: Net.TurnTimers;
  onChange: (t: Net.TurnTimers) => void;
}) {
  const pace = Net.PACES.find(([, p]) => samePace(p, value))?.[0] ?? 'custom';
  return (
    <div className="field-row league-timers">
      <Field label="Pace">
        <Select
          value={pace}
          onChange={(e) => {
            const p = Net.PACES.find(([n]) => n === e.target.value);
            if (p) onChange(p[1]);
          }}
        >
          {Net.PACES.map(([n]) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
          {pace === 'custom' && <option value="custom">Custom</option>}
        </Select>
      </Field>
      {Net.TURN_KINDS.map(([kind, name, about]) => (
        <Field key={kind} label={name} hint={about}>
          <Select
            value={value[kind]}
            onChange={(e) => onChange({ ...value, [kind]: Number(e.target.value) })}
          >
            {!Net.TIMER_OPTIONS.some(([v]) => v === value[kind]) && (
              <option value={value[kind]}>{timerLabel(value[kind])}</option>
            )}
            {Net.TIMER_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
      ))}
    </div>
  );
}
const localInput = (t: number) => {
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};

export function LeagueShell({
  children,
  consoleStyle = false,
}: {
  children: React.ReactNode;
  consoleStyle?: boolean;
}) {
  if (consoleStyle)
    return (
      <div className="dynasty-app league-page league-console console-menu" data-theme="dark">
        <main className="league-content">{children}</main>
        <ConfirmHost />
      </div>
    );
  return (
    <div className="dynasty-app league-page">
      {/* the game's own header, as on every screen outside a dynasty */}
      <header className="game-header">
        <div className="header-identity">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="game-brand header-brand" href="/" aria-label="College Dynasties main menu">
            <span>
              <Shield size={20} />
            </span>
            <div className="brand-wordmark">
              COLLEGE <b>DYNASTIES</b>
            </div>
          </a>
        </div>
      </header>
      <main className="league-content">{children}</main>
      <ConfirmHost />
    </div>
  );
}

/**
 * A ticking countdown. It keeps its own one-second clock, so only this text redraws each
 * second, not the whole game around it.
 */
function Countdown({
  at,
  offset,
  fallback = '',
}: {
  at: number | null | undefined;
  offset: number;
  fallback?: string;
}) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!at) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [at]);
  return <>{Net.countdown(at ?? null, offset) || fallback}</>;
}

function SchoolSelect({
  value,
  onChange,
  taken = [],
  sports,
  alignment,
  unpicked = false,
  startOpen = false,
  compact = false,
}: {
  value: string;
  onChange: (s: string) => void;
  /** Opens the picker at once (the host's first visit to a new league's lobby). */
  startOpen?: boolean;
  compact?: boolean;
  taken?: string[];
  sports?: CAL.Sport[];
  alignment?: Net.LeagueAlignment;
  /** Nothing chosen yet: no school is shown until the player picks one. */
  unpicked?: boolean;
}) {
  const [picking, setPicking] = useState(startOpen),
    [viewingProfile, setViewingProfile] = useState(false),
    conferences = isConferenceSeat(value),
    map = leagueMap(alignment),
    confOf = (s: string) => map.find((c) => c.teams.some((t) => E.originOf(t) === s)),
    ids = conferences
      ? value.startsWith(HOOPS_SLOT)
        ? hoopsConferences()
        : conferencesOf(alignment)
      : seatsFor(sports),
    options: PickerSchool[] = ids.map((s) => ({
      id: s,
      name: seat(s, alignment),
      detail: conferences ? undefined : confOf(s)?.name,
      grade: conferences ? undefined : E.schoolFact(E.activeName(s))?.grade,
      logo: <SchoolLogo name={E.activeName(s)} size={36} />,
      group: conferences ? undefined : confOf(s)?.id,
      taken: taken.includes(s),
    })),
    f = conferences ? undefined : E.schoolFact(E.activeName(value)),
    conf = confOf(value),
    noun = conferences ? 'conference' : 'school';
  const title = seat(value, alignment);
  const profile = (
    <SchoolHero
      school={f ? E.activeName(value) : ''}
      logo={f?.logo ?? <SchoolLogo name={E.activeName(value)} size={112} />}
      name={title}
      line={conf?.name ?? ''}
      sports={
        f
          ? (sports ?? ['football']).map((sp) =>
              openingStanding(
                sp,
                E.activeName(value),
                ids.filter((x) => !x.startsWith('conf:')).map(E.activeName),
              ),
            )
          : undefined
      }
      stats={f ? [['Budget', E.money(E.startingBudget(value, conf?.tier === 'fcs')) + '/yr']] : []}
    />
  );
  const pick = (
    <button
      type="button"
      className={unpicked ? 'primary' : undefined}
      onClick={() => setPicking(true)}
    >
      {`${unpicked ? 'Pick your ' : 'Change '}${noun}`}
    </button>
  );
  return (
    <div className="league-seat">
      {unpicked ? (
        pick
      ) : compact ? (
        <>
          <div className="league-seat-summary">
            <SchoolLogo name={E.activeName(value)} size={44} />
            <span className="league-seat-name">
              <strong>{title}</strong>
              {conf && <small>{conf.name}</small>}
            </span>
            {f && (
              <button type="button" className="small" onClick={() => setViewingProfile(true)}>
                Ratings and Budget
              </button>
            )}
            {pick}
          </div>
        </>
      ) : (
        <>
          {profile}
          {pick}
        </>
      )}
      {viewingProfile && (
        <Sheet title="Ratings and Budget" close={() => setViewingProfile(false)}>
          {profile}
        </Sheet>
      )}
      {picking && (
        <Sheet title={'Pick your ' + noun} close={() => setPicking(false)}>
          <SchoolPicker
            schools={options}
            groups={conferences ? undefined : map}
            value={value}
            search={conferences ? 'Find a conference…' : 'Find a school…'}
            onPick={(id) => {
              onChange(id);
              setPicking(false);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}

function rememberedCoach() {
  try {
    return localStorage.getItem('cfb-league-coach') || '';
  } catch {
    return '';
  }
}
function rememberCoach(name: string) {
  try {
    localStorage.setItem('cfb-league-coach', name);
  } catch {}
}

function LeagueAuth({
  close,
  onAuthenticated,
}: {
  close: () => void;
  onAuthenticated: () => Promise<void>;
}) {
  const [mode, setMode] = useState<CredentialsMode>('signin');
  return (
    <Sheet
      title={mode === 'signup' ? 'Create Account' : 'Sign In'}
      className="console-menu-overlay console-auth"
      close={close}
    >
      <SignInContent onAuthenticated={onAuthenticated} onModeChange={setMode} />
    </Sheet>
  );
}

/** Browse public leagues, open your own, join by invite code, or create a league. */
export default function LeagueHub({ joinCode }: { joinCode?: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof Net.listLeagues>> | null>(null),
    [error, setError] = useState(''),
    [creating, setCreating] = useState(false),
    [joining, setJoining] = useState(false),
    [auth, setAuth] = useState<'create' | 'code' | 'invite' | 'signin' | null>(
      joinCode ? 'invite' : null,
    ),
    [codeProblem, setCodeProblem] = useState(''),
    [code, setCode] = useState(joinCode || ''),
    [viewing, setViewing] = useState<LeaguePreview>();
  const load = useCallback(() => Net.listLeagues().then(setData, (e) => setError(e.message)), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!joinCode || !data?.signedIn) return;
    Net.findByCode(joinCode).then(
      (r) => (window.location.href = '/league/' + r.id + '?code=' + encodeURIComponent(joinCode)),
      (e) => setError(e.message),
    );
  }, [joinCode, data?.signedIn]);
  function action(next: 'create' | 'code') {
    if (!data?.signedIn) return setAuth(next);
    if (next === 'create') {
      setCreating(true);
      window.scrollTo({ top: 0 });
    } else {
      setCodeProblem('');
      setJoining(true);
    }
  }
  async function authenticated() {
    const updated = await Net.listLeagues();
    setData(updated);
    setError('');
    if (auth === 'create') {
      setCreating(true);
      window.scrollTo({ top: 0 });
    }
    if (auth === 'code') {
      setCodeProblem('');
      setJoining(true);
    }
    setAuth(null);
  }
  async function openCode(e: React.FormEvent) {
    e.preventDefault();
    setCodeProblem('');
    try {
      const r = await Net.findByCode(code);
      window.location.href =
        '/league/' + r.id + '?code=' + encodeURIComponent(code.trim().toUpperCase());
    } catch (err) {
      setCodeProblem((err as Error).message);
    }
  }
  if (creating)
    return (
      <LeagueShell consoleStyle>
        <CreateLeague cancel={() => setCreating(false)} />
      </LeagueShell>
    );
  const view = (l: LeaguePreview) => {
    E.activateSchools([], true);
    setViewing(l);
  };
  return (
    <LeagueShell consoleStyle>
      <div className="league-hub">
        <BackButton href="/?menu=dynasty" />
        <PageFrame
          title="Online Leagues"
          actions={
            <>
              {data && !data.signedIn && <button onClick={() => setAuth('signin')}>Sign In</button>}
              <button onClick={() => action('code')}>Join with a Code</button>
              <button className="primary" onClick={() => action('create')}>
                Create League
              </button>
            </>
          }
        />
        {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
        {auth && !data?.signedIn && (auth !== 'invite' || data) && (
          <LeagueAuth close={() => setAuth(null)} onAuthenticated={authenticated} />
        )}
        <div className="league-directory">
          {data?.signedIn && (
            <Section title="My Leagues" className="league-mine">
              {data.mine.length === 0 && <Empty>No leagues joined.</Empty>}
              <div className="league-cards">
                {data.mine.map((l) => (
                  <article className="league-tile" key={l.id}>
                    <a className="league-card" href={'/league/' + l.id}>
                      <SchoolLogo name={E.activeName(l.school)} size={44} />
                      <div>
                        <b>{l.name}</b>
                        <span className="league-list-meta">
                          <span className="league-stage-tag">
                            {l.visibility === 'public' ? 'Public' : 'Private'}
                          </span>
                          <SportTags sports={l.sports} />
                        </span>
                        <span>
                          {`${seat(l.school, l.alignment)} · ${l.members}/${l.maxPlayers} ${isConferenceSeat(l.school) ? 'commissioners' : 'athletic directors'}`}
                        </span>
                        <Facts
                          items={[
                            l.status === 'open'
                              ? 'In the lobby'
                              : l.status === 'closed'
                                ? 'Closed'
                                : l.stepLabel || 'In season',
                            l.status === 'active' &&
                              !!l.deadline && { label: 'Due', value: when(l.deadline) },
                          ]}
                        />
                        {l.status === 'active' && (
                          <StatusFlag tone={l.ready ? 'positive' : 'warning'}>
                            {l.ready ? 'Submitted' : 'Your move'}
                          </StatusFlag>
                        )}
                      </div>
                      <ArrowRight size={16} aria-hidden="true" />
                    </a>
                    <LeagueTileUniverse universe={l.universe} onView={() => view(l)} />
                  </article>
                ))}
              </div>
            </Section>
          )}
          <PublicLeagueDirectory signedIn={!!data?.signedIn} onView={view} />
        </div>
        {viewing && <LeagueUniverse league={viewing} onBack={() => setViewing(undefined)} />}
        {joining && (
          <Sheet
            title="Join with a Code"
            close={() => setJoining(false)}
            actions={
              <button
                className="primary"
                type="submit"
                form="league-code"
                disabled={code.trim().length !== 8}
              >
                Join
              </button>
            }
          >
            <form id="league-code" className="league-code" onSubmit={openCode}>
              {codeProblem && (
                <div role="status">
                  <StatusFlag tone="negative">{codeProblem}</StatusFlag>
                </div>
              )}
              <input
                aria-label="Invite code"
                placeholder="K7M2QX9P"
                value={code}
                maxLength={8}
                autoFocus
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </form>
          </Sheet>
        )}
      </div>
    </LeagueShell>
  );
}

function validLeagueStart(starts: number) {
  const now = Date.now();
  return Number.isFinite(starts) && starts >= now - 60000 && starts <= now + 30 * 86400000;
}

function CreateLeague({ cancel }: { cancel: () => void }) {
  const [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [visibility, setVisibility] = useState<'private' | 'public'>('private'),
    [commissioner, setCommissioner] = useState(false),
    [base, setBase] = useState<{ id: string; file?: E.UniverseFile }>({ id: 'standard' }),
    [sports, setSports] = useState<CAL.Sport[]>(['football']),
    [name, setName] = useState('Saturday Night League'),
    [member, setMember] = useState(rememberedCoach),
    [minPlayers, setMinPlayers] = useState('2'),
    [maxPlayers, setMaxPlayers] = useState('8'),
    [startAt, setStartAt] = useState(() => localInput(Date.now() + 86400000)),
    [timers, setTimers] = useState<Net.TurnTimers>(Net.PACES[0][1]),
    [problem, setProblem] = useState(''),
    alignment = alignmentOf(base.file),
    mode = commissioner ? 'Commissioner' : 'Athletic Director',
    min = Number(minPlayers),
    max = Number(maxPlayers),
    starts = new Date(startAt).getTime();
  function go(next: number) {
    setProblem('');
    setStep(next);
    window.scrollTo({ top: 0 });
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (step === 0) return go(1);
    const missing = !name.trim()
      ? 'Name your league.'
      : !member.trim()
        ? 'Choose a name to show other members.'
        : !Number.isInteger(max) || max < 2 || max > 32
          ? 'Leagues hold 2 to 32 members.'
          : !Number.isInteger(min) || min < 2 || min > max
            ? 'Choose a minimum between 2 and the league size.'
            : visibility === 'public' && !validLeagueStart(starts)
              ? 'Choose a public start time within the next 30 days.'
              : '';
    if (missing) {
      if (step === 2) go(1);
      setProblem(missing);
      return;
    }
    if (step === 1) return go(2);
    setBusy(true);
    Net.offerDeviceNotices();
    try {
      const coach = member.trim();
      rememberCoach(coach);
      E.activateSchools(
        [],
        true,
        base.file ? E.universeOf(leagueUniverseFile(base.file)) : undefined,
      );
      // a starting seat of the league's kind: the host picks their own in the lobby, like
      // everyone else
      const school = commissioner
        ? conferenceSeats(sports, alignment)[0]
        : (seatsFor(sports)[0] ?? HOME);
      const footballConferences =
          base.file && sports.includes('football')
            ? E.withFcs(leagueMap(alignment)).filter((c) => c.teams.length)
            : [],
        fcs = footballConferences.some((c) => c.tier === 'fcs'),
        fbs = footballConferences.some((c) => c.tier !== 'fcs'),
        footballField = fbs && fcs ? 'mixed' : fbs ? 'fbs' : fcs ? 'fcs' : undefined;
      const r = await Net.createLeague({
        name: name.trim(),
        visibility,
        minPlayers: min,
        maxPlayers: max,
        timers,
        startAt: visibility === 'public' ? starts : null,
        coach,
        school,
        sports,
        ...(base.file ? { universe: base.file, footballField } : {}),
      });
      T.track(
        'league_created',
        [visibility, sports.join('+'), base.file ? 'universe' : 'standard'].join(' · '),
      );
      try {
        sessionStorage.setItem(PICK_SEAT, r.id);
      } catch {
        // the lobby's Pick button still works
      }
      window.location.assign('/league/' + r.id);
    } catch (err) {
      setProblem((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="dynasty-setup league-setup">
      <div className="offline-setup-head">
        <BackButton onClick={() => (step === 0 ? cancel() : go(step - 1))} disabled={busy} />
        <PageFrame title="Create League" detail={step > 0 ? mode : undefined} />
      </div>
      <nav className="setup-steps" aria-label="League setup">
        {['Setup', 'League Details', 'Review'].map((label, i) => (
          <button
            type="button"
            key={label}
            className={step === i ? 'selected' : i < step ? 'done' : ''}
            aria-current={step === i ? 'step' : undefined}
            disabled={busy || i > step}
            onClick={() => go(i)}
          >
            <span>{i < step ? <Check size={16} aria-label="Completed" /> : i + 1}</span>
            {label}
          </button>
        ))}
      </nav>
      <form onSubmit={submit} noValidate>
        {problem && (
          <Notice title="Couldn’t Do That" message={problem} close={() => setProblem('')} />
        )}
        {step === 0 && (
          <div className="setup-choices">
            <Section title="Mode">
              <MenuTileGrid page="mode">
                <MenuTile
                  cover="director"
                  title="Athletic Director"
                  line="Each Member Runs a School"
                  pressed={!commissioner}
                  onClick={() => setCommissioner(false)}
                />
                <MenuTile
                  cover="commissioner"
                  title="Commissioner"
                  line="Each Member Runs a Conference"
                  pressed={commissioner}
                  onClick={() => setCommissioner(true)}
                />
              </MenuTileGrid>
            </Section>
            <div className="setup-top">
              <UniversePicker
                consoleTiles
                value={base.id}
                file={base.file}
                onPick={(id, file) => {
                  E.activateSchools(
                    [],
                    true,
                    file ? E.universeOf(leagueUniverseFile(file)) : undefined,
                  );
                  setBase({ id, file });
                }}
              />
              <Section title="Sports">
                <SportPicker
                  consoleTiles
                  commissioner={commissioner}
                  value={sports}
                  onChange={setSports}
                />
              </Section>
            </div>
          </div>
        )}
        {step === 1 && (
          <div className="setup-choices league-settings-step">
            <Section title="League Details">
              <div className="field-row">
                <Field label="League name">
                  <input
                    name="name"
                    required
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
                <Field label="Your display name">
                  <input
                    name="member"
                    required
                    maxLength={40}
                    value={member}
                    onChange={(e) => setMember(e.target.value)}
                  />
                </Field>
              </div>
              <ChoiceGroup label="Who can join">
                <div className="league-visibility" role="group" aria-label="Who can join">
                  {(
                    [
                      ['private', Lock, 'Private', 'Invite friends with a code or link.'],
                      ['public', Globe2, 'Public', 'Anyone can join until it fills.'],
                    ] as const
                  ).map(([v, Icon, title, description]) => (
                    <button
                      type="button"
                      aria-pressed={visibility === v}
                      key={v}
                      className={visibility === v ? 'chosen' : ''}
                      onClick={() => setVisibility(v)}
                    >
                      <Icon size={18} />
                      <b>{title}</b>
                      <small>{description}</small>
                    </button>
                  ))}
                </div>
              </ChoiceGroup>
              <div className="field-row">
                <Field label="Members needed to start">
                  <input
                    name="minPlayers"
                    type="number"
                    min={2}
                    max={32}
                    value={minPlayers}
                    onChange={(e) => setMinPlayers(e.target.value)}
                    required
                  />
                </Field>
                <Field label="League size">
                  <input
                    name="maxPlayers"
                    type="number"
                    min={2}
                    max={32}
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(e.target.value)}
                    required
                  />
                </Field>
              </div>
              {visibility === 'public' && (
                <Field label="Scheduled start">
                  <input
                    type="datetime-local"
                    value={startAt}
                    onChange={(e) => setStartAt(e.target.value)}
                    required
                  />
                </Field>
              )}
            </Section>
            <Section title="Turn Timers">
              <TurnTimersField value={timers} onChange={setTimers} />
            </Section>
          </div>
        )}
        {step === 2 && (
          <div className="setup-choices league-settings-step">
            <Section title={name.trim()}>
              <Readout
                items={[
                  { label: 'Mode', value: mode },
                  { label: 'Universe', value: base.file?.name ?? 'Standard Universe' },
                  { label: 'Sports', value: <SportTags sports={sports} /> },
                  { label: 'Host', value: member.trim() },
                  { label: 'Visibility', value: visibility === 'public' ? 'Public' : 'Private' },
                  { label: 'Minimum to start', value: min },
                  { label: 'League size', value: max },
                  ...(visibility === 'public'
                    ? [{ label: 'Scheduled start', value: when(starts) }]
                    : []),
                ]}
              />
            </Section>
            <Section title="Turn Timers">
              <Readout
                items={Net.TURN_KINDS.map(([kind, label]) => ({
                  label,
                  value: timerLabel(timers[kind]),
                }))}
              />
            </Section>
          </div>
        )}
        <div className="setup-footer">
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Creating…' : ['League Details', 'Review League', 'Create League'][step]}
            {!busy && step < 2 && <ArrowRight size={17} />}
          </button>
        </div>
      </form>
    </div>
  );
}

function MemberList({ league, compact = false }: { league: LeagueSession; compact?: boolean }) {
  const s = league.state!,
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      <ul className={'league-members' + (compact ? ' compact' : '')}>
        {s.members.map((m) => (
          <li key={m.school} className={m.me ? 'me' : ''}>
            <span
              className={'league-presence' + (m.online ? ' online' : '')}
              title={m.online ? 'Online' : 'Away'}
            />
            <SchoolLogo name={E.activeName(m.school)} size={compact ? 22 : 30} />
            <span className="league-member-name">
              <b>{seat(m.school, s.league.alignment)}</b>
              <small>
                {m.coach}
                {m.commissioner && (
                  <>
                    {` · `}
                    <Crown size={11} /> league host
                  </>
                )}
              </small>
            </span>
            {s.me && s.league.status === 'active' && (
              <span className={'league-ready' + (m.ready ? ' yes' : '')}>
                {m.ready ? (
                  <>
                    <Check size={13} /> Submitted
                  </>
                ) : (
                  'Still deciding'
                )}
              </span>
            )}
            {!compact && s.league.commissioner && !m.me && (
              <button
                className="text-link"
                disabled={busy}
                onClick={async () => {
                  if (
                    !(await askConfirm({
                      title: 'Remove ' + m.coach + '?',
                      message: seat(m.school, s.league.alignment) + ' goes back to the CPU.',
                      confirm: 'Remove',
                      danger: true,
                    }))
                  )
                    return;
                  setBusy(true);
                  setError('');
                  await Net.removeMember(s.league.id, m.school).catch((e) => setError(e.message));
                  await league.refresh();
                  setBusy(false);
                }}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The league's Invite button: code, link and friends in a sheet, while seats are open. */
function InviteButton({
  league,
  className,
  children,
}: {
  league: LeagueSession;
  className?: string;
  children?: React.ReactNode;
}) {
  const s = league.state!,
    [open, setOpen] = useState(false);
  if (!s.me || !s.league.inviteCode || s.members.length >= s.league.maxPlayers) return null;
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        {children ?? (
          <>
            <UserPlus size={15} /> Invite
          </>
        )}
      </button>
      {open && (
        <InviteSheet
          title={'Invite to ' + s.league.name}
          code={s.league.inviteCode}
          link={window.location.origin + '/leagues?join=' + s.league.inviteCode}
          invite={(username) => inviteFriend(username, { league: s.league.id }).then(() => {})}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Pre-season lobby, and the join screen for anyone who opens a league link. */
/**
 * The league's universe: this device's copy of the exact file, or one copied from a member's
 * device (the server never has it), made active so every name on the page reads as the league
 * does. Once this device has it, it offers copies to players who still need one while the lobby is
 * open.
 */
function useLeagueBase(
  id: string | undefined,
  code: string | undefined,
  base: { name: string; key: string } | null | undefined,
  open: boolean,
) {
  const [loaded, setLoaded] = useState<{ key: string; file: E.UniverseFile }>(),
    [copy, setCopy] = useState<Share.CopyStatus | null>(null),
    [failed, setFailed] = useState<{ key: string; message: string }>(),
    key = base?.key,
    file = key && loaded?.key === key ? loaded.file : null,
    error = key && failed?.key === key ? failed.message : '';
  useEffect(() => {
    if (!id) return;
    if (!key) {
      E.activateSchools([], true);
      return;
    }
    const stop = new AbortController();
    Universes.sharedUniverse({ league: id, code }, key, (c) => setCopy(c), stop.signal)
      .then((f) => {
        if (stop.signal.aborted) return;
        E.activateSchools([], true, E.universeOf(leagueUniverseFile(f)));
        setLoaded({ key, file: f });
        setCopy(null);
      })
      .catch((e: Error) => !stop.signal.aborted && setFailed({ key, message: e.message }));
    return () => stop.abort();
  }, [id, code, key]);
  useEffect(() => {
    if (!id || !file || !open) return;
    const seed = new Share.UniverseSeed({ league: id, code }, file);
    return () => seed.close();
  }, [id, code, file, open]);
  return { file, copy, error };
}
/** Where the league's universe copy stands, in a line. */
function copyLine(base: LeagueBase) {
  if (base.file || !base.copy) return null;
  return base.copy.state === 'waiting'
    ? 'Waiting for a member who has it to come online. Their device sends you a copy.'
    : `Copying it from a member’s device… ${Math.round(base.copy.progress * 100)}%`;
}
type LeagueBase = ReturnType<typeof useLeagueBase>;

/** The league's universe, picked when the league was created: members look through it here. */
function LeagueBasePanel({
  league,
  base,
  onView,
}: {
  league: LeagueSession;
  base: LeagueBase;
  onView: () => void;
}) {
  const L = league.state!.league;
  return (
    <div className="league-base">
      <div className="section-label">UNIVERSE</div>
      <div className="league-base-row">
        <p>
          <b>{L.base ? L.base.name : 'Standard universe'}</b>
          {L.base && !base.file && copyLine(base) && <small>{copyLine(base)}</small>}
        </p>
        <button type="button" disabled={!!L.base && !base.file} onClick={onView}>
          <Eye size={16} /> View
        </button>
      </div>
      {base.error && <StatusFlag tone="negative">{base.error}</StatusFlag>}
    </div>
  );
}

/** An in-season member's league while this device loads the season (the game opens after). */
export function LeagueLoading({ league }: { league: LeagueSession }) {
  const s = league.state!,
    error = league.error;
  return (
    <LeagueShell>
      <div className="league-loading" role="status">
        <SchoolLogo name={E.activeName(s.me!.school)} size={72} />
        <h1>{s.league.name}</h1>
        {error ? (
          <>
            <StatusFlag tone="negative">{error}</StatusFlag>
            <button
              className="primary"
              onClick={() => {
                league.clearError();
                void league.rebuildView();
              }}
            >
              Try again
            </button>
          </>
        ) : (
          <p className="muted">
            <span className="spinner" />
            {` ${league.working || 'Loading the season…'}`}
          </p>
        )}
      </div>
    </LeagueShell>
  );
}

export function LeagueLobby({ league, code }: { league: LeagueSession; code?: string }) {
  const s = league.state;
  const taken = useMemo(() => s?.members.map((m) => m.school) ?? [], [s]);
  const base = useLeagueBase(s?.league.id, code, s?.league.base, s?.league.status === 'open');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [viewing, setViewing] = useState(false),
    [signingIn, setSigningIn] = useState(false),
    // the host of a league this device just made picks their school first, in the lobby
    [newHost] = useState(() => {
      try {
        if (sessionStorage.getItem(PICK_SEAT) !== league.id) return false;
        sessionStorage.removeItem(PICK_SEAT);
        return true;
      } catch {
        return false;
      }
    });
  if (!s)
    return (
      <LeagueShell consoleStyle>
        <div className="offline-setup-head">
          <BackButton href="/leagues" />
          <PageFrame title="League Lobby" />
        </div>
        {league.error ? <Empty>{league.error}</Empty> : <p role="status">Loading league…</p>}
        {league.error === 'Sign in to play online leagues.' && (
          <button className="primary" onClick={() => setSigningIn(true)}>
            Sign In
          </button>
        )}
        {signingIn && (
          <LeagueAuth
            close={() => setSigningIn(false)}
            onAuthenticated={async () => {
              league.clearError();
              await league.refresh();
              setSigningIn(false);
            }}
          />
        )}
      </LeagueShell>
    );
  if (viewing && (!s.league.base || base.file))
    return (
      <LeagueShell>
        <UniverseEditor
          file={base.file ?? undefined}
          readOnly
          onBack={() => {
            setViewing(false);
            window.scrollTo({ top: 0 });
          }}
        />
      </LeagueShell>
    );
  const L = s.league,
    counting = L.visibility === 'public' && !!L.startAt && s.now < L.startAt,
    ready = s.members.filter((m) => m.ready).length,
    remaining = s.members.length - ready,
    waitingForReady =
      L.visibility === 'private' && s.members.length >= L.minPlayers && remaining > 0,
    act = async (f: () => Promise<unknown>) => {
      setBusy(true);
      setError('');
      try {
        await f();
        await league.refresh();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    };
  return (
    <LeagueShell consoleStyle>
      <div className="offline-setup-head">
        <BackButton href="/leagues" />
        <PageFrame
          title={L.name}
          detail={
            <>
              <Facts
                items={[
                  L.visibility === 'public' ? 'Public league' : 'Private league',
                  L.status === 'open' ? 'Lobby' : 'In season',
                  paceLabel(L.timers),
                  L.status !== 'open' && {
                    label: isConferenceSeat(s.members[0]?.school)
                      ? 'Commissioners'
                      : 'Athletic directors',
                    value: s.members.length + '/' + L.maxPlayers,
                  },
                ]}
              />{' '}
              <SportTags sports={L.sports} />
            </>
          }
        />
      </div>
      {(error || league.error) && (
        <Notice
          title="Couldn’t Do That"
          message={error || league.error}
          close={() => {
            setError('');
            league.clearError();
          }}
        />
      )}
      {league.working && (
        <div className="league-working" role="status">
          <span className="spinner" />
          {` ${league.working}`}
        </div>
      )}
      {L.status === 'open' && (
        <div className="lobby-stage">
          <div className="lobby-stage-head">
            <div>
              <h2>Season Start</h2>
              <p>
                {L.advancing
                  ? 'Building the league…'
                  : waitingForReady
                    ? 'Waiting for ' +
                      remaining +
                      (remaining === 1 ? ' member to ready up' : ' members to ready up')
                    : s.reason}
              </p>
            </div>
            <div className="lobby-countdown">
              <small>{counting ? 'Starts in' : 'Members ready'}</small>
              <b>
                {counting ? (
                  <Countdown at={L.startAt!} offset={league.offset} />
                ) : (
                  ready + '/' + s.members.length
                )}
              </b>
            </div>
          </div>
          <div className="lobby-first-actions">
            <Section title={s.me ? 'Your Seat' : 'Join the League'}>
              {s.me ? (
                <>
                  <SchoolSelect
                    value={s.me.school}
                    startOpen={newHost}
                    compact
                    taken={taken}
                    sports={L.sports}
                    alignment={L.alignment}
                    onChange={(v) => act(() => Net.changeSchool(L.id, v))}
                  />
                  <div className="action-row lobby-ready-actions">
                    <button
                      className={s.me.ready ? '' : 'primary'}
                      disabled={busy || L.advancing || (!!L.base && !base.file && !s.me.ready)}
                      onClick={() => act(() => league.toggleReady(!s.me!.ready))}
                    >
                      {s.me.ready ? 'Not ready yet' : 'Ready to start'}
                    </button>
                    <InviteButton league={league} />
                    {L.commissioner && (
                      <button
                        disabled={
                          busy ||
                          L.advancing ||
                          s.members.length < L.minPlayers ||
                          (L.visibility === 'public' && s.members.length < L.maxPlayers)
                        }
                        onClick={() => act(league.forceStep)}
                        title={
                          L.visibility === 'public'
                            ? 'Public leagues can start early once full.'
                            : undefined
                        }
                      >
                        Start the league now
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <JoinForm league={league} code={code} taken={taken} base={base} />
              )}
            </Section>
          </div>
          <div className="lobby-members-heading">
            <h2>Members</h2>
            <span>{`${s.members.length} / ${L.maxPlayers}`}</span>
          </div>
          <div className="lobby-seats">
            {s.members.map((m) => (
              <div key={m.school} className={'lobby-seat' + (m.ready ? ' is-ready' : '')}>
                <SchoolLogo name={E.activeName(m.school)} size={56} />
                <b>{seat(m.school, L.alignment)}</b>
                <small className="lobby-coach">
                  {m.commissioner && <Crown size={11} aria-label="League host" />}
                  {m.coach}
                </small>
                <small>
                  <i aria-hidden="true" />
                  {` ${m.ready ? 'Ready' : 'Not ready'}`}
                </small>
                {L.commissioner && !m.me && (
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await askConfirm({
                          title: 'Remove ' + m.coach + '?',
                          message: seat(m.school, L.alignment) + ' goes back to the CPU.',
                          confirm: 'Remove',
                          danger: true,
                        })
                      )
                        act(() => Net.removeMember(L.id, m.school));
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            {Array.from({ length: Math.max(0, L.maxPlayers - s.members.length) })
              .slice(0, 6)
              .map((_, i) =>
                s.me && L.inviteCode ? (
                  <InviteButton key={'open' + i} league={league} className="lobby-seat is-open">
                    <span aria-hidden="true">
                      <Plus size={24} />
                    </span>
                    <b>Invite</b>
                  </InviteButton>
                ) : (
                  <div key={'open' + i} className="lobby-seat is-open">
                    <span aria-hidden="true">?</span>
                    <b>Open seat</b>
                  </div>
                ),
              )}
          </div>
        </div>
      )}
      <div className={'league-lobby' + (L.status === 'open' ? ' is-open' : '')}>
        {L.status !== 'open' && (
          <section className="panel">
            <div className="section-label">MEMBERS</div>
            <MemberList league={league} />
          </section>
        )}
        <section className="panel league-side">
          <h2>{L.commissioner ? 'Host Settings' : 'League Details'}</h2>
          <LeagueBasePanel
            league={league}
            base={base}
            onView={() => {
              setViewing(true);
              window.scrollTo({ top: 0 });
            }}
          />
          {s.me && (
            <>
              <LeagueReminders id={L.id} />
              {L.commissioner && <LeagueSettings league={league} />}
              <button
                className="danger"
                disabled={busy}
                onClick={async () => {
                  if (
                    !(await askConfirm(
                      s.members.length === 1
                        ? {
                            title: 'Leave and delete this league?',
                            confirm: 'Delete league',
                            danger: true,
                          }
                        : {
                            title: 'Leave this league?',
                            message: 'Your school goes back to the CPU.',
                            confirm: 'Leave',
                            danger: true,
                          },
                    ))
                  )
                    return;
                  act(() => Net.leaveLeague(L.id)).then(() => (window.location.href = '/leagues'));
                }}
              >
                Leave League
              </button>
            </>
          )}
          {!s.me && L.status !== 'open' && (
            <JoinForm league={league} code={code} taken={taken} base={base} />
          )}
        </section>
        {s.me && (
          <section className="panel league-board-panel">
            <div className="section-label">
              LEAGUE CHAT <MessageSquare size={15} />
            </div>
            <LeagueBoard id={L.id} alignment={L.alignment} />
          </section>
        )}
      </div>
    </LeagueShell>
  );
}

function JoinForm({
  league,
  code,
  taken,
  base,
}: {
  league: LeagueSession;
  code?: string;
  taken: string[];
  base: LeagueBase;
}) {
  const s = league.state!,
    [school, setSchool] = useState(
      () =>
        (isConferenceSeat(taken[0])
          ? taken[0].startsWith(HOOPS_SLOT)
            ? hoopsConferences()
            : conferencesOf(s.league.alignment)
          : seatsFor(s.league.sports)
        ).find((n) => !taken.includes(n)) || HOME,
    ),
    [picked, setPicked] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (s.members.length >= s.league.maxPlayers) return <p className="muted">This league is full.</p>;
  return (
    <form
      className="league-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const coach = String(new FormData(e.currentTarget).get('member'));
        rememberCoach(coach);
        setBusy(true);
        Net.offerDeviceNotices();
        try {
          await Net.joinLeague(s.league.id, { coach, school, code });
          T.track('league_joined', s.league.visibility ?? '');
          await league.refresh();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {s.league.status !== 'open' && <div className="section-label">JOIN THIS LEAGUE</div>}
      {s.league.status === 'active' && (
        <p className="muted">
          {isConferenceSeat(school)
            ? 'This league is in season. You take over your conference office at the next step.'
            : 'This league is in season. You take over your school from the CPU at the next step.'}
        </p>
      )}
      <label>
        Your name
        <input name="member" required maxLength={40} defaultValue={rememberedCoach()} />
      </label>
      <SchoolSelect
        value={school}
        onChange={(v) => {
          setSchool(v);
          setPicked(true);
        }}
        unpicked={!picked}
        compact={s.league.status === 'open'}
        taken={taken}
        sports={s.league.sports}
        alignment={s.league.alignment}
      />
      {s.league.base && (
        <p className="muted">
          This league plays <b>{s.league.base.name}</b>
          {`. `}
          {base.file ? 'Your copy is in My universes.' : copyLine(base)}
        </p>
      )}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      {picked && (
        <button
          className="primary"
          disabled={busy || taken.includes(school) || (!!s.league.base && !base.file)}
        >
          {busy ? 'Joining…' : 'Join as ' + seat(school, s.league.alignment)}
        </button>
      )}
    </form>
  );
}

function LeagueSettings({ league }: { league: LeagueSession }) {
  const L = league.state!.league,
    [open, setOpen] = useState(false),
    [error, setError] = useState(''),
    [timers, setTimers] = useState(L.timers);
  if (!open) return <button onClick={() => setOpen(true)}>League Settings</button>;
  return (
    <form
      className="league-form league-settings"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        try {
          await Net.updateLeague(L.id, {
            name: String(f.get('name')),
            timers,
            ...(L.status === 'open'
              ? {
                  minPlayers: Number(f.get('minPlayers')),
                  maxPlayers: Number(f.get('maxPlayers')),
                  ...(L.visibility === 'public'
                    ? { startAt: new Date(String(f.get('startAt'))).getTime() }
                    : {}),
                }
              : {}),
          });
          setOpen(false);
          await league.refresh();
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <label>
        League name
        <input name="name" defaultValue={L.name} maxLength={60} required />
      </label>
      <TurnTimersField value={timers} onChange={setTimers} />
      {L.status === 'open' && (
        <div className="field-row">
          <Field label="Needed to start">
            <input name="minPlayers" type="number" min={2} max={32} defaultValue={L.minPlayers} />
          </Field>
          <Field label="League size">
            <input name="maxPlayers" type="number" min={2} max={32} defaultValue={L.maxPlayers} />
          </Field>
        </div>
      )}
      {L.status === 'open' && L.visibility === 'public' && (
        <label>
          Expected start
          <input
            name="startAt"
            type="datetime-local"
            defaultValue={localInput(L.startAt || league.state!.now)}
          />
        </label>
      )}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      <div className="action-row">
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button className="primary">Save</button>
      </div>
      {L.status === 'open' && (
        <button
          type="button"
          className="danger"
          onClick={async () => {
            if (
              !(await askConfirm({
                title: 'Delete this league for everyone?',
                confirm: 'Delete league',
                danger: true,
              }))
            )
              return;
            await Net.deleteLeague(L.id).catch((e) => setError(e.message));
            window.location.href = '/leagues';
          }}
        >
          Delete League
        </button>
      )}
    </form>
  );
}

/** In-season strip: the step, the shared timer, who is ready, and your ready button. */
const readKey = (id: string) => 'cfb-league-read:' + id;
export const lastRead = (id: string) => {
  try {
    return Number(localStorage.getItem(readKey(id))) || 0;
  } catch {
    return 0;
  }
};
function markRead(id: string, n: number) {
  try {
    if (n > lastRead(id)) localStorage.setItem(readKey(id), String(n));
  } catch {
    // Private windows can refuse storage; the unread dot simply stays.
  }
}

/**
 * The league message board. It polls on its own while open, so it stays live inside a dialog,
 * and marks messages read as they arrive.
 */
export function LeagueBoard({ id, alignment }: { id: string; alignment?: Net.LeagueAlignment }) {
  const [items, setItems] = useState<Net.LeagueMessage[]>([]),
    [text, setText] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [muted, setMuted] = useState(0),
    [sending, setSending] = useState(false),
    latest = useRef(0),
    list = useRef<HTMLOListElement>(null);
  const loading = useRef(false);
  const load = useCallback(async () => {
    // one read at a time, so overlapping refreshes never add the same messages twice
    if (loading.current) return;
    loading.current = true;
    try {
      const { items: fresh, muted } = await Net.leagueMessages(id, latest.current);
      setMuted(muted);
      if (!fresh.length) return;
      latest.current = fresh[fresh.length - 1].id;
      markRead(id, latest.current);
      setItems((old) => [...old, ...fresh].slice(-200));
      requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      loading.current = false;
    }
  }, [id]);
  /** Reads the board again from the start, after a mute or removal changes what is visible. */
  const reload = useCallback(async () => {
    latest.current = 0;
    setItems([]);
    await load();
  }, [load]);
  useEffect(() => {
    load();
    // The league's live connection announces new messages; the timer is a backup.
    const t = setInterval(load, 20000),
      changed = (e: Event) => (e as CustomEvent).detail === id && load();
    window.addEventListener('league-changed', changed);
    return () => {
      clearInterval(t);
      window.removeEventListener('league-changed', changed);
    };
  }, [id, load]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    setError('');
    try {
      await Net.postMessage(id, text);
      setText('');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  async function moderate(m: Net.LeagueMessage, what: 'mute' | 'report' | 'remove') {
    setError('');
    try {
      await Net.moderateMessage(id, m.id, what);
      setNotice(
        what === 'mute'
          ? `${m.coach} is muted for you.`
          : what === 'report'
            ? 'Reported. The league host will see it, and it is hidden for you.'
            : 'Message removed.',
      );
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function unmute() {
    try {
      await Net.unmuteAll(id);
      setNotice('Everyone is unmuted.');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="league-board">
      <ol ref={list} aria-live="polite">
        {items.map((m) => (
          <li key={m.id} className={m.me ? 'mine' : ''}>
            <span className="league-board-who">
              <SchoolLogo name={E.activeName(m.school)} size={18} />
              <b>{m.coach}</b>
              {m.commissioner && <Crown size={11} aria-label="League host" />}
              <small>
                {`${seat(m.school, alignment)} · ${new Date(m.at).toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}`}
              </small>
              {!!m.reports && (
                <span className="league-board-reported">
                  <Flag size={11} />
                  {` ${m.reports} ${m.reports === 1 ? 'report' : 'reports'}`}
                </span>
              )}
              <span className="league-board-tools">
                {!m.me && (
                  <>
                    <button
                      className="icon-btn"
                      onClick={() => moderate(m, 'mute')}
                      aria-label={'Mute ' + m.coach}
                      title={'Mute ' + m.coach}
                    >
                      <VolumeX size={13} />
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() => moderate(m, 'report')}
                      aria-label="Report message"
                      title="Report to the league host"
                    >
                      <Flag size={13} />
                    </button>
                  </>
                )}
                {m.canRemove && (
                  <button
                    className="icon-btn"
                    onClick={() => moderate(m, 'remove')}
                    aria-label="Remove message"
                    title="Remove message"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </span>
            </span>
            <p>{m.body}</p>
          </li>
        ))}
        {!items.length && <li className="empty-state">No messages yet.</li>}
      </ol>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      {(notice || muted > 0) && (
        <p className="league-board-notice">
          {notice}
          {muted > 0 && (
            <button className="text-link" onClick={unmute}>
              {`Unmute ${muted === 1 ? '1 member' : muted + ' members'}`}
            </button>
          )}
        </p>
      )}
      <form onSubmit={send}>
        <input
          aria-label="Message the league"
          placeholder="Message the league…"
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="primary" disabled={sending || !text.trim()} aria-label="Send">
          <Send size={15} />
        </button>
      </form>
    </div>
  );
}

export function LeagueBar({
  league,
  openMembers,
  openBoard,
  openSport,
}: {
  league: LeagueSession;
  openMembers: () => void;
  openBoard?: () => void;
  /** Opens the calendar on a sport, from its chip in the bar. */
  openSport?: (sport: CAL.Sport) => void;
}) {
  const s = league.state;
  if (!s?.me) return null;
  const L = s.league,
    ready = s.members.filter((m) => m.ready).length,
    waiting = s.members.length - ready,
    unread = (L.lastMessage || 0) > lastRead(L.id),
    busy = L.advancing || !!league.working,
    pending = s.me.pending,
    v = league.view?.calendar ? league.view : null,
    date = v ? CAL.weekLabel(v.calendar!.year, v.calendar!.week).replace('Week of ', '') : '',
    sports = v ? STOP.todayBySport(v) : [],
    next = v ? STOP.nextStop(v) : null,
    // submitting through holds until the next decision, which can be later than the next stop
    decision = v ? STOP.nextStop(v, false) : null,
    view = league.view,
    // athletic directors can stay submitted through the dates before their next decision
    through = !!view && !view.commissioner && L.status === 'active',
    goingThrough = !!view?.league?.through?.includes(LG.seatOf(view));
  return (
    <div className="league-bar" role="region" aria-label="This turn">
      <div className="league-turn-clock" title="The turn runs for everyone when the clock ends">
        <span className="league-turn-label">{busy ? 'Turn' : 'Turn ends in'}</span>
        <b>
          <Clock size={15} />{' '}
          {busy ? (
            'Advancing…'
          ) : league.syncing ? (
            'Loading results…'
          ) : (
            <Countdown at={L.deadline} offset={league.offset} fallback="No clock" />
          )}
        </b>
      </div>
      <button
        className="league-turn-members"
        onClick={openMembers}
        aria-label={ready + ' of ' + s.members.length + ' submitted. League members'}
      >
        <span className="league-bar-logos">
          {s.members.slice(0, 8).map((m) => (
            <span key={m.school} className={m.ready ? 'ready' : ''} title={m.coach}>
              <SchoolLogo name={E.activeName(m.school)} size={22} />
            </span>
          ))}
        </span>
        <span className="league-turn-count">
          <b>{`${ready}/${s.members.length}`}</b>
          {` ${waiting ? 'in' : 'all in'}`}
        </span>
      </button>
      <div className="league-turn-actions">
        {openBoard && (
          <button
            className={'league-bar-board' + (unread ? ' unread' : '')}
            onClick={openBoard}
            title="Messages between league members"
            aria-label={unread ? 'League chat, new messages' : 'League chat'}
          >
            <MessageSquare size={16} /> <span>Chat</span>
          </button>
        )}
        <button
          className={s.me.ready ? 'league-ready-button yes' : 'league-ready-button primary'}
          disabled={busy || league.syncing}
          title={
            league.syncing
              ? 'Loading the latest results first'
              : s.me.ready
                ? 'Tap to take your turn back and keep deciding'
                : undefined
          }
          onClick={async () => {
            // taking a turn back also ends a submit-through
            if (s.me?.ready && goingThrough)
              await league.perform({ type: 'submitThrough', on: false }).catch(() => {});
            await league.toggleReady(!s.me?.ready);
          }}
        >
          {s.me.ready ? (
            <>
              <Check size={15} />
              {` ${goingThrough ? 'Submitted through' : waiting ? 'Submitted' : 'Ready'}`}
            </>
          ) : (
            <>
              {date ? 'Submit all for ' + date : 'Submit turn'}
              {pending > 0 && (
                <span className="league-turn-badge" aria-label={pending + ' decisions'}>
                  {pending}
                </span>
              )}
            </>
          )}
        </button>
        {through && !s.me.ready && (
          <button
            className="league-through-button"
            disabled={busy || league.syncing}
            title={decision ? 'Stay submitted until ' + decision.title : undefined}
            onClick={async () => {
              await league.perform({ type: 'submitThrough' });
              await league.toggleReady(true);
            }}
          >
            Through next decision
          </button>
        )}
      </div>
      {v && (
        <div className="league-turn-due" aria-label="What this date needs">
          {sports.map((x) => (
            <button
              key={x.sport}
              className={'sport-due' + (x.due ? ' due' : '')}
              title={x.text}
              aria-label={CAL.SPORT_LABEL[x.sport] + ': ' + x.text}
              onClick={() => openSport?.(x.sport)}
            >
              {x.due ? <AlertCircle size={15} /> : <Check size={15} />}
              <SportIcon sport={x.sport} size={16} />
              {CAL.SPORT_SHORT[x.sport]}
              {x.due && <span className="sport-due-count">{x.count}</span>}
            </button>
          ))}
          {next && (
            <span className="league-turn-next" title="Next stop">
              <Flag size={14} />
              {` ${next.title}`}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Where this member's step stands: their saved decisions, and who the league still waits on. */
export function submitStatus(me: { ready: boolean; pending: number }, waiting: number) {
  const saved = me.pending
    ? me.pending + (me.pending === 1 ? ' decision' : ' decisions') + ' saved for this step'
    : '';
  if (me.ready)
    return waiting
      ? 'Submitted · waiting on ' + waiting + (waiting === 1 ? ' other school' : ' other schools')
      : 'Everyone is in · the league advances next';
  return saved ? saved + ' · submit when you’re done' : 'Make your moves, then submit';
}

export function LeagueMembersDialog({ league }: { league: LeagueSession }) {
  const s = league.state!,
    [busy, setBusy] = useState(false);
  return (
    <>
      <p className="muted">
        {`${s.reason}. This turn’s timer is ${timerLabel(s.league.turnSeconds)}.`}
      </p>
      <MemberList league={league} />
      {s.league.commissioner && s.league.status === 'active' && <StopDate league={league} />}
      <LeagueReminders id={s.league.id} />
      {s.league.commissioner && (
        <div className="action-row">
          <button
            disabled={busy || s.league.advancing}
            onClick={async () => {
              if (
                !(await askConfirm({
                  title: 'Advance now for everyone?',
                  message: 'The league moves on without waiting for the timer.',
                  confirm: 'Advance now',
                }))
              )
                return;
              setBusy(true);
              await league.forceStep();
              setBusy(false);
            }}
          >
            Advance now (league host)
          </button>
        </div>
      )}
      <div className="action-row">
        <InviteButton league={league} />
        {s.league.commissioner && <LeagueSettings league={league} />}
        <a className="button" href="/leagues">
          All leagues
        </a>
      </div>
    </>
  );
}

/** The host's stop date: the league won't pass it inside a turn, so everyone meets there. */
function StopDate({ league }: { league: LeagueSession }) {
  const v = league.view,
    [error, setError] = useState(''),
    // the date being saved, shown until the save lands
    [saving, setSaving] = useState<string | null>(null);
  if (!v?.calendar) return null;
  const now = CAL.abs(v.calendar.year, v.calendar.week),
    weeks = Array.from({ length: 52 }, (_, i) => now + 1 + i);
  return (
    <label className="league-stop-date">
      Stop the league at
      <Select
        value={saving ?? String(v.league?.stopAt ?? '')}
        disabled={saving !== null}
        onChange={async (e) => {
          const value = e.target.value;
          setError('');
          setSaving(value);
          try {
            await league.perform({ type: 'leagueStopAt', at: value ? Number(value) : null });
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setSaving(null);
          }
        }}
      >
        <option value="">No stop date</option>
        {weeks.map((at) => {
          const { year, week } = CAL.fromAbs(at);
          return (
            <option key={at} value={at}>
              {CAL.weekLabel(year, week)}
            </option>
          );
        })}
      </Select>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </label>
  );
}

/** A member's turn reminders for this league: notifications on this device. */
export function LeagueReminders({ id }: { id: string }) {
  const [settings, setSettings] = useState<Net.NoticeSettings | null>(null),
    [device, setDevice] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    Net.noticeSettings(id)
      .then(setSettings)
      .catch(() => setSettings(null));
    Net.deviceNoticesOn()
      .then(setDevice)
      .catch(() => setDevice(false));
  }, [id]);
  if (!settings?.hasPush || !Net.deviceNoticesSupported()) return null;
  async function save(next: { push: boolean }) {
    setBusy(true);
    setError('');
    try {
      if (next.push && !device) {
        await Net.enableDeviceNotices();
        setDevice(true);
      }
      setSettings(await Net.saveNoticeSettings(id, next));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="league-reminders">
      <legend>Turn reminders</legend>
      <Toggle
        label="Notify me on this device"
        checked={settings.push && device}
        disabled={busy}
        onChange={(on) => save({ push: on })}
      />
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </fieldset>
  );
}
