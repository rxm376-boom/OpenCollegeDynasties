'use client';
// One universe, opened from My universes: everything in its file in one place. Its conferences on
// the alignment board, its schools' names and branding and the custom schools it founded. Rosters
// are always the game's base ones. The standard universe opens here too; its first saved change keeps it
// as a new universe in the player's list.
import { PageFrame } from './page-frame';
import { SettingsMenuScreen } from './menu-tile';
import { SchoolLogo } from './school-logo';
import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Pencil, Plus, Search, Trash2, Undo2, Upload } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as UNI from '../../lib/dynasty/universe';
import * as AL from '../../lib/dynasty/alignment';
import * as HD from '../../lib/dynasty/hoops/data';
import AlignmentBoard from './alignment-board';
import { Notice, Sheet } from './overlay';
import { FoundSchool } from './found-school';
import { Grade } from './app-parts';
import {
  RATING_LABELS,
  SchoolCard,
  type KeepRosterEdit,
  identityOf,
  sportsOf,
} from './school-card';

import { Tabs } from './tabs';
import { BackButton, Field, FileButton, Section, Select, Facts, Stepper } from './ui';
import * as U from './universes';

type Tab = 'conferences' | 'schools';
type Save = (next: E.UniverseFile, message: string) => Promise<void>;

/** The universe's names: every screen below reads schools and conferences in them. */
export function openUniverse(file: E.UniverseFile | undefined) {
  E.activateSchools([], true, file ? E.universeOf(file) : undefined);
}

export const describeUniverse = (e: U.UniverseSummary) => [
  e.schools
    ? e.schools + (e.schools === 1 ? ' school' : ' schools') + ' added or changed'
    : 'the game’s schools',
  e.conferences ? e.conferences + ' conferences' : 'standard conferences',
  'saved ' + new Date(e.updated).toLocaleDateString(),
];

