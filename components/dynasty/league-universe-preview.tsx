'use client';
import { useEffect, useMemo, useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import type { Sport } from '../../lib/dynasty/calendar';
import { leagueMap } from '../../lib/dynasty/league';
import type { LeagueListing } from '../../lib/dynasty/league-client';
import * as HD from '../../lib/dynasty/hoops/data';
import { followFootball } from '../../lib/dynasty/hoops/follow';
import { conferencesFor } from '../../lib/dynasty/hoops/season';
import type { HSportState } from '../../lib/dynasty/hoops/types';
import type { CopyStatus } from '../../lib/dynasty/universe-share';
import { leagueUniverseFile } from '../../lib/dynasty/universe';
import { universeName } from './league-directory';
import { Sheet } from './overlay';
import { SchoolCard } from './school-card';
import { SchoolList, SchoolLogo } from './school-logo';
import { Facts, Field, Section, Select, StatusFlag } from './ui';
import { CopyUniverse } from './universe-editor';
import { sharedUniverse } from './universes';

export type LeaguePreview = Pick<LeagueListing, 'id' | 'sports' | 'alignment' | 'universe'>;

/** The published map can be read while the full file is copied from a member. */
export function LeagueUniverse({ league, onBack }: { league: LeaguePreview; onBack: () => void }) {
  const key = league.universe?.key,
    [file, setFile] = useState<E.UniverseFile>(),
    [copy, setCopy] = useState<CopyStatus | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    if (!key) return;
    const stop = new AbortController();
    sharedUniverse({ league: league.id }, key, setCopy, stop.signal, false)
      .then((f) => {
        if (stop.signal.aborted) return;
        E.activateSchools([], true, E.universeOf(leagueUniverseFile(f)));
        setFile(f);
      })
      .catch((e: Error) => !stop.signal.aborted && setError(e.message));
    return () => {
      stop.abort();
      E.activateSchools([], true);
    };
  }, [league.id, key]);
  return (
    <Sheet title={universeName(league.universe)} className="league-universe-preview" close={onBack}>
      <Facts
        items={[
          { label: 'Universe type', value: league.universe ? 'Custom' : 'Standard' },
          { label: 'Starting rosters', value: 'Base game rosters' },
          file && {
            label: 'First season',
            value: file.year + '–' + String(file.year + 1).slice(-2),
          },
        ]}
      />
      {!key || file ? (
        <>
          <LeagueUniverseSchools league={league} file={file} />
          {file && <CopyUniverse file={file} />}
        </>
      ) : (
        <>
          <div role="status">
            <StatusFlag tone={error ? 'negative' : 'warning'}>
              {error ||
                (copy?.state === 'copying'
                  ? `Copying universe · ${Math.round(copy.progress * 100)}%`
                  : 'Waiting for a member with the universe')}
            </StatusFlag>
          </div>
          {league.sports.includes('football') && league.alignment !== 'standard' && (
            <Section title="Published Football Alignment">
              {league.alignment.conferences
                .filter((c) => c.teams.length)
                .map((c, i) => (
                  <section key={i} className="league-universe-conference">
                    <h4>{c.name}</h4>
                    <SchoolList names={c.teams} />
                  </section>
                ))}
            </Section>
          )}
        </>
      )}
    </Sheet>
  );
}

function LeagueUniverseSchools({ league, file }: { league: LeaguePreview; file?: E.UniverseFile }) {
  const [sport, setSport] = useState<Sport>(
      league.sports.includes('football') ? 'football' : 'mbb',
    ),
    [search, setSearch] = useState(''),
    [school, setSchool] = useState<{ name: string; conference: string }>(),
    [conference, setConference] = useState('');
  const groups = useMemo(() => {
    const football = E.withFcs(leagueMap(league.alignment));
    if (sport === 'football') return football;
    const conferences = conferencesFor('mbb');
    if (!league.sports.includes('football')) return conferences;
    // The alignment helper uses the football map and basketball program membership.
    const state = {
      sport: 'mbb',
      conferences,
      programs: HD.facts('mbb').teams,
    } as unknown as HSportState;
    followFootball({ sports: league.sports, conferences: football } as E.World, state, true);
    return state.conferences;
  }, [league, sport]);
  const query = search.trim().toLowerCase(),
    filteredGroups = conference ? groups.filter((c) => c.id === conference) : groups,
    conferences = filteredGroups
      .map((c) => ({ ...c, teams: c.teams.filter((team) => team.toLowerCase().includes(query)) }))
      .filter((c) => c.teams.length);
  return (
    <Section title="Schools and Conference Alignment" className="league-universe-schools">
      <div className="field-row league-directory-filters">
        {league.sports.length > 1 && (
          <Field label="Sport">
            <Select
              aria-label="Sport"
              value={sport}
              onChange={(e) => {
                setSport(e.target.value as Sport);
                setConference('');
              }}
            >
              <option value="football">Football</option>
              <option value="mbb">Basketball</option>
            </Select>
          </Field>
        )}
        <Field label="Conference">
          <Select value={conference} onChange={(e) => setConference(e.target.value)}>
            <option value="">All Conferences</option>
            {groups.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Find a school">
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
      </div>
      {!conferences.length && (
        <p className="empty-state" role="status">
          No matching schools.
        </p>
      )}
      {conferences.map((c) => (
        <section key={sport + ':' + c.id} className="league-universe-conference">
          <h4>{c.name}</h4>
          <div className="universe-school-grid">
            {c.teams.map((name) => (
              <button
                type="button"
                className="universe-school"
                key={name}
                onClick={() => setSchool({ name, conference: c.name })}
              >
                <SchoolLogo name={name} size={28} />
                <span>{name}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {school && (
        <SchoolCard
          school={school.name}
          file={file}
          onlySport={sport}
          conferenceName={school.conference}
          onClose={() => setSchool(undefined)}
        />
      )}
    </Section>
  );
}
