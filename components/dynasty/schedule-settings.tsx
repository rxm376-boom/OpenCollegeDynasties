'use client';
import { Notice } from './overlay';
import { SchoolName } from './school-logo';
import { SchoolField } from './school-picker';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import {
  seriesSwaps,
  type ScheduleRules,
  type ConferenceRule,
} from '../../lib/dynasty/schedule-rules';
import { Toggle, Select, Field, Section } from './ui';
/** New dynasty rules: home-and-away series start from the universe's first season. */
export const defaultSchedule = (baseYear: number): ScheduleRules => ({
  conferenceGames: 8,
  baseYear,
  locks: [],
  conferenceRules: {},
});
const VENUES = [
  ['alternate', 'Home and away'],
  ['neutral', 'Neutral site'],
  ['fixed', 'Same host'],
] as const;
type Venue = (typeof VENUES)[number][0];
const weekList = () => Array.from({ length: E.SEASON_WEEKS }, (_, i) => i + 1);
/** One conference's scheduling: league default or its own rules. */
export function ConferenceScheduleFields({
  conference: c,
  rules: r,
  onChange,
}: {
  conference: E.Conference;
  rules: ScheduleRules;
  onChange: (r: ScheduleRules) => void;
}) {
  const [a, setA] = useState(''),
    [b, setB] = useState(''),
    [protectedWeek, setProtectedWeek] = useState(0),
    [firstHome, setFirstHome] = useState(''),
    [error, setError] = useState('');
  const saved = r.conferenceRules?.[c.id],
    fallback = Math.min(r.conferenceGames, Math.max(0, c.teams.length - 1)),
    draft: ConferenceRule = saved || {
      games: fallback,
      structure: c.groups?.length ? 'divisions' : 'none',
      groups: c.groups || [],
      playGroupAnnually: false,
      protected: [],
    };
  function setRule(v: ConferenceRule) {
    onChange({ ...r, conferenceRules: { ...r.conferenceRules, [c.id]: v } });
  }
  function setCustom(on: boolean) {
    const next = { ...r.conferenceRules };
    if (on) next[c.id] = draft;
    else delete next[c.id];
    onChange({ ...r, conferenceRules: next });
  }
  return (
    <div className="schedule-tab">
      <div className="mode-choice" role="group" aria-label={c.name + ' scheduling'}>
        <button type="button" aria-pressed={!saved} onClick={() => setCustom(false)}>
          <b>League default</b>
          <small>{`${fallback} conference games, opponents rotate`}</small>
        </button>
        <button type="button" aria-pressed={!!saved} onClick={() => setCustom(true)}>
          <b>Custom rules</b>
          <small>Own game count, division play and locked opponents</small>
        </button>
      </div>
      {saved && (
        <>
          <label>
            Conference games per school
            <input
              aria-label="Conference-specific games"
              type="number"
              min={0}
              max={Math.min(E.SEASON_GAMES, Math.max(0, c.teams.length - 1))}
              value={draft.games}
              onChange={(e) => setRule({ ...draft, games: Number(e.target.value) })}
            />
          </label>
          <Toggle
            label="Play your whole division every year"
            disabled={!c.groups?.length}
            checked={draft.playGroupAnnually}
            onChange={(on) =>
              setRule({
                ...draft,
                structure: c.groups?.length ? 'divisions' : 'none',
                groups: c.groups || [],
                playGroupAnnually: on,
              })
            }
          />
          <h3>Locked Opponents</h3>
          {draft.protected.map((p, i) => (
            <div className="offer-row" key={i}>
              <span>
                <SchoolName name={p.a} /> vs <SchoolName name={p.b} />
                {p.week ? <small>{`Week ${p.week}`}</small> : null}
              </span>
              <button
                type="button"
                onClick={() =>
                  setRule({ ...draft, protected: draft.protected.filter((_, j) => i !== j) })
                }
              >
                Remove
              </button>
            </div>
          ))}
          <div className="field-row">
            <Field group label="School">
              <SchoolField label="School" value={a} schools={c.teams} onChange={setA} />
            </Field>
            <Field group label="Rival">
              <SchoolField
                label="Rival"
                value={b}
                schools={c.teams.filter((n) => n !== a)}
                onChange={setB}
              />
            </Field>
            <Field label="Week">
              <Select
                value={protectedWeek}
                onChange={(e) => setProtectedWeek(Number(e.target.value))}
              >
                <option value={0}>Any week</option>
                {weekList().map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </Select>
            </Field>
            <Field label="Hosts first">
              <Select value={firstHome || a} onChange={(e) => setFirstHome(e.target.value)}>
                {[a, b].filter(Boolean).map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </Select>
            </Field>
          </div>
          <button
            type="button"
            disabled={!a || !b}
            onClick={() => {
              if (draft.protected.some((p) => [p.a, p.b].includes(a) && [p.a, p.b].includes(b))) {
                setError('Those two schools are already locked.');
                return;
              }
              setRule({
                ...draft,
                protected: [
                  ...draft.protected,
                  {
                    a,
                    b,
                    week: protectedWeek,
                    firstHome: [a, b].includes(firstHome) ? firstHome : a,
                  },
                ],
              });
              setError('');
            }}
          >
            Add Locked Opponent
          </button>
        </>
      )}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </div>
  );
}
/** One school's nonconference agreements, during setup or in the offseason. */
export function SeriesFields({
  school: home,
  firstSeason,
  rules: r,
  conferences: cs,
  onChange,
}: {
  school: string;
  firstSeason?: number;
  rules: ScheduleRules;
  conferences: E.Conference[];
  onChange: (r: ScheduleRules) => void;
}) {
  const conference = cs.find((c) => c.teams.includes(home)),
    others = cs
      .filter((c) => c.id !== conference?.id && c.id !== '__unassigned')
      .flatMap((c) => c.teams),
    [opponent, setOpponent] = useState(''),
    away = others.includes(opponent) ? opponent : others[0] || '',
    [venue, setVenue] = useState<Venue>('alternate'),
    [oneTime, setOneTime] = useState(!!firstSeason),
    [site, setSite] = useState<'home' | 'away' | 'neutral'>('home'),
    [host, setHost] = useState<'school' | 'opponent'>('school'),
    nextHost = host === 'school' ? home : away,
    otherSide = host === 'school' ? away : home,
    reversed = seriesSwaps(venue, firstSeason ?? r.baseYear, r.baseYear),
    [week, setWeek] = useState(0),
    [error, setError] = useState(''),
    shown = (r.locks || [])
      .map((l, i) => [l, i] as const)
      .filter(([l]) => l.home === home || l.away === home);
  return (
    <div className="schedule-tab">
      {shown.map(([l, i]) => (
        <div className="offer-row" key={i}>
          <span>
            <SchoolName name={l.away} /> vs <SchoolName name={l.home} />
          </span>
          <button
            type="button"
            onClick={() => onChange({ ...r, locks: r.locks!.filter((_, j) => i !== j) })}
          >
            Remove
          </button>
        </div>
      ))}
      <div className="field-row">
        <Field group label="Opponent">
          <SchoolField
            label="Locked opponent"
            value={away}
            schools={others}
            onChange={setOpponent}
          />
        </Field>
      </div>
      {firstSeason && (
        <Field label="Agreement">
          <Select
            value={oneTime ? 'game' : 'series'}
            onChange={(e) => setOneTime(e.target.value === 'game')}
          >
            <option value="game">{`${firstSeason} only`}</option>
            <option value="series">Annual series</option>
          </Select>
        </Field>
      )}
      {oneTime ? (
        <Field label="Site">
          <Select value={site} onChange={(e) => setSite(e.target.value as typeof site)}>
            <option value="home">Home</option>
            <option value="away">Away</option>
            <option value="neutral">Neutral site</option>
          </Select>
        </Field>
      ) : (
        <>
          <fieldset className="venue-choice">
            <legend>Where it&rsquo;s played</legend>
            {VENUES.map(([key, title]) => (
              <button
                type="button"
                key={key}
                aria-pressed={venue === key}
                onClick={() => setVenue(key)}
              >
                <b>{title}</b>
              </button>
            ))}
          </fieldset>
          {firstSeason && venue !== 'neutral' && (
            <Field label={venue === 'alternate' ? 'First host' : 'Host'}>
              <Select
                value={host}
                onChange={(e) => setHost(e.target.value === 'school' ? 'school' : 'opponent')}
              >
                <option value="school">{home}</option>
                <option value="opponent">{away}</option>
              </Select>
            </Field>
          )}
        </>
      )}
      <label>
        Week
        <Select value={week} onChange={(e) => setWeek(Number(e.target.value))}>
          <option value={0}>Any week</option>
          {weekList().map((n) => (
            <option key={n}>{n}</option>
          ))}
        </Select>
      </label>
      <button
        type="button"
        disabled={!away}
        onClick={() => {
          if (
            r.locks?.some((l) => [l.home, l.away].includes(home) && [l.home, l.away].includes(away))
          ) {
            setError('That series is already locked.');
            return;
          }
          onChange({
            ...r,
            locks: [
              ...(r.locks || []),
              oneTime
                ? {
                    home: site === 'away' ? away : home,
                    away: site === 'away' ? home : away,
                    week,
                    venue: site === 'neutral' ? 'neutral' : 'fixed',
                    year: firstSeason,
                  }
                : {
                    home: reversed ? otherSide : nextHost,
                    away: reversed ? nextHost : otherSide,
                    week,
                    venue,
                  },
            ],
          });
          setError('');
        }}
      >
        {oneTime ? 'Add game' : 'Lock this series'}
      </button>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </div>
  );
}
export function FootballScheduling({
  world: w,
  school = w.user,
  run,
  readOnly = false,
  busy = false,
}: {
  world: E.World;
  school?: string;
  run: (a: E.Action) => Promise<void>;
  readOnly?: boolean;
  busy?: boolean;
}) {
  const stored = w.settings!.rules;
  const saved = (stored.locks || []).filter((l) => l.home === school || l.away === school);
  if (!E.footballSchedulingOpen(w, school) || !saved.length) return null;
  return (
    <Section className="school-schedule-editor" title="Existing series">
      {saved.map((game, index) => (
        <div className="offer-row" key={[game.home, game.away, game.year, game.week].join(':')}>
          <span>
            <SchoolName name={school === game.home ? game.away : game.home} />
            <small>
              {game.year ?? 'Annual'}
              {game.week ? ' · Week ' + game.week : ''}
            </small>
          </span>
          <button
            type="button"
            disabled={readOnly || busy}
            onClick={() =>
              run({
                type: 'footballScheduleSeries',
                school,
                before: saved,
                locks: saved.filter((_, i) => i !== index),
              })
            }
          >
            Remove
          </button>
        </div>
      ))}
    </Section>
  );
}
