'use client';
import { Notice } from './overlay';
import { SchoolName } from './school-logo';
import { useState } from 'react';
import AlignmentBoard from './alignment-board';
import { Field, Section, Toggle, Select } from './ui';
import { Tabs } from './tabs';
import * as E from '../../lib/dynasty/engine';
import * as CAL from '../../lib/dynasty/calendar';
import { Rules as PayoutRules } from './media';
import { RulesBoard, type RuleDraft } from './league-rules';
import type { PayoutWeights } from '../../lib/dynasty/media';
/** Setup's and the rules page's choices: league rules past the league's, and staff help. */
export type LeagueDraft = { delegate: boolean; rules: RuleDraft };
export const defaultLeague: LeagueDraft = { delegate: false, rules: {} };
export type Policy = {
  weights: PayoutWeights;
  expansion: 'fixed' | 'value';
  expansionFactor: number;
};
export const defaultPolicy: Policy = {
  weights: { equal: 100, audience: 0, performance: 0 },
  expansion: 'value',
  expansionFactor: 1,
};
/** Staff help at signing deadlines. */
export function HelpFields({
  value: v,
  onChange,
}: {
  value: LeagueDraft;
  onChange: (v: LeagueDraft) => void;
}) {
  return (
    <>
      <Toggle
        label="Staff signing-day offers"
        help="Your staff prepares offers you can afford before each signing deadline."
        checked={v.delegate}
        onChange={(on) => onChange({ ...v, delegate: on })}
      />
    </>
  );
}
export function PolicyFields({
  value: v,
  onChange,
}: {
  value: Policy;
  onChange: (v: Policy) => void;
}) {
  const sum = v.weights.equal + v.weights.audience + v.weights.performance;
  return (
    <>
      <div className="field-row">
        <label className="field">
          Payout model
          <Select
            aria-label="Starting payout model"
            value="custom"
            onChange={(e) => {
              const w: Record<string, PayoutWeights> = {
                equal: { equal: 100, audience: 0, performance: 0 },
                performance: { equal: 70, audience: 0, performance: 30 },
                blended: { equal: 60, audience: 25, performance: 15 },
              };
              if (w[e.target.value]) onChange({ ...v, weights: w[e.target.value] });
            }}
          >
            <option value="custom">Custom shares below</option>
            <option value="equal">Equal</option>
            <option value="performance">70% equal / 30% performance</option>
            <option value="blended">60% equal / 25% audience / 15% performance</option>
          </Select>
        </label>
        <label className="field">
          Membership clause
          <Select
            aria-label="Starting membership clause"
            value={v.expansion}
            onChange={(e) => onChange({ ...v, expansion: e.target.value as Policy['expansion'] })}
          >
            <option value="fixed">Fixed TV pool</option>
            <option value="value">Adjust for membership value</option>
          </Select>
        </label>
        {v.expansion === 'value' && (
          <label className="field">
            Changed value recognized (%)
            <input
              type="number"
              min={0}
              max={100}
              value={v.expansionFactor * 100}
              onChange={(e) => onChange({ ...v, expansionFactor: Number(e.target.value) / 100 })}
            />
          </label>
        )}
      </div>
      <div className="field-row">
        {(['equal', 'audience', 'performance'] as const).map((k) => (
          <Field key={k} label={k[0].toUpperCase() + k.slice(1) + ' (%)'}>
            <input
              aria-label={'Starting ' + k + ' payout percent'}
              type="number"
              min={0}
              max={100}
              value={v.weights[k]}
              onChange={(e) =>
                onChange({ ...v, weights: { ...v.weights, [k]: Number(e.target.value) } })
              }
            />
          </Field>
        ))}
      </div>
      <p className={Math.abs(sum - 100) > 0.00001 ? 'loss' : 'fine-print'}>
        {`${sum}% allocated · must total 100%`}
      </p>
    </>
  );
}
export function ConferenceFields({
  conference: c,
  onChange,
}: {
  conference: E.Conference;
  onChange: (c: E.Conference) => void;
}) {
  function toggle(on: boolean) {
    onChange({
      ...c,
      groups: on
        ? [
            { id: 'g0', name: 'East', teams: c.teams.filter((_, i) => i % 2 === 0) },
            { id: 'g1', name: 'West', teams: c.teams.filter((_, i) => i % 2 === 1) },
          ]
        : [],
    });
  }
  return (
    <>
      <div className="field-row">
        <Field label="Conference name">
          <input
            aria-label="Conference name"
            value={c.name}
            maxLength={60}
            required
            onChange={(e) => onChange({ ...c, name: e.target.value })}
          />
        </Field>
        <Field label="Classification">
          <Select
            aria-label="Conference classification"
            value={c.tier}
            onChange={(e) => onChange({ ...c, tier: e.target.value })}
          >
            <option value="power">Power</option>
            <option value="non-power">Non-power</option>
          </Select>
        </Field>
      </div>
      <Toggle
        label="Divisions or pods"
        help="Split the conference into groups for standings and scheduling."
        checked={!!c.groups?.length}
        disabled={c.teams.length < 2}
        onChange={toggle}
      />
      {!!c.groups?.length && (
        <>
          <label>
            Number of divisions / pods
            <Select
              aria-label="Division count"
              value={c.groups.length}
              onChange={(e) => {
                const count = Number(e.target.value);
                onChange({
                  ...c,
                  groups: Array.from({ length: count }, (_, i) => ({
                    id: 'g' + i,
                    name: c.groups?.[i]?.name || 'Group ' + (i + 1),
                    teams: c.teams.filter((_, j) => j % count === i),
                  })),
                });
              }}
            >
              {[2, 3, 4, 5, 6, 7, 8]
                .filter((n) => n <= c.teams.length)
                .map((n) => (
                  <option key={n}>{n}</option>
                ))}
            </Select>
          </label>
          <div className="field-row">
            {c.groups.map((g, i) => (
              <Field key={g.id} label={<>{`Division ${i + 1}`}</>}>
                <input
                  value={g.name}
                  maxLength={60}
                  required
                  onChange={(e) =>
                    onChange({
                      ...c,
                      groups: c.groups!.map((x) =>
                        x.id === g.id ? { ...x, name: e.target.value } : x,
                      ),
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <h3>Members by division</h3>
          <div className="division-editor">
            {c.teams.map((n) => (
              <label key={n}>
                <SchoolName name={n} />
                <Select
                  aria-label={'Division for ' + n}
                  value={c.groups!.find((g) => g.teams.includes(n))?.id || ''}
                  onChange={(e) =>
                    onChange({
                      ...c,
                      groups: c.groups!.map((g) => ({
                        ...g,
                        teams:
                          g.id === e.target.value
                            ? [...g.teams.filter((t) => t !== n), n]
                            : g.teams.filter((t) => t !== n),
                      })),
                    })
                  }
                >
                  {c.groups!.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
          </div>
        </>
      )}
    </>
  );
}
export function AlignmentFields(props: Parameters<typeof AlignmentBoard>[0]) {
  return <AlignmentBoard {...props} />;
}
export function WorldSettings({
  world: w,
  run,
  readOnly = false,
  busy = false,
}: {
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  readOnly?: boolean;
  busy?: boolean;
}) {
  const [section, setSection] = useState<'league' | 'conferences' | 'financial'>('league'),
    [league, setLeague] = useState<LeagueDraft>({ delegate: !!w.settings?.delegate, rules: {} }),
    [confs, setConfs] = useState(() => structuredClone(w.conferences)),
    [selected, setSelected] = useState(
      w.commissioner?.conference || E.conferenceOf(w, w.user)?.id || w.conferences[0].id,
    ),
    [error, setError] = useState('');
  const c = w.conferences.find((c) => c.id === selected) || w.conferences[0],
    // an online league's rules are shared; a conference's TV split changes by its own vote
    shared = !!w.league;
  return (
    <div className="world-settings">
      <h2>World settings</h2>
      <Tabs
        label="Settings section"
        value={section}
        onChange={(v) => {
          setSection(v);
          setError('');
        }}
        items={[
          ['league', 'Rules'],
          ['conferences', 'Conferences'],
          ['financial', 'TV payouts'],
        ]}
      />
      <fieldset className="settings-fieldset" disabled={shared}>
        {section === 'league' ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run({ type: 'settings', ...league.rules, delegate: league.delegate });
                setLeague({ ...league, rules: {} });
              }}
            >
              <Section
                title="League Rules"
                actions={
                  <button className="primary" disabled={readOnly || busy}>
                    Save Rules
                  </button>
                }
              >
                <RulesBoard
                  settings={w.settings}
                  draft={league.rules}
                  sports={CAL.sportsOf(w)}
                  onChange={(key, value) =>
                    setLeague({ ...league, rules: { ...league.rules, [key]: value } })
                  }
                />
              </Section>
              <Section title="Staff">
                <HelpFields value={league} onChange={setLeague} />
              </Section>
            </form>
          </>
        ) : section === 'conferences' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              try {
                E.validateAlignment(
                  confs,
                  w.schools.map((s) => s.name),
                );
                run({ type: 'alignment', conferences: confs });
                setError('');
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <Section
              title="Conferences"
              actions={
                <button className="primary" disabled={readOnly || busy}>
                  Save Conference Settings
                </button>
              }
            >
              <AlignmentFields conferences={confs} onChange={setConfs} />
            </Section>
          </form>
        ) : (
          <Section title="TV payouts">
            <div className="field-row">
              <Field label="Conference">
                <Select
                  aria-label="Financial conference"
                  value={c.id}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  {w.conferences.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <PayoutRules
              key={c.id + JSON.stringify(c.tv?.weights)}
              world={w}
              conference={c}
              disabled={readOnly || busy || shared}
              save={(weights, expansion, factor) =>
                run({ type: 'mediaRules', conference: c.id, weights, expansion, factor })
              }
            />
          </Section>
        )}
      </fieldset>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
    </div>
  );
}
