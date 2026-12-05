'use client';
// World: conferences, schedules, standings, the map and alignment.
import { Notice } from './overlay';
import { SchoolCell, useSort } from './dense-table';
import { PageFrame } from './page-frame';
import { SchoolName, SchoolList } from './school-logo';
import * as PS from '../../lib/dynasty/postseason';
import { Tabs } from './tabs';
import { PedigreeBoard } from './pedigree';
import { PlayerStatistics, GameStatistics } from './history';

import { useContext, useState } from 'react';
import { Settings2 } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';

import { ProgramLandscape } from './management-hub';

import AlignmentBoard from './alignment-board';
import DataCenter, { FootprintMap } from './data-center';
import ScheduleCenter from './schedule-center';
import { RosterTable } from './team';
import { NationalFootballStats } from './football-national-stats';
import PlayoffCenter from './playoff-center';

import RankingsCenter from './college-season';
import * as DIV from '../../lib/dynasty/divisions';

import { WorldSettings } from './configuration';
import MediaCenter from './media';
import ConferenceMembership from './conference-membership';
import { ConferenceVotes } from './conference-votes';
import * as CV from '../../lib/dynasty/conference-votes';
import * as CM from '../../lib/dynasty/committee';

import { ArchiveContext } from './archive';
import './dynasty.css';
import './theme.css';
import { HistoryPanel } from './management';

import { Score, AttributeForm, type Modal } from './app-parts';
import { Select, Readout, Section } from './ui';
import { SchoolField } from './school-picker';
import { type PlayGame } from './play-live';

