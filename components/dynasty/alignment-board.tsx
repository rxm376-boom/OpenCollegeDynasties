'use client';
import { SchoolLogo } from './school-logo';
import { Fragment, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  GripVertical,
  MapPin,
  Plus,
  Settings2,
  Undo2,
  Upload,
} from 'lucide-react';
import { Change, FileButton, Select, Facts, Field, Readout } from './ui';
import { Notice, Sheet } from './overlay';
import * as E from '../../lib/dynasty/engine';
import { readableInk } from '../../lib/dynasty/school-colors';
import { ConferencePolicyFields } from './conference-membership';
import {
  UNASSIGNED,
  CONFERENCE_COLORS,
  conferenceColor,
  type ConferenceIdentity,
  conferenceStats,
  moveSchool,
  stageUnassigned,
} from '../../lib/dynasty/alignment';
import { FootprintMap, SchoolFacts } from './data-center';
import { ConferenceFields, PolicyFields, defaultPolicy, type Policy } from './configuration';
import { SchoolRatingsEditor, startingGradeOf } from './school-ratings';
import { ConferenceScheduleFields, SeriesFields } from './schedule-settings';
import type { ScheduleRules } from '../../lib/dynasty/schedule-rules';
import { Tabs } from './tabs';
/** The emblems a conference crest can carry, picked by the conference's id. */
const EMBLEMS = [
  'M20 9l3.2 6.6 7.3 1-5.3 5.1 1.3 7.2L20 25.5l-6.5 3.4 1.3-7.2-5.3-5.1 7.3-1z',
  'M9 16l11 7 11-7v5l-11 7-11-7z M9 24l11 7 11-7v4l-11 7-11-7z',
  'M20 8l10 12-10 12-10-12z',
  'M12 12h16v4H12z M12 19h16v4H12z M12 26h16v4H12z',
  'M20 8c6 6 8 10 8 14a8 8 0 0 1-16 0c0-4 2-8 8-14z',
  'M10 30l10-20 10 20h-5l-5-10-5 10z',
];
const hash = (text: string) => [...text].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
/**
 * A conference's mark: its own logo when it has one, otherwise a crest in its colors with an
 * emblem, never letters.
 */