export function UniverseEditor({
  entry: startEntry,
  file: startFile,
  onBack,
  readOnly = false,
  bare = false,
  settingsLayout = false,
}: {
  /** The universe in the player's list; none for the standard universe. */
  entry?: U.UniverseSummary;
  file?: E.UniverseFile;
  onBack: (message?: string) => void;
  /** Browse only, as a league's members see its universe: nothing can be changed or saved. */
  readOnly?: boolean;
  /** In a sheet: the sheet's head names it and closes it. */
  bare?: boolean;
  /** Use the fullscreen My Universes layout when opened from Settings. */
  settingsLayout?: boolean;
}) {
  const [entry, setEntry] = useState(startEntry),
    [file, setFile] = useState(startFile),
    [tab, setTab] = useState<Tab>('conferences'),
    [renaming, setRenaming] = useState<string>(),
    [deleting, setDeleting] = useState(false),
    [working, setWorking] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const name = file?.name ?? 'Standard Universe';
  async function act(fn: () => Promise<string | void>) {
    setWorking(true);
    setError('');
    setNotice('');
    try {
      const done = await fn();
      if (done) setNotice(done);
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setWorking(false);
    }
  }
  // Every change is saved at once. The standard universe becomes a new universe of the player's.
  const save: Save = (next, message) =>
    act(async () => {
      const checked = E.validateUniverse(next),
        saved = await U.saveUniverse(checked, entry?.id);
      openUniverse(checked);
      setFile(checked);
      setEntry(saved);
      return entry ? message : `${message} Saved as ${checked.name} in My universes.`;
    });
  const base = (): E.UniverseFile =>
    file ?? { format: UNI.UNIVERSE_FORMAT, name: 'My universe', year: UNI.BASE_YEAR, schools: [] };
  const managementActions = !readOnly && renaming === undefined && (
    <>
      <button
        type="button"
        className={settingsLayout && !file ? 'primary small' : 'small'}
        disabled={working}
        onClick={() => setRenaming(file ? file.name : 'My universe')}
      >
        <Pencil size={15} />
        {` ${file ? 'Rename' : 'Save as my universe'}`}
      </button>
      {file && (
        <>
          <button
            type="button"
            className="small"
            disabled={working}
            onClick={() => U.downloadUniverse(file)}
          >
            <Download size={15} /> Download
          </button>
          <button
            type="button"
            className="small"
            disabled={working}
            onClick={() =>
              void act(async () => {
                const copy = (file.name.slice(0, 74) + ' copy').trim();
                await U.saveUniverse(E.validateUniverse({ ...file, name: copy }));
                return copy + ' added to My universes.';
              }).catch(() => undefined)
            }
          >
            <Copy size={15} /> Duplicate
          </button>
        </>
      )}
      {entry &&
        (deleting ? (
          <button
            type="button"
            className="danger small"
            disabled={working}
            onClick={() =>
              void act(async () => {
                await U.deleteUniverse(entry.id);
                onBack(name + ' deleted.');
              }).catch(() => undefined)
            }
          >
            <Trash2 size={15} /> Delete for good
          </button>
        ) : (
          <button
            type="button"
            className="small"
            disabled={working}
            onClick={() => setDeleting(true)}
          >
            <Trash2 size={15} /> Delete
          </button>
        ))}
    </>
  );
  const content = (
    <div className="dynasty-setup universe-library universe-editor">
      {!bare && !settingsLayout && (
        <>
          <BackButton onClick={() => onBack()} />
          <PageFrame title={name} detail={'Universe'} />
        </>
      )}
      {readOnly ? (
        file && <CopyUniverse file={file} />
      ) : (
        <section className="panel universe-head">
          {renaming !== undefined ? (
            <form
              className="action-row"
              onSubmit={(ev) => {
                ev.preventDefault();
                void save({ ...base(), name: renaming.trim() }, 'Renamed.')
                  .then(() => setRenaming(undefined))
                  .catch(() => undefined);
              }}
            >
              <Field label="Universe name">
                <input
                  value={renaming}
                  maxLength={80}
                  required
                  autoFocus
                  onChange={(ev) => setRenaming(ev.target.value)}
                />
              </Field>
              <button className="primary" disabled={working || !renaming.trim()}>
                Save name
              </button>
              <button type="button" onClick={() => setRenaming(undefined)}>
                Cancel
              </button>
            </form>
          ) : (
            <>
              <p className="fine-print">
                {file
                  ? 'Changes save to this universe right away.'
                  : 'The game’s schools in their standard conferences, with generated rosters.'}
              </p>
              {E.dropInSummary(file) && <p className="fine-print">{E.dropInSummary(file)}</p>}
              {!settingsLayout && <div className="action-row">{managementActions}</div>}
            </>
          )}
          {notice && (
            <p role="status" className="universe-notice">
              <Check size={15} />
              {` ${notice}`}
            </p>
          )}
          {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
        </section>
      )}
      <Tabs
        label="Universe section"
        value={tab}
        onChange={setTab}
        items={[
          ['conferences', 'Conferences'],
          ['schools', 'Schools'],
        ]}
      />
      {tab === 'conferences' &&
        (readOnly ? (
          <ConferencesView file={file} />
        ) : (
          <ConferencesPanel key={entry?.id ?? 'standard'} file={file} base={base} save={save} />
        ))}
      {tab === 'schools' && (
        <SchoolsPanel file={file} base={base} save={save} working={working} readOnly={readOnly} />
      )}
    </div>
  );
  return settingsLayout ? (
    <SettingsMenuScreen
      page="universes"
      title={name}
      onBack={() => onBack()}
      actions={managementActions || undefined}
    >
      {content}
    </SettingsMenuScreen>
  ) : (
    content
  );
}

/** The alignment board on the universe's own map; renames and logos go to its conference names. */
function ConferencesPanel({
  file,
  base,
  save,
}: {
  file?: E.UniverseFile;
  base: () => E.UniverseFile;
  save: Save;
}) {
  const start = useMemo(() => E.fileAlignment(file, true) ?? E.alignments(true), [file]);
  const [draft, setDraft] = useState(start),
    changed = JSON.stringify(draft) !== JSON.stringify(start);
  const waiting = draft.find((c) => c.id === AL.UNASSIGNED)?.teams.length ?? 0;
  function keep() {
    const f = base(),
      ids = new Map(start.map((c) => [c.id, UNI.conferenceOrigin(c.name)])),
      names = new Map((f.conferences ?? []).map((c) => [c.id, c]));
    const conferences = draft.map((c) => {
      const id = ids.get(c.id);
      if (!id || !UNI.CONFERENCE_IDS.has(id)) return c;
      const before = names.get(id),
        was = start.find((x) => x.id === c.id)!;
      if (c.name !== was.name || c.logo !== was.logo) {
        const full = /(Conference|League)$/.test(c.name) ? c.name : c.name + ' Conference';
        names.set(id, {
          id,
          name: c.name,
          // basketball goes by the same name as football
          ...(c.name !== was.name ? { short: c.name, fullName: full } : {}),
          ...(c.name === was.name && before?.short ? { short: before.short } : {}),
          ...(c.name === was.name && before?.fullName ? { fullName: before.fullName } : {}),
          ...(c.logo ? { logo: c.logo } : {}),
        });
      }
      return { ...c, name: id };
    });
    void save(
      { ...f, conferences: [...names.values()], alignment: UNI.alignmentOf(conferences) },
      'Conferences saved.',
    ).catch(() => undefined);
  }
  return (
    <section className="universe-alignment">
      <div className="action-row universe-board-tools">
        <button type="button" className="small" onClick={() => setDraft(E.alignments(true))}>
          Reset to standard conferences
        </button>
        <button
          type="button"
          className="small"
          onClick={() =>
            setDraft([
              {
                id: AL.UNASSIGNED,
                name: 'Unassigned',
                tier: 'non-power',
                teams: draft.flatMap((c) => c.teams),
              },
            ])
          }
        >
          Start from a blank board
        </button>
      </div>
      <AlignmentBoard conferences={draft} onChange={setDraft} />
      <div className="universe-save-bar">
        <span className="fine-print">
          {waiting
            ? `Place the ${waiting} unassigned schools to save.`
            : changed
              ? 'You have changes that are not saved yet.'
              : 'No changes yet.'}
        </span>
        <button type="button" disabled={!changed} onClick={() => setDraft(start)}>
          Undo changes
        </button>
        <button type="button" className="primary" disabled={!changed || waiting > 0} onClick={keep}>
          <Check size={15} /> Save conferences
        </button>
      </div>
    </section>
  );
}

/** Copy for a universe someone is looking at: it joins their own universes on this device. */
export function CopyUniverse({ file }: { file: E.UniverseFile }) {
  const [have, setHave] = useState<boolean>(),
    [working, setWorking] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    void U.findUniverse(file).then((e) => live && setHave(!!e));
    return () => {
      live = false;
    };
  }, [file]);
  return (
    <Section
      title={file.name}
      actions={
        <button
          type="button"
          className={have ? '' : 'primary'}
          disabled={have !== false || working}
          onClick={() => {
            setWorking(true);
            setError('');
            U.keepUniverse(file)
              .then(() => setHave(true))
              .catch((e: Error) => setError(e.message))
              .finally(() => setWorking(false));
          }}
        >
          {have ? <Check size={15} /> : <Copy size={15} />}
          {` ${have ? 'In My Universes' : working ? 'Copying…' : 'Copy to My Universes'}`}
        </button>
      }
    >
      {E.dropInSummary(file) && <p className="fine-print">{E.dropInSummary(file)}</p>}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </Section>
  );
}

