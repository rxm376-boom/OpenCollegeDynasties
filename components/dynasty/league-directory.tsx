'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Eye, Orbit } from 'lucide-react';
import * as Net from '../../lib/dynasty/league-client';
import * as CAL from '../../lib/dynasty/calendar';
import { Facts, Field, Section, Select, StatusFlag } from './ui';
import { SportTag } from './calendar';
import type { LeaguePreview } from './league-universe-preview';

const shortTimer = (s: number) =>
  s >= 86400 ? '1 day' : s >= 3600 ? Math.round(s / 3600) + ' hr' : Math.round(s / 60) + ' min';
export const samePace = (a: Net.TurnTimers, b: Net.TurnTimers) =>
  Net.TURN_KINDS.every(([k]) => a[k] === b[k]);
/** The league's universe by name, as its cards show it. */
export const universeName = (u: Net.LeagueListing['universe']) => u?.name ?? 'Standard universe';
export function paceLabel(t: Net.TurnTimers) {
  const pace = Net.PACES.find(([, p]) => samePace(p, t))?.[0],
    each = shortTimer(t.games) + ' game weeks · ' + shortTimer(t.decisions) + ' recruiting turns';
  return pace || each;
}

export const when = (t: number | null) =>
  t
    ? new Date(t).toLocaleString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';
/** The sports a league plays, shown before anyone joins. */
export function SportTags({ sports }: { sports?: CAL.Sport[] }) {
  const list = sports?.length ? sports : (['football'] as CAL.Sport[]);
  return (
    <span
      className="league-sports"
      aria-label={'Sports: ' + list.map((x) => CAL.SPORT_LABEL[x]).join(', ')}
    >
      {list.map((x) => (
        <SportTag key={x} sport={x} />
      ))}
    </span>
  );
}

const footballFieldLabel: Record<Net.FootballField, string> = {
  fbs: 'FBS only',
  fcs: 'FCS only',
  mixed: 'FBS and FCS',
};

export function PublicLeagueDirectory({
  signedIn,
  onView,
}: {
  signedIn: boolean;
  onView: (league: LeaguePreview) => void;
}) {
  const [sports, setSports] = useState<Net.LeagueDirectoryFilters['sports']>(''),
    [universe, setUniverse] = useState<Net.LeagueDirectoryFilters['universe']>('');
  return (
    <div id="public-leagues">
      <Section title="Public Leagues" className="league-public">
        <div className="field-row league-directory-filters">
          <Field label="Sports">
            <Select
              aria-label="Sports"
              value={sports}
              onChange={(e) => setSports(e.target.value as typeof sports)}
            >
              <option value="">All Options</option>
              <option value="both">Football + Basketball</option>
              <option value="fbs-fcs">Football (FBS + FCS)</option>
              <option value="fbs-only">FBS Football</option>
              <option value="basketball">Basketball</option>
            </Select>
          </Field>
          <Field label="Universe type">
            <Select
              aria-label="Universe type"
              value={universe}
              onChange={(e) => setUniverse(e.target.value as typeof universe)}
            >
              <option value="">All Universes</option>
              <option value="standard">Standard</option>
              <option value="custom">Custom</option>
            </Select>
          </Field>
        </div>
        <PublicLeagueResults
          key={[sports, universe, signedIn].join('/')}
          sports={sports}
          universe={universe}
          onView={onView}
        />
      </Section>
    </div>
  );
}

function PublicLeagueResults({
  sports,
  universe,
  onView,
}: Net.LeagueDirectoryFilters & { onView: (league: LeaguePreview) => void }) {
  const [results, setResults] = useState<Net.LeagueListing[]>([]),
    [next, setNext] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [problem, setProblem] = useState(''),
    controller = useRef<AbortController>(null);
  const load = useCallback(
    (after: string | null, signal: AbortSignal) =>
      Net.browseLeagues({ sports, universe }, after, signal)
        .then((page) => {
          if (signal.aborted) return;
          setResults((previous) => {
            if (!after) return page.public;
            const seen = new Set(previous.map((l) => l.id));
            return [...previous, ...page.public.filter((l) => !seen.has(l.id))];
          });
          setNext(page.next);
        })
        .catch((err: Error) => {
          if (!signal.aborted) setProblem(err.message);
        })
        .finally(() => {
          if (!signal.aborted) setLoading(false);
        }),
    [sports, universe],
  );
  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    void load(null, request.signal);
    return () => request.abort();
  }, [load]);
  function more() {
    if (loading || !controller.current) return;
    setLoading(true);
    setProblem('');
    void load(next, controller.current.signal);
  }
  return (
    <>
      <div className="league-cards" aria-busy={loading}>
        {results.map((l) => (
          <article className="league-tile" key={l.id}>
            <a className="league-card" href={'/league/' + l.id}>
              <div>
                <b>{l.name}</b>
                <span className="league-list-meta">
                  <span className="league-stage-tag">
                    {l.status === 'open' ? 'Open lobby' : 'In season'}
                  </span>
                  <SportTags sports={l.sports} />
                  {l.sports.includes('football') && l.footballField && (
                    <span className="league-stage-tag">{footballFieldLabel[l.footballField]}</span>
                  )}
                </span>
                <Facts
                  items={[
                    { label: 'Seats filled', value: l.members + ' / ' + l.maxPlayers },
                    l.status === 'open' && { label: 'Minimum to start', value: l.minPlayers },
                    l.status === 'open' &&
                      !!l.startAt && { label: 'Scheduled start', value: when(l.startAt) },
                    l.status === 'active' &&
                      !!l.stepLabel && { label: 'Current turn', value: l.stepLabel },
                    { label: 'Pace', value: paceLabel(l.timers) },
                  ]}
                />
              </div>
              <ArrowRight size={17} aria-hidden="true" />
            </a>
            <LeagueTileUniverse universe={l.universe} onView={() => onView(l)} />
          </article>
        ))}
      </div>
      {problem && (
        <div role="status">
          <StatusFlag tone="negative">{problem}</StatusFlag>
        </div>
      )}
      {!results.length && !problem && (
        <p className="empty-state" role="status">
          {loading
            ? 'Loading public leagues…'
            : sports === 'fbs-only'
              ? 'No matching FBS leagues.'
              : sports || universe
                ? 'No matching leagues.'
                : 'No public leagues.'}
        </p>
      )}
      {(next || problem) && (
        <div className="league-directory-more">
          <button type="button" onClick={more} disabled={loading}>
            {loading ? 'Loading…' : problem ? 'Try Again' : 'Load More Leagues'}
          </button>
        </div>
      )}
    </>
  );
}

export function LeagueTileUniverse({
  universe,
  onView,
}: {
  universe: Net.LeagueListing['universe'];
  onView: () => void;
}) {
  return (
    <div className="league-tile-universe">
      <Orbit size={16} aria-hidden="true" />
      <span>
        <b>{universeName(universe)}</b>
        {universe && <small>Custom universe</small>}
      </span>
      <button type="button" className="small" onClick={onView}>
        <Eye size={15} /> View Universe
      </button>
    </div>
  );
}