export function ConferenceLogo({
  conference: c,
  size = 40,
}: {
  conference: ConferenceIdentity;
  size?: number;
}) {
  if (c.logo) return <img src={c.logo} alt="" width={size} height={size} className="school-logo" />;
  const color = conferenceColor(c),
    trim = readableInk(color),
    emblem = EMBLEMS[hash(c.id || c.name) % EMBLEMS.length];
  return (
    <svg
      className="conference-mark"
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label={c.name}
    >
      <path d="M20 2l16 5v12c0 9.5-6.6 16.3-16 19C10.6 35.3 4 28.5 4 19V7z" fill={trim} />
      <path d="M20 5l13 4v10c0 7.9-5.4 13.6-13 16C12.4 32.6 7 26.9 7 19V9z" fill={color} />
      <path d={emblem} fill={trim} />
    </svg>
  );
}
export function ConferenceSettings({
  conference: c,
  onSave,
  onDelete,
  policy,
  onPolicy,
  scheduleRules,
  onScheduleRules,
}: {
  conference: E.Conference;
  onSave: (c: E.Conference) => void;
  onDelete?: () => void;
  policy?: Policy;
  onPolicy?: (p: Policy) => void;
  /** Setup only: the schedule rules, for this conference's own scheduling. */
  scheduleRules?: ScheduleRules;
  onScheduleRules?: (r: ScheduleRules) => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(c)),
    [p, setP] = useState(policy || defaultPolicy),
    [rules, setRules] = useState(scheduleRules),
    [tab, setTab] = useState<'identity' | 'schedule' | 'membership' | 'tv'>('identity'),
    [error, setError] = useState('');
  async function upload(file?: File) {
    if (!file) return;
    try {
      if (file.size > 5000000 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
        throw Error('Choose a PNG, JPG or WebP under 5 MB.');
      const image = await createImageBitmap(file),
        canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 160;
      const ctx = canvas.getContext('2d')!,
        scale = Math.min(160 / image.width, 160 / image.height);
      ctx.drawImage(
        image,
        (160 - image.width * scale) / 2,
        (160 - image.height * scale) / 2,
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
  return (
    <>
      <div className="alignment-identity">
        <ConferenceLogo conference={draft} size={55} />
        <div>
          <b>{draft.name}</b>
          <small>{`${draft.teams.length} schools`}</small>
        </div>
      </div>
      <Tabs
        label={draft.name + ' settings'}
        level={2}
        value={tab}
        onChange={setTab}
        items={[
          ['identity', 'Conference'],
          ...(rules ? ([['schedule', 'Schedule']] as const) : []),
          ['membership', 'Membership'],
          ...(onPolicy ? ([['tv', 'TV payouts']] as const) : []),
        ]}
      />
      {tab === 'identity' && (
        <>
          <ConferenceFields conference={draft} onChange={setDraft} />
          <div className="field-row">
            <Field label="Conference color">
              <input
                aria-label="Conference color"
                type="color"
                value={conferenceColor(draft)}
                onChange={(e) => setDraft({ ...draft, color: e.target.value })}
              />
            </Field>
            <Field label="Logo">
              <Select
                aria-label="Conference logo"
                value={draft.logo ? 'uploaded' : ''}
                onChange={(e) => !e.target.value && setDraft({ ...draft, logo: undefined })}
              >
                <option value="">Initials</option>
                {draft.logo && <option value="uploaded">Uploaded logo</option>}
              </Select>
            </Field>
          </div>
          <FileButton accept="image/png,image/jpeg,image/webp" onFile={upload}>
            <Upload size={15} /> Upload a logo
          </FileButton>
        </>
      )}
      {tab === 'schedule' && rules && (
        <ConferenceScheduleFields conference={draft} rules={rules} onChange={setRules} />
      )}
      {tab === 'membership' && (
        <ConferencePolicyFields
          conference={draft}
          value={draft.governance || E.defaultConferencePolicy(draft)}
          onChange={(governance) => setDraft({ ...draft, governance })}
        />
      )}
      {tab === 'tv' && onPolicy && <PolicyFields value={p} onChange={setP} />}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      <div className="action-row">
        <button
          type="button"
          className="primary"
          onClick={() => {
            if (!draft.name.trim()) {
              setError('Enter a conference name.');
              return;
            }
            if (
              onPolicy &&
              Math.abs(p.weights.equal + p.weights.audience + p.weights.performance - 100) > 0.00001
            ) {
              setError('Payout shares must total 100%.');
              return;
            }
            onPolicy?.(p);
            if (rules) onScheduleRules?.(rules);
            onSave(draft);
          }}
        >
          Apply conference settings
        </button>
        {onDelete && (
          <button type="button" className="danger" onClick={onDelete}>
            Delete conference
          </button>
        )}
      </div>
    </>
  );
}
type Props = {
  conferences: E.Conference[];
  onChange: (cs: E.Conference[]) => void;
  policies?: Record<string, Policy>;
  onPolicies?: (p: Record<string, Policy>) => void;
  world?: E.World;
  readOnly?: boolean;
  onSchool?: (n: string) => void;
  onMap?: (c: E.Conference) => void;
  /** Setup only: each school's edited starting attributes. */
  ratings?: Record<string, E.StartingAttributes>;
  onRatings?: (name: string, v: E.StartingAttributes | undefined) => void;
  /** Setup only: schedule rules, edited per conference and per school. */
  scheduleRules?: ScheduleRules;
  onScheduleRules?: (r: ScheduleRules) => void;
  /** Another sport's board (basketball): each school's home state and team rating, how a rating
   * reads as a grade, and what the board's one division is called. */
  sport?: {
    school: (n: string) => { state: string; rating: number };
    grade: (rating: number) => string;
    division: string;
  };
};
export default function AlignmentBoard({
  conferences: cs,
  onChange,
  policies,
  onPolicies,
  world,
  readOnly = false,
  onSchool,
  onMap,
  ratings,
  onRatings,
  scheduleRules,
  onScheduleRules,
  sport,
}: Props) {
  const [history, setHistory] = useState<E.Conference[][]>([]),
    [dialog, setDialog] = useState<
      'move' | 'edit' | 'create' | 'delete' | 'map' | 'profile' | 'ratings' | 'series' | null
    >(null),
    [selected, setSelected] = useState(''),
    [target, setTarget] = useState(''),
    [group, setGroup] = useState(''),
    [editId, setEditId] = useState(''),
    [error, setError] = useState('');
  const owner = (n: string) => cs.find((c) => c.teams.includes(n)),
    source = owner(selected),
    dest = cs.find((c) => c.id === target),
    editing = cs.find((c) => c.id === editId),
    free = cs.find((c) => c.id === UNASSIGNED),
    divisions = (['FBS', 'FCS'] as const)
      .map((d) => ({
        d,
        list: cs.filter((c) => c.id !== UNASSIGNED && (c.tier === 'fcs') === (d === 'FCS')),
      }))
      .filter((x) => x.list.length);

  function change(next: E.Conference[]) {
    setHistory((h) => [...h.slice(-29), structuredClone(cs)]);
    onChange(next);
    setError('');
  }
  function select(n: string, t = '') {
    setSelected(n);
    setTarget(t);
    setGroup('');
    setDialog('move');
  }
  function close() {
    setDialog(null);
    setError('');
  }
  function clean(next: E.Conference[]) {
    return next.filter((c) => c.id !== UNASSIGNED || c.teams.length);
  }
  const next = selected && dest ? moveSchool(cs, selected, target, group || undefined) : null,
    fromNext = next?.find((c) => c.id === source?.id),
    toNext = next?.find((c) => c.id === target);
  const summary = (c: E.Conference) => {
    const a = sport
      ? (() => {
          const list = c.teams.map(sport.school);
          return {
            count: list.length,
            states: [...new Set(list.map((x) => x.state))],
            grade: list.length
              ? sport.grade(list.reduce((n, x) => n + x.rating, 0) / list.length)
              : '—',
          };
        })()
      : conferenceStats(c);
    return (
      <Facts
        items={[
          { label: 'Schools', value: a.count },
          { label: 'States', value: a.states.length },
          { label: 'Avg. grade', value: a.grade },
        ]}
      />
    );
  };
  function schoolChip(n: string) {
    const f = sport ? sport.school(n) : E.schoolFact(n);
    return (
      <button
        type="button"
        className="alignment-school"
        key={n}
        draggable={!readOnly}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', n);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onClick={() => (readOnly ? onSchool?.(n) : select(n))}
        aria-label={(readOnly ? 'View ' : 'Move ') + n}
      >
        <SchoolLogo name={n} size={26} />
        <span>
          <b>{n}</b>
          <small>{f.state}</small>
        </span>
        <strong>
          {sport
            ? sport.grade(sport.school(n).rating)
            : world
              ? E.grade(E.power(world, n))
              : startingGradeOf(n, ratings?.[n])}
        </strong>
        {!readOnly && <GripVertical size={13} />}
      </button>
    );
  }
  return (
    <div className="alignment-builder">
      <div className="alignment-toolbar">
        {!readOnly && (
          <>
            <button
              type="button"
              disabled={!history.length}
              aria-label="Undo alignment change"
              onClick={() => {
                const prior = history.at(-1);
                if (prior) {
                  onChange(prior);
                  setHistory((h) => h.slice(0, -1));
                }
              }}
            >
              <Undo2 size={16} />
              <span>Undo</span>
            </button>
            <button type="button" className="primary" onClick={() => setDialog('create')}>
              <Plus size={16} /> Conference
            </button>
          </>
        )}
      </div>
      <div className="alignment-board-summary">
        <span>
          {divisions.map(({ d, list }, i) => (
            <Fragment key={d}>
              {i > 0 && ' · '}
              <b>{list.length}</b>
              {` ${sport?.division ?? d} conferences, `}
              <b>{list.flatMap((c) => c.teams).length}</b> schools
            </Fragment>
          ))}
          {free?.teams.length ? (
            <>
              {` · `}
              <strong>{`${free.teams.length} unassigned`}</strong>
            </>
          ) : null}
        </span>
      </div>
      <nav className="alignment-jump" aria-label="Conference board navigation" tabIndex={0}>
        {cs.map((c) => (
          <button
            type="button"
            key={c.id}
            onClick={() => {
              document
                .getElementById('board-' + c.id)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            {c.name}
            <small>{c.teams.length}</small>
          </button>
        ))}
      </nav>
      <div className="alignment-board">
        {cs.map((c) => (
          <section
            id={'board-' + c.id}
            key={c.id}
            className={'alignment-conference ' + (c.id === UNASSIGNED ? 'is-unassigned' : '')}
            style={
              {
                '--conference-accent': conferenceColor(c),
              } as React.CSSProperties
            }
            onDragOver={(e) => {
              if (!readOnly) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const n = e.dataTransfer.getData('text/plain');
              if (!readOnly && E.schoolFact(n)) select(n, c.id);
            }}
          >
            <header>
              <ConferenceLogo conference={c} size={39} />
              <div>
                <small>
                  {c.id === UNASSIGNED
                    ? 'ASSIGN BEFORE STARTING'
                    : c.tier === 'power'
                      ? 'POWER'
                      : 'NON-POWER'}
                </small>
                <h2>{c.name}</h2>
              </div>
              {!readOnly && c.id !== UNASSIGNED && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={'Settings for ' + c.name}
                  onClick={() => {
                    setEditId(c.id);
                    setDialog('edit');
                  }}
                >
                  <Settings2 size={16} />
                </button>
              )}
            </header>
            <div className="alignment-conf-summary">
              {summary(c)}
              {
                <button
                  type="button"
                  className="text-link"
                  onClick={() => {
                    if (onMap) onMap(c);
                    else {
                      setEditId(c.id);
                      setDialog('map');
                    }
                  }}
                >
                  <MapPin size={13} /> Map
                </button>
              }
            </div>
            {
              <div className="alignment-members">
                {(c.groups?.length ? c.groups : [{ id: 'all', name: '', teams: c.teams }]).map(
                  (g) => (
                    <div
                      className="alignment-division"
                      key={g.id}
                      onDragOver={(e) => {
                        if (!readOnly) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const n = e.dataTransfer.getData('text/plain');
                        if (!readOnly && E.schoolFact(n)) {
                          select(n, c.id);
                          setGroup(g.id === 'all' ? '' : g.id);
                        }
                      }}
                    >
                      {g.name && (
                        <h3>
                          {g.name}
                          <span>{g.teams.length}</span>
                        </h3>
                      )}
                      {g.teams.map(schoolChip)}
                    </div>
                  ),
                )}
                {c.groups?.length
                  ? c.teams
                      .filter((n) => !c.groups!.some((g) => g.teams.includes(n)))
                      .map(schoolChip)
                  : null}
              </div>
            }
          </section>
        ))}
      </div>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      {dialog && (
        <Sheet
          title={
            dialog === 'move'
              ? 'Move ' + selected
              : dialog === 'edit'
                ? 'Conference settings'
                : dialog === 'create'
                  ? 'Create conference'
                  : dialog === 'delete'
                    ? 'Delete ' + editing?.name
                    : dialog === 'map'
                      ? editing?.name + ' footprint'
                      : dialog === 'profile'
                        ? selected
                        : dialog === 'ratings'
                          ? selected + ' ratings'
                          : dialog === 'series'
                            ? selected + ' series'
                            : ''
          }
          close={close}
        >
          {dialog === 'map' && editing ? (
            <FootprintMap
              teams={editing.teams}
              name={editing.name}
              color={editing.color}
              profile={(n) => {
                setSelected(n);
                setDialog('profile');
              }}
            />
          ) : dialog === 'profile' ? (
            <SchoolFacts name={selected} />
          ) : dialog === 'series' && scheduleRules && onScheduleRules ? (
            <>
              <button
                type="button"
                className="text-link sheet-step-back"
                onClick={() => setDialog('move')}
              >
                <ArrowLeft size={14} />
                {` Move ${selected}`}
              </button>
              <SeriesFields
                school={selected}
                rules={scheduleRules}
                conferences={cs}
                onChange={onScheduleRules}
              />
            </>
          ) : dialog === 'ratings' && onRatings ? (
            <>
              <button
                type="button"
                className="text-link sheet-step-back"
                onClick={() => setDialog('move')}
              >
                <ArrowLeft size={14} />
                {` Move ${selected}`}
              </button>
              <SchoolRatingsEditor
                name={selected}
                value={ratings?.[selected]}
                onChange={(v) => onRatings(selected, v)}
              />
            </>
          ) : dialog === 'move' && source ? (
            <>
              <div className="alignment-selected">
                <SchoolLogo name={selected} size={26} />
                <div>
                  <h3>{selected}</h3>
                  <p>
                    {`${source.name}${
                      source.groups?.find((g) => g.teams.includes(selected))
                        ? ' · ' + source.groups.find((g) => g.teams.includes(selected))!.name
                        : ''
                    }`}
                  </p>
                </div>
                {onSchool && (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onSchool(selected);
                    }}
                  >
                    Profile
                  </button>
                )}
                {onRatings && (
                  <button type="button" onClick={() => setDialog('ratings')}>
                    {`Ratings · ${startingGradeOf(selected, ratings?.[selected])}`}
                  </button>
                )}
                {onScheduleRules && scheduleRules && (
                  <button type="button" onClick={() => setDialog('series')}>{`Series (${
                    (scheduleRules.locks || []).filter((l) => [l.home, l.away].includes(selected))
                      .length
                  })`}</button>
                )}
              </div>
              {!target ? (
                <>
                  <div className="alignment-destinations">
                    {cs
                      .filter((c) => c.id !== source.id || !!c.groups?.length)
                      .map((c) => (
                        <button type="button" key={c.id} onClick={() => setTarget(c.id)}>
                          <ConferenceLogo conference={c} size={32} />
                          <span>
                            <b>{c.name}</b>
                            <small>{`${c.teams.length} schools · ${c.tier}`}</small>
                          </span>
                          <ArrowRight size={16} />
                        </button>
                      ))}
                  </div>
                </>
              ) : dest && next && toNext && fromNext ? (
                <>
                  <button
                    type="button"
                    className="text-link sheet-step-back"
                    onClick={() => setTarget('')}
                  >
                    <ArrowLeft size={14} /> Other destinations
                  </button>
                  {!!dest.groups?.length && (
                    <label>
                      Destination division
                      <Select
                        aria-label="Move destination division"
                        value={
                          group || toNext.groups?.find((g) => g.teams.includes(selected))?.id || ''
                        }
                        onChange={(e) => setGroup(e.target.value)}
                      >
                        {dest.groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </Select>
                    </label>
                  )}
                  <div className="alignment-move-path">
                    <ConferenceLogo conference={source} />
                    <span>{source.name}</span>
                    <ArrowRight size={19} />
                    <ConferenceLogo conference={dest} />
                    <span>{dest.name}</span>
                  </div>
                  <div className="alignment-move-preview" aria-label="Alignment move preview">
                    {[source, ...(source.id === dest.id ? [] : [dest])].map((before) => {
                      const after = next.find((c) => c.id === before.id)!,
                        a = conferenceStats(before),
                        b = conferenceStats(after);
                      return (
                        <section key={before.id}>
                          <h3>{before.name}</h3>
                          <Readout
                            items={[
                              { label: 'Schools', value: <Change from={a.count} to={b.count} /> },
                              {
                                label: 'States',
                                value: <Change from={a.states.length} to={b.states.length} />,
                              },
                              {
                                label: 'Enrollment',
                                value: (
                                  <Change
                                    from={a.enrollment.total?.toLocaleString() || '—'}
                                    to={b.enrollment.total?.toLocaleString() || '—'}
                                  />
                                ),
                              },
                              {
                                label: 'Athletics Revenue',
                                value: (
                                  <Change
                                    from={a.revenue.total === null ? '—' : E.money(a.revenue.total)}
                                    to={b.revenue.total === null ? '—' : E.money(b.revenue.total)}
                                  />
                                ),
                              },
                            ]}
                          />
                          <p className="fine-print">Resulting members</p>
                          <div className="preview-members">
                            {after.teams.map((n) => (
                              <span key={n} className={n === selected ? 'incoming-school' : ''}>
                                <SchoolLogo name={n} size={26} />
                                {n}
                              </span>
                            ))}
                          </div>
                          {before.teams.includes(selected) && !after.teams.includes(selected) && (
                            <p className="loss">{`− ${selected}`}</p>
                          )}
                        </section>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="primary alignment-confirm"
                    onClick={() => {
                      change(clean(next));
                      close();
                    }}
                  >
                    Confirm move <Check size={16} />
                  </button>
                </>
              ) : null}
            </>
          ) : dialog === 'edit' && editing ? (
            <ConferenceSettings
              conference={editing}
              scheduleRules={scheduleRules}
              onScheduleRules={onScheduleRules}
              policy={policies?.[editing.id]}
              onPolicy={
                onPolicies ? (p) => onPolicies({ ...policies, [editing.id]: p }) : undefined
              }
              onSave={(c) => {
                change(cs.map((x) => (x.id === c.id ? c : x)));
                close();
              }}
              onDelete={() => setDialog('delete')}
            />
          ) : dialog === 'create' ? (
            <CreateConference
              onCreate={(c) => {
                change([...cs, c]);
                close();
              }}
            />
          ) : dialog === 'delete' && editing ? (
            <>
              <p>
                {`${editing.teams.length} schools will move to the visible Unassigned area. Assign them before applying the alignment.`}
              </p>
              <div className="preview-members">
                {editing.teams.map((n) => (
                  <span key={n}>
                    <SchoolLogo name={n} size={26} />
                    {n}
                  </span>
                ))}
              </div>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  change(stageUnassigned(cs, editing.teams).filter((c) => c.id !== editing.id));
                  close();
                }}
              >
                Delete conference
              </button>
            </>
          ) : null}
        </Sheet>
      )}
    </div>
  );
}
function CreateConference({ onCreate }: { onCreate: (c: E.Conference) => void }) {
  const [name, setName] = useState(''),
    [tier, setTier] = useState('power'),
    [error, setError] = useState('');
  return (
    <>
      <label>
        Conference name
        <input
          aria-label="New conference name"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Classification
        <Select value={tier} onChange={(e) => setTier(e.target.value)}>
          <option value="power">Power</option>
          <option value="non-power">Non-power</option>
        </Select>
      </label>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      <button
        type="button"
        className="primary"
        onClick={() => {
          if (!name.trim()) {
            setError('Enter a conference name.');
            return;
          }
          onCreate({
            id: 'c-' + E.uid(),
            name: name.trim(),
            tier,
            teams: [],
            color: CONFERENCE_COLORS[2],
          });
        }}
      >
        Create conference
      </button>
    </>
  );
}