/** The universe's conferences on the alignment board, to look at: a school opens its card. */
function ConferencesView({ file }: { file?: E.UniverseFile }) {
  const map = useMemo(() => E.fileAlignment(file, true) ?? E.alignments(true), [file]),
    [viewing, setViewing] = useState('');
  return (
    <section className="universe-alignment">
      <AlignmentBoard conferences={map} onChange={() => undefined} readOnly onSchool={setViewing} />
      {viewing && <SchoolCard school={viewing} file={file} onClose={() => setViewing('')} />}
    </section>
  );
}

/** Schools grouped as the universe's map has them, then the basketball-only schools. */
function schoolGroups(file: E.UniverseFile | undefined) {
  const map = E.fileAlignment(file, true) ?? E.alignments(true),
    placed = new Set(map.flatMap((c) => c.teams.map(E.originOf))),
    founded = new Set((file?.founded ?? []).map((f) => f.id));
  return [
    ...map.map((c) => ({
      name: c.name,
      ids: c.teams.map(E.originOf).filter((id) => !founded.has(id)),
    })),
    {
      name: 'Basketball only',
      ids: UNI.SCHOOL_IDS.filter((id) => !placed.has(id) && !file?.removed?.includes(id)),
    },
  ].filter((g) => g.ids.length);
}