export function WorldPage({
  world: w,
  run,
  readOnly,
  busy,
  commissioner,
  profile,
  setModal,
  mode: requestedMode,
  setMode,
  selectedSchool,
  setSelectedSchool,
  person,
  play,
}: {
  play: PlayGame;
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  readOnly: boolean;
  busy: boolean;
  commissioner: boolean;
  profile: (n: string) => void;
  setModal: (m: Modal) => void;
  mode: string;
  setMode: (m: string) => void;
  selectedSchool: string;
  setSelectedSchool: (n: string) => void;
  person: (p: E.Player) => void;
}) {
  const loadArchive = useContext(ArchiveContext);
  const mode = requestedMode === 'schedule' ? 'season' : requestedMode;
  const team = w.schools.some((s) => s.name === selectedSchool) ? selectedSchool : w.user;
  const stats = mode === 'player-stats' || mode === 'team-stats';
  const conferenceTabs = ['conferences', 'membership', 'media', 'pedigree'];
  const roster = mode === 'rosters' ? E.roster(w, team) : [];
  const [conf, setConf] = useState(E.conferenceOf(w, w.user)?.id || ''),
    [level, setLevel] = useState<DIV.Division>(() =>
      w.fcs && DIV.isFcsNow(w, w.user) ? 'FCS' : 'FBS',
    );
  // With FCS football the standings show one division at a time.
  const conferences = w.conferences.filter(
      (c) => !w.fcs || mode !== 'standings' || DIV.isFcsConference(c) === (level === 'FCS'),
    ),
    // standings show one conference at a time, as in basketball
    shown = conferences.find((c) => c.id === conf) || conferences[0],
    // an athletic director's conference votes and, as its representative, the committee
    votes = !commissioner && (CV.hasVotes(w, w.user) || CM.seated(w));

  return (
    <>
      <PageFrame
        title={w.commissioner ? 'National' : 'World'}
        tabs={
          <Tabs
            label="World sections"
            value={conferenceTabs.includes(mode) ? 'conferences' : stats ? 'player-stats' : mode}
            onChange={setMode}
            items={[
              ['season', 'Schedule'],
              ['rosters', 'Rosters'],
              ['player-stats', 'Stats'],
              ['standings', 'Standings'],
              ['rankings', 'Rankings'],
              ['playoff', 'Postseason'],
              ['conferences', 'Conferences'],
              ...(votes ? [['votes', 'Votes'] as [string, string]] : []),
              ['data', 'Data & map'],
              ['history', 'History'],
            ]}
          />
        }
        actions={
          <button aria-label="World settings" onClick={() => setMode('settings')}>
            <Settings2 size={16} /> Settings
          </button>
        }
      />
      {(mode === 'season' || mode === 'rosters') && (
        <div className="school-recruit-selector">
          <SchoolField
            label="School"
            value={team}
            onChange={setSelectedSchool}
            schools={w.schools.map((s) => s.name)}
            groups={w.conferences.map((c) => ({ id: c.id, name: c.name }))}
            groupOf={(name) => E.conferenceOf(w, name)?.id}
            detail={(name) => E.conferenceOf(w, name)?.name}
          />
        </div>
      )}
      {mode === 'rosters' &&
        (roster.length ? (
          <RosterTable key={team} world={w} players={roster} person={person} />
        ) : (
          <p className="empty-state">No players on this roster.</p>
        ))}
      {stats && (
        <>
          <Tabs
            level={2}
            label="Stats sections"
            value={mode}
            onChange={setMode}
            items={[
              ['player-stats', 'Player stats'],
              ['team-stats', 'Team stats'],
            ]}
          />
          <NationalFootballStats
            key={mode}
            world={w}
            kind={mode === 'team-stats' ? 'teams' : 'players'}
            profile={profile}
            person={person}
          />
        </>
      )}
      {conferenceTabs.includes(mode) && (
        <Tabs
          level={2}
          label="Conference sections"
          value={mode}
          onChange={setMode}
          items={[
            ['conferences', 'Alignment'],
            ['membership', 'Membership & expansion'],
            ['media', 'TV deals'],
            ['pedigree', 'Pedigree & trophies'],
          ]}
        />
      )}
      {['standings'].includes(mode) && (
        <div className="filter-bar">
          {w.fcs && (
            <Select
              aria-label="Division"
              value={level}
              onChange={(e) => {
                setLevel(e.target.value as DIV.Division);
                setConf('');
              }}
            >
              <option value="FBS">FBS</option>
              <option value="FCS">FCS</option>
            </Select>
          )}
          <Select
            aria-label="World conference"
            value={shown?.id}
            onChange={(e) => setConf(e.target.value)}
          >
            {conferences.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {mode === 'settings' && (
        <WorldSettings key={w.id} world={w} run={run} readOnly={readOnly} busy={busy} />
      )}
      {mode === 'media' && (
        <MediaCenter
          world={w}
          run={run}
          readOnly={readOnly}
          busy={busy}
          setModal={setModal}
          commissioner={commissioner}
          initialConference={conf}
          onMembership={() => setMode('membership')}
          onVotes={votes ? () => setMode('votes') : undefined}
        />
      )}
      {mode === 'pedigree' && (
        <PedigreeBoard
          world={w}
          mine={commissioner ? w.commissioner?.conference : E.conferenceOf(w, w.user)?.id}
        />
      )}
      {mode === 'membership' && (
        <ConferenceMembership
          world={w}
          run={run}
          readOnly={readOnly}
          busy={busy}
          commissioner={commissioner}
          setModal={setModal}
        />
      )}
      {mode === 'conferences' && (
        <WorldAlignment
          world={w}
          run={run}
          readOnly={readOnly || !commissioner}
          busy={busy}
          profile={profile}
          onMap={(c) =>
            setModal({
              title: c.name + ' footprint',
              body: <ConferenceMap teams={c.teams} profile={profile} />,
            })
          }
        />
      )}
      {mode === 'season' && (
        <ScheduleCenter
          play={play}
          box={(id) =>
            setModal({ title: 'Game box score', body: <GameStatistics world={w} gameId={id} /> })
          }
          world={w}
          readOnly={readOnly}
          busy={busy}
          team={team}
          profile={profile}
        />
      )}
      {mode === 'standings' && (
        <div className="standings-groups">
          {(shown ? [shown] : []).map((c) => (
            <section key={c.id}>
              {(c.groups?.length ? c.groups : [{ id: 'all', name: '', teams: c.teams }]).map(
                (g) => (
                  <div key={g.id}>
                    {g.name && <h3>{g.name}</h3>}
                    <StandingsTable
                      world={w}
                      rows={E.conferenceStandings(w, c.id, g.teams)}
                      profile={profile}
                    />
                    <Tiebreak world={w} conference={c.id} teams={g.teams} />
                  </div>
                ),
              )}
            </section>
          ))}
        </div>
      )}
      {mode === 'standings' && <ProgramLandscape world={w} conference={shown?.id || ''} />}
      {mode === 'rankings' && (
        <RankingsCenter world={w} profile={profile} run={run} disabled={busy || readOnly} />
      )}
      {mode === 'playoff' && (
        <PlayoffCenter
          play={play}
          box={(id) =>
            setModal({ title: 'Playoff box score', body: <GameStatistics world={w} gameId={id} /> })
          }
          world={w}
          run={run}
          readOnly={readOnly}
          busy={busy}
        />
      )}
      {mode === 'data' && <DataCenter world={w} profile={profile} initialConference={conf} />}
      {mode === 'votes' && votes && (
        <ConferenceVotes world={w} run={run} disabled={busy || readOnly} />
      )}
      {mode === 'history' && (
        <HistoryPanel
          world={w}
          profile={profile}
          openPlayer={async (id) => {
            const careers = (await loadArchive(w).catch(() => null))?.careers,
              p =
                w.players.find((p) => p.id === id) ||
                Object.values(careers || w.statistics?.careers || {}).find((p) => p.id === id);
            if (p)
              setModal({
                title: p.name,
                body: <PlayerStatistics world={w} id={p.id} name={p.name} position={p.position} />,
              });
          }}
        />
      )}
      {commissioner && mode === 'conferences' && !readOnly && !w.league && (
        <section className="panel">
          <h3>School attribute editor</h3>
          <SchoolField
            label="School"
            value=""
            schools={conferences.filter((c) => !conf || c.id === conf).flatMap((c) => c.teams)}
            groups={conferences.map((c) => ({ id: c.id, name: c.name }))}
            groupOf={(n) => E.conferenceOf(w, n)?.id}
            onChange={(name) =>
              setModal({
                title: 'Edit ' + name,
                body: (
                  <AttributeForm
                    world={w}
                    name={name}
                    onSave={(attributes) => {
                      run({ type: 'attributes', school: name, attributes });
                      setModal(null);
                    }}
                  />
                ),
              })
            }
          />
        </section>
      )}
    </>
  );
}

export function ConferenceMap({
  teams,
  profile,
}: {
  teams: string[];
  profile: (n: string) => void;
}) {
  return <FootprintMap teams={teams} profile={profile} />;
}

export function WorldAlignment({
  world: w,
  run,
  readOnly,
  busy,
  profile,
  onMap,
}: {
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  readOnly: boolean;
  busy: boolean;
  profile: (n: string) => void;
  onMap: (c: E.Conference) => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(w.conferences)),
    [error, setError] = useState('');
  const dirty = JSON.stringify(draft) !== JSON.stringify(w.conferences);
  return (
    <>
      <AlignmentBoard
        conferences={dirty ? draft : w.conferences}
        onChange={setDraft}
        world={w}
        readOnly={readOnly}
        onSchool={profile}
        onMap={onMap}
      />
      {!readOnly && (
        <div className={'alignment-apply-bar' + (dirty ? ' is-dirty' : '')}>
          <span>{dirty ? 'Alignment changes are staged' : 'Current world alignment'}</span>
          <button
            disabled={!dirty || busy}
            onClick={() => setDraft(structuredClone(w.conferences))}
          >
            Discard draft
          </button>
          <button
            className="primary"
            disabled={!dirty || busy}
            onClick={() => {
              try {
                E.validateAlignment(
                  draft,
                  w.schools.map((s) => s.name),
                );
                run({
                  type: 'alignment',
                  conferences: draft.filter((c) => c.id !== '__unassigned'),
                });
                setError('');
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Apply alignment
          </button>
        </div>
      )}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </>
  );
}

/** One conference (or division) table in standings order; every column sorts. */
/** A tie on top of the standings: who is tied with the leader and the tiebreaker that decides it. */
function Tiebreak({
  world: w,
  conference,
  teams,
}: {
  world: E.World;
  conference: string;
  teams: string[];
}) {
  const t = PS.leaderTiebreak(w, conference, teams);
  if (!t) return null;
  return (
    <Section title="Tiebreaker">
      <Readout
        items={[
          { label: 'Tied for First', value: <SchoolList names={[t.leader, ...t.tied]} /> },
          { label: 'Decided By', value: t.rule },
          { label: 'Leader', value: <SchoolName name={t.leader} /> },
        ]}
      />
    </Section>
  );
}

function StandingsTable({
  world: w,
  rows,
  profile,
}: {
  world: E.World;
  rows: ReturnType<typeof E.conferenceStandings>;
  profile: (name: string) => void;
}) {
  const table = useSort(
    rows.map((r, i) => ({ ...r, place: i + 1 })),
    {
      place: (r) => r.place,
      name: (r) => r.team,
      conf: (r) => r.cw - r.cl,
      overall: (r) => r.w - r.l,
      power: (r) => E.power(w, r.team),
    },
    { asc: ['place'] },
  );
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {table.head('#', 'place', 'num')}
            {table.head('School', 'name')}
            {table.head('Conf', 'conf', 'num')}
            {table.head('Overall', 'overall', 'num')}
            {table.head(
              'Strength',
              'power',
              'col-wide',
              'Program strength: how good the program is, not a poll ranking',
            )}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.team} className={r.team === w.user ? 'own-row' : ''}>
              <td className="num">{r.place}</td>
              <td>
                <button className="name-link" onClick={() => profile(r.team)}>
                  <SchoolCell name={r.team} />
                </button>
              </td>
              <td className="num">{`${r.cw}–${r.cl}`}</td>
              <td className="num">{`${r.w}–${r.l}`}</td>
              <td className="col-wide">
                <Score n={E.power(w, r.team)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
