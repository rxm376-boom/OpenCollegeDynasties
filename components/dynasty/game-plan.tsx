'use client';
import { Readout, ReadoutRow, Select, Stepper, Section } from './ui';
import { Grade } from './app-parts';
import { useSort } from './dense-table';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import {
  OFFENSE_SYSTEMS,
  DEFENSE_SYSTEMS,
  teamScheme,
  schemeFit,
  systemLabel,
  type TeamScheme,
} from '../../lib/dynasty/schemes';
const grade = (n: number) => E.grade(n);
export function PlayerSchemeFit({
  world: w,
  player,
  school = w.user,
  heading = true,
}: {
  world: E.World;
  player: E.Player | E.Recruit;
  school?: string;
  heading?: boolean;
}) {
  const fit = schemeFit(w, player, school);
  return (
    <section className="player-scheme-fit">
      {heading && <h3>{`Fit at ${school}`}</h3>}
      <Readout>
        <ReadoutRow label="Fits the Scheme" value={grade(fit.score)} />
        <ReadoutRow label="Knows the Playbook" value={Math.round(fit.familiarity) + '%'} />
        <ReadoutRow label="Fits the Coordinator" value={grade(fit.coachFit)} />
      </Readout>
    </section>
  );
}
export default function GamePlan({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: (a: E.Action) => Promise<void>;
  disabled: boolean;
}) {
  const plan = teamScheme(w),
    [draft, setDraft] = useState<TeamScheme>(plan),
    [position, setPosition] = useState('QB'),
    [saved, setSaved] = useState(false);
  // A new school or a saved plan resets the draft.
  const signature = w.user + JSON.stringify(plan),
    [shown, setShown] = useState(signature);
  if (shown !== signature) {
    setShown(signature);
    setDraft(plan);
  }
  const change = <K extends keyof TeamScheme>(key: K, value: TeamScheme[K]) => {
      setDraft((x) => ({ ...x, [key]: value }));
      setSaved(false);
    },
    offense = OFFENSE_SYSTEMS.find((x) => x.id === draft.offense)!,
    defense = DEFENSE_SYSTEMS.find((x) => x.id === draft.defense)!,
    fits = useSort(
      E.roster(w)
        .filter((p) => p.position === position)
        .sort((a, b) => b.ability - a.ability)
        .map((p) => ({ p, fit: schemeFit(w, p, w.user) })),
      {
        name: (r) => r.p.name,
        ability: (r) => r.p.ability,
        fit: (r) => r.fit.score,
        role: (r) => r.fit.role,
      },
    ),
    patch = {
      offense: draft.offense,
      defense: draft.defense,
      runRate: draft.runRate,
      tempo: draft.tempo,
      aggression: draft.aggression,
      pressure: draft.pressure,
      rotation: draft.rotation,
      practice: draft.practice,
      coverage: draft.coverage || 'mixed',
    },
    dirty =
      JSON.stringify(patch) !==
      JSON.stringify({
        offense: plan.offense,
        defense: plan.defense,
        runRate: plan.runRate,
        tempo: plan.tempo,
        aggression: plan.aggression,
        pressure: plan.pressure,
        rotation: plan.rotation,
        practice: plan.practice,
        coverage: plan.coverage || 'mixed',
      });
  return (
    <section className="game-plan">
      <Section title="Familiarity">
        <Readout>
          <ReadoutRow
            label="Offensive familiarity"
            value={Math.round(draft.familiarity[draft.offense] ?? 35) + '%'}
            note={systemLabel(draft.offense)}
          />
          <ReadoutRow
            label="Defensive familiarity"
            value={Math.round(draft.familiarity[draft.defense] ?? 35) + '%'}
            note={systemLabel(draft.defense)}
          />
        </Readout>
      </Section>
      <Section
        title="Game plan"
        actions={
          <>
            {saved && !dirty && <span role="status">Saved</span>}
            {dirty && <span className="fine-print">Unsaved changes</span>}
            <button
              className="primary"
              disabled={disabled || !dirty}
              type="submit"
              form="game-plan-form"
            >
              Save Game Plan
            </button>
          </>
        }
      >
        <form
          id="game-plan-form"
          onSubmit={async (e) => {
            e.preventDefault();
            await run({ type: 'scheme', patch });
            setSaved(true);
          }}
        >
          <h3>Systems</h3>
          <div className="field-row">
            <label className="field">
              Offensive system
              <Select
                aria-label="Offensive system"
                disabled={disabled}
                value={draft.offense}
                onChange={(e) => change('offense', e.target.value as TeamScheme['offense'])}
              >
                {OFFENSE_SYSTEMS.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </Select>
              <small className="fine-print">{offense.description}</small>
            </label>
            <label className="field">
              Defensive structure
              <Select
                aria-label="Defensive structure"
                disabled={disabled}
                value={draft.defense}
                onChange={(e) => change('defense', e.target.value as TeamScheme['defense'])}
              >
                {DEFENSE_SYSTEMS.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </Select>
              <small className="fine-print">{defense.description}</small>
            </label>
          </div>
          <h3>Game day and practice</h3>
          <div className="field-row">
            <label className="field">
              Tempo
              <Select
                aria-label="Game-plan tempo"
                disabled={disabled}
                value={draft.tempo}
                onChange={(e) => change('tempo', e.target.value as TeamScheme['tempo'])}
              >
                <option value="slow">Deliberate</option>
                <option value="normal">Normal</option>
                <option value="hurry">Up tempo</option>
              </Select>
            </label>
            <label className="field">
              Coverage preference
              <Select
                aria-label="Coverage preference"
                disabled={disabled}
                value={draft.coverage || 'mixed'}
                onChange={(e) => change('coverage', e.target.value as TeamScheme['coverage'])}
              >
                <option value="mixed">Mixed</option>
                <option value="man">Man</option>
                <option value="zone">Zone</option>
              </Select>
            </label>
            <label className="field">
              Weekly practice
              <Select
                aria-label="Weekly practice"
                disabled={disabled}
                value={draft.practice}
                onChange={(e) => change('practice', e.target.value as TeamScheme['practice'])}
              >
                <option value="balanced">Balanced</option>
                <option value="offense">Offensive emphasis</option>
                <option value="defense">Defensive emphasis</option>
              </Select>
            </label>
          </div>
          <h3>Tendencies</h3>
          <div className="physical-grid">
            {(
              [
                ['runRate', 'Base run tendency'],
                ['aggression', 'Fourth-down aggression'],
                ['pressure', 'Pressure tendency'],
                ['rotation', 'Depth rotation'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="stepper-row">
                <span>{label}</span>
                <Stepper
                  label={label}
                  value={draft[key]}
                  min={0}
                  max={100}
                  step={5}
                  text={draft[key] + '%'}
                  disabled={disabled}
                  onChange={(v) => change(key, v)}
                />
              </div>
            ))}
          </div>
        </form>
      </Section>
      <Section title="Coach alignment">
        <Readout>
          <ReadoutRow label="Head coach" value={E.schoolOf(w).coach.name} />
          <ReadoutRow label="Offensive background" value={systemLabel(plan.coachOffense)} />
          <ReadoutRow label="Defensive background" value={systemLabel(plan.coachDefense)} />
        </Readout>
      </Section>
      <Section
        title="Personnel & role fit"
        actions={
          <Select
            aria-label="Scheme fit position"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
          >
            {E.POSITIONS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </Select>
        }
      >
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {fits.head('Player', 'name')}
                {fits.head('Ability', 'ability', 'num')}
                {fits.head('Role fit', 'fit', 'num')}
                {fits.head('Projected role', 'role')}
              </tr>
            </thead>
            <tbody>
              {fits.rows.map(({ p, fit }) => (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    {p.redshirt && <small>Redshirt</small>}
                  </td>
                  <td className="num">
                    <Grade letter={grade(p.ability)} />
                  </td>
                  <td className="num">
                    <Grade letter={grade(fit.score)} />
                  </td>
                  <td>
                    {fit.role}
                    <small>{fit.reasons[0]}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </section>
  );
}