function SchoolsPanel({
  file,
  base,
  save,
  working,
  readOnly,
}: {
  file?: E.UniverseFile;
  base: () => E.UniverseFile;
  save: Save;
  working: boolean;
  readOnly: boolean;
}) {
  const [query, setQuery] = useState(''),
    [editing, setEditing] = useState(''),
    [founding, setFounding] = useState(false),
    [removing, setRemoving] = useState('');
  const groups = useMemo(() => schoolGroups(file), [file]),
    q = query.trim().toLowerCase(),
    edited = new Set([
      ...(file?.schools ?? []).map((s) => s.id),
      ...Object.keys(file?.rosterEdits ?? {}),
    ]);
  function remove(id: string) {
    const f = base();
    void save(
      {
        ...f,
        founded: (f.founded ?? []).filter((x) => x.id !== id),
        ...(f.rosterEdits
          ? {
              rosterEdits: Object.fromEntries(
                Object.entries(f.rosterEdits).filter(([school]) => school !== id),
              ),
            }
          : {}),
        ...(f.alignment
          ? {
              alignment: f.alignment.map((c) => ({ ...c, teams: c.teams.filter((t) => t !== id) })),
            }
          : {}),
      },
      id + ' removed.',
    )
      .then(() => setRemoving(''))
      .catch(() => undefined);
  }
  return (
    <>
      {(!readOnly || !!file?.founded?.length) && (
        <Section
          title="Custom schools"
          className="universe-custom-schools"
          actions={
            !readOnly && (
              <button
                type="button"
                className="primary"
                disabled={working}
                onClick={() => setFounding(true)}
              >
                <Plus size={15} /> Create Custom School
              </button>
            )
          }
        >
          {file?.founded?.length ? (
            <ul className="universe-rows">
              {file.founded.map((f) => (
                <li key={f.id}>
                  <img
                    className="school-logo"
                    src={E.customLogo({ name: f.id, primary: f.primary, secondary: f.secondary })}
                    alt=""
                    width={32}
                    height={32}
                  />
                  <span>
                    <b>{`${f.id} ${f.nickname}`}</b>
                    <Facts
                      items={[
                        f.city + ', ' + f.state,
                        UNI.conferenceName(f.conference),
                        f.plan === 'boosters' ? 'Booster-backed' : 'Community start',
                      ]}
                    />
                  </span>
                  {readOnly ? null : removing === f.id ? (
                    <button
                      type="button"
                      className="danger small"
                      disabled={working}
                      onClick={() => remove(f.id)}
                    >
                      <Trash2 size={15} /> Remove for good
                    </button>
                  ) : (
                    <button type="button" className="small" onClick={() => setRemoving(f.id)}>
                      <Trash2 size={15} /> Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-state">No custom schools yet.</p>
          )}
        </Section>
      )}
      <Section title="Schools">
        <div className="search-control">
          <Search size={17} />
          <input
            aria-label="Find a school"
            placeholder="Find a school…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {groups.map((g) => {
          const ids = g.ids.filter(
            (id) =>
              !q || E.activeName(id).toLowerCase().includes(q) || id.toLowerCase().includes(q),
          );
          if (!ids.length) return null;
          return (
            <div key={g.name} className="universe-group">
              <h3>
                {`${g.name} `}
                <small>{ids.length}</small>
              </h3>
              <div className="universe-school-grid">
                {ids.map((id) => {
                  const name = E.activeName(id);
                  return (
                    <button
                      type="button"
                      key={id}
                      className="universe-school"
                      onClick={() => setEditing(id)}
                    >
                      <SchoolLogo name={name} size={32} />
                      <span>
                        <b>{name}</b>
                        <small>
                          {`${
                            readOnly
                              ? [E.schoolFact(name)?.city, E.schoolFact(name)?.state]
                                  .filter(Boolean)
                                  .join(', ')
                              : edited.has(id)
                                ? 'Edited'
                                : 'Game default'
                          }${!readOnly && name !== id ? ' · was ' + id : ''}`}
                        </small>
                      </span>
                      {readOnly && (
                        <Grade
                          letter={E.schoolFact(name)?.grade ?? HD.startingGrade('mbb', name)}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </Section>
      {file?.removed?.length ? (
        <Section
          title="Left out of this universe"
          actions={
            !readOnly && (
              <button
                type="button"
                disabled={working}
                onClick={() =>
                  void save({ ...base(), removed: [] }, 'Every left-out school is back.').catch(
                    () => undefined,
                  )
                }
              >
                <Undo2 size={15} />
                {` Bring All ${file.removed.length} Back`}
              </button>
            )
          }
        >
          <ul className="universe-rows">
            {file.removed.map((id) => (
              <li key={id}>
                <SchoolLogo name={id} size={32} />
                <span>
                  <b>{id}</b>
                  <small>{E.schoolLevel(id)}</small>
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    className="small"
                    disabled={working}
                    onClick={() =>
                      void save(
                        { ...base(), removed: file.removed!.filter((x) => x !== id) },
                        id + ' is back.',
                      ).catch(() => undefined)
                    }
                  >
                    <Undo2 size={15} /> Bring back
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {editing && readOnly && (
        <SchoolCard school={E.activeName(editing)} file={file} onClose={() => setEditing('')} />
      )}
      {editing && !readOnly && (
        <SchoolSheet
          id={editing}
          file={file}
          working={working}
          onClose={() => setEditing('')}
          keepRosterEdit={async (sport, slot, patch) => {
            const f = base(),
              school = f.rosterEdits?.[editing],
              rows = school?.[sport];
            await save(
              {
                ...f,
                rosterEdits: {
                  ...f.rosterEdits,
                  [editing]: {
                    ...school,
                    [sport]: { ...rows, [slot]: { ...rows?.[slot], ...patch } },
                  },
                },
              },
              'Player saved.',
            );
          }}
          onSave={({ identity, conference }) => {
            const f = base(),
              moved = conference
                ? UNI.alignmentOf(
                    (E.fileAlignment(file, true) ?? E.alignments(true)).map((c) => ({
                      ...c,
                      teams:
                        c.name === conference
                          ? [...c.teams, E.activeName(editing)]
                          : c.teams.filter((t) => t !== E.activeName(editing)),
                    })),
                  )
                : undefined;
            void save(
              {
                ...f,
                schools: [
                  ...f.schools.filter((s) => s.id !== editing),
                  ...(identity ? [{ id: editing, ...identity }] : []),
                ],
                ...(moved ? { alignment: moved } : {}),
              },
              (identity?.name ?? editing) + ' saved.',
            )
              .then(() => setEditing(''))
              .catch(() => undefined);
          }}
        />
      )}
      {founding && (
        <FoundSchool
          file={file}
          onClose={() => setFounding(false)}
          onFounded={async (next, school) => {
            await save(next, school + ' was founded.');
            setFounding(false);
          }}
        />
      )}
    </>
  );
}

const DIVISION_LABEL: Record<string, string> = {
  power: 'FBS · power conference',
  'non-power': 'FBS',
  fcs: 'FCS',
};

/** A whole-number field: blank while typing, kept within its limits when saved. */
function NumberField({
  label,
  help,
  value,
  onChange,
  scale = 1,
  step = 1,
}: {
  label: string;
  help?: string;
  value: number;
  onChange: (v: number) => void;
  /** Shown divided by this (1,000,000 shows dollars as millions). */
  scale?: number;
  step?: number;
}) {
  const shown = Math.round((value / scale) * 10) / 10;
  const [text, setText] = useState(String(shown));
  return (
    <Field label={label}>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() && Number.isFinite(n)) onChange(Math.round(n * scale));
        }}
        onBlur={() => setText(String(Math.round((value / scale) * 10) / 10))}
      />
      {help && <small className="fine-print">{help}</small>}
    </Field>
  );
}

type SchoolEdit = { identity?: UNI.SchoolIdentity; conference?: string };

function SchoolSheet({
  id,
  file,
  working,
  onClose,
  onSave,
  keepRosterEdit,
}: {
  keepRosterEdit: KeepRosterEdit;
  id: string;
  file?: E.UniverseFile;
  working: boolean;
  onClose: () => void;
  /** The school's entry (undefined goes back to the game's own) and its football conference. */
  onSave: (edit: SchoolEdit) => void;
}) {
  const name = E.activeName(id),
    own = file?.schools.find((s) => s.id === id),
    game = useMemo(() => E.gameRatings(name), [name]),
    map = useMemo(() => E.fileAlignment(file, true) ?? E.alignments(true), [file]),
    home = map.find((c) => c.teams.includes(name));
  const sports = sportsOf(name, map);
  const [viewRoster, setViewRoster] = useState(false),
    [draft, setDraft] = useState(() => identityOf(file, id)),
    [ratings, setRatings] = useState<Record<UNI.ProfileRating, number>>(() => ({
      ...game,
      ...own?.ratings,
    })),
    [numbers, setNumbers] = useState<Partial<Record<keyof typeof UNI.PROFILE_LIMITS, number>>>(
      () => ({
        ...(own?.fanSupport !== undefined ? { fanSupport: own.fanSupport } : {}),
        ...(own?.capacity ? { capacity: own.capacity } : {}),
        ...(own?.revenue ? { revenue: own.revenue } : {}),
        ...(own?.endowment !== undefined ? { endowment: own.endowment } : {}),
        ...(own?.enrollment ? { enrollment: own.enrollment } : {}),
      }),
    ),
    [conference, setConference] = useState(home?.name ?? ''),
    [error, setError] = useState('');
  const defaults = E.profileDefaults(name, ratings),
    value = { ...defaults, ...numbers },
    overall = E.startingRating(ratings),
    tier = map.find((c) => c.name === conference)?.tier;
  const set = (k: keyof UNI.SchoolIdentity, v: string) => setDraft({ ...draft, [k]: v });
  const setNumber = (k: keyof typeof UNI.PROFILE_LIMITS, v: number) =>
    setNumbers({ ...numbers, [k]: v });
  async function upload(f: File) {
    try {
      if (f.size > 5000000 || !['image/png', 'image/jpeg', 'image/webp'].includes(f.type))
        throw Error('Choose a PNG, JPG or WebP under 5 MB.');
      const image = await createImageBitmap(f),
        canvas = document.createElement('canvas');
      canvas.width = canvas.height = 200;
      const scale = Math.min(200 / image.width, 200 / image.height);
      canvas
        .getContext('2d')!
        .drawImage(
          image,
          (200 - image.width * scale) / 2,
          (200 - image.height * scale) / 2,
          image.width * scale,
          image.height * scale,
        );
      image.close();
      setDraft({ ...draft, logo: canvas.toDataURL('image/webp', 0.85) });
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function keep() {
    const look = Object.fromEntries(
        Object.entries(draft)
          .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
          .filter(([, v]) => v),
      ) as UNI.SchoolIdentity,
      changed = Object.fromEntries(
        UNI.PROFILE_RATINGS.filter((k) => ratings[k] !== game[k]).map((k) => [k, ratings[k]]),
      ),
      kept = Object.fromEntries(
        (Object.keys(UNI.PROFILE_LIMITS) as (keyof typeof UNI.PROFILE_LIMITS)[])
          .filter((k) => numbers[k] !== undefined && numbers[k] !== defaults[k])
          .map((k) => {
            const [lo, hi] = UNI.PROFILE_LIMITS[k];
            return [k, Math.max(lo, Math.min(hi, numbers[k]!))];
          }),
      );
    onSave({
      identity: {
        ...look,
        ...(Object.keys(changed).length ? { ratings: changed } : {}),
        ...kept,
      },
      ...(home && conference !== home.name ? { conference } : {}),
    });
  }
  if (viewRoster)
    return (
      <SchoolCard
        school={name}
        file={file}
        initialTab={sports[0]}
        keepRosterEdit={keepRosterEdit}
        onClose={() => setViewRoster(false)}
      />
    );
  return (
    <Sheet
      title={draft.name || id}
      close={onClose}
      actions={
        <>
          {own ? (
            <button type="button" disabled={working} onClick={() => onSave({})}>
              Back to game default
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            className="primary"
            disabled={working || !draft.name.trim()}
            onClick={keep}
          >
            <Check size={15} /> Save school
          </button>
        </>
      }
    >
      <div className="universe-school-form">
        {sports.length > 0 && (
          <button type="button" onClick={() => setViewRoster(true)}>
            Edit roster
          </button>
        )}
        <h3>Identity</h3>
        <div className="alignment-identity">
          <img
            className="school-logo"
            src={
              draft.logo ||
              E.customLogo({
                name: draft.name || id,
                primary: draft.primary!,
                secondary: draft.secondary!,
              })
            }
            alt=""
            width={64}
            height={64}
          />
          <div className="action-row">
            <FileButton
              small
              accept="image/png,image/jpeg,image/webp"
              onFile={(f) => void upload(f)}
            >
              <Upload size={15} /> Logo
            </FileButton>
            {draft.logo && (
              <button type="button" className="small" onClick={() => set('logo', '')}>
                Use drawn badge
              </button>
            )}
          </div>
        </div>
        <Field label="School name">
          <input maxLength={40} value={draft.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <div className="field-row">
          <Field label="Nickname">
            <input
              maxLength={60}
              value={draft.nickname}
              onChange={(e) => set('nickname', e.target.value)}
            />
          </Field>
          <Field label="Short name">
            <input
              maxLength={5}
              value={draft.abbr}
              onChange={(e) => set('abbr', e.target.value.toUpperCase())}
            />
          </Field>
        </div>
        <div className="field-row">
          <Field label="Primary color">
            <input
              type="color"
              value={draft.primary}
              onChange={(e) => set('primary', e.target.value)}
            />
          </Field>
          <Field label="Secondary color">
            <input
              type="color"
              value={draft.secondary}
              onChange={(e) => set('secondary', e.target.value)}
            />
          </Field>
        </div>
        {home && (
          <>
            <h3>Conference</h3>
            <Field label="Football conference">
              <Select value={conference} onChange={(e) => setConference(e.target.value)}>
                {map
                  .filter((c) => c.id !== AL.UNASSIGNED)
                  .map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <p className="fine-print">{`Division: ${DIVISION_LABEL[tier ?? 'non-power'] ?? 'FBS'}`}</p>
          </>
        )}
        <h3>Program</h3>
        <div className="school-ratings">
          <div className="school-ratings-result">
            <span>Program grade</span>
            <b aria-label={'Program grade for ' + name}>{E.grade(overall)}</b>
            <small>{`Average of the first five ratings (${overall})`}</small>
          </div>
          {UNI.PROFILE_RATINGS.map((k) => (
            <div key={k} className="school-rating">
              <span>
                {RATING_LABELS[k][0]}
                <small>{RATING_LABELS[k][1]}</small>
              </span>
              <b>{E.grade(ratings[k])}</b>
              <Stepper
                label={RATING_LABELS[k][0] + ' for ' + name}
                value={ratings[k]}
                min={30}
                max={99}
                onChange={(v) => setRatings({ ...ratings, [k]: v })}
              />
            </div>
          ))}
          <div className="school-rating">
            <span>Fan support</span>
            <b>{E.grade(value.fanSupport)}</b>
            <Stepper
              label={'Fan support for ' + name}
              value={value.fanSupport}
              min={10}
              max={100}
              onChange={(v) => setNumber('fanSupport', v)}
            />
          </div>
        </div>
        <h3>Money and campus</h3>
        <div className="field-row">
          <NumberField
            label="Athletics budget ($ millions a year)"
            value={value.revenue}
            scale={1000000}
            step={0.1}
            onChange={(v) => setNumber('revenue', v)}
          />
          <NumberField
            label="Endowment ($ millions)"
            value={value.endowment}
            scale={1000000}
            step={1}
            onChange={(v) => setNumber('endowment', v)}
          />
        </div>
        <div className="field-row">
          <NumberField
            label="Stadium seats"
            value={value.capacity}
            onChange={(v) => setNumber('capacity', v)}
          />
          <NumberField
            label="Enrollment"
            value={value.enrollment}
            onChange={(v) => setNumber('enrollment', v)}
          />
        </div>
        {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      </div>
    </Sheet>
  );
}
