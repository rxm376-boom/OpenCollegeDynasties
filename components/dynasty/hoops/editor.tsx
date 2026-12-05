'use client';
import { useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { rimFinishes } from '../../../lib/dynasty/live/basketball-rim-finishes.mjs';
import {
  basketballStyleOptions,
  basketballStyles,
  resolveBasketballStyles,
  type BasketballStyle,
  type BasketballStylePreview,
  type BasketballStyles,
} from '../../../lib/dynasty/hoops/player-styles';
import { Field, Select } from '../ui';
import type { HPlayer, HRecruit, Pos } from '../../../lib/dynasty/hoops/types';
import * as T from '../../../lib/dynasty/hoops/types';
import { DEV_LABELS } from '../../../lib/dynasty/program';
import { applyHoopsPatch, type HoopsPatch } from '../../../lib/dynasty/hoops/editor';
import { heightLabel, keyRatings } from '../../../lib/dynasty/hoops/players';
import { abilityGrade, hoopsNumbers } from '../../../lib/dynasty/hoops/view';
import {
  changedFields,
  NumberField,
  OptionField,
  PlayerStudio,
  StudioSection,
  TextField,
} from '../player-studio';

type Draft = {
  name: string;
  pos: Pos;
  ht: number;
  wt: number;
  state: string;
  intl: string;
  r: number[];
  pot: number;
  styles: BasketballStyles;
  dev: T.DevTrait;
  year?: number;
  number?: number;
  stars?: number;
  rating?: number;
};
const HEIGHTS = Array.from({ length: 33 }, (_, i) => 60 + i);
const CLASSES = ['Freshman', 'Sophomore', 'Junior', 'Senior', 'Fifth year'];
const styleGroups: [string, BasketballStyle[]][] = [
  ['Ball handling', ['stationary', 'moving', 'crossover', 'betweenLegs', 'bouncePass']],
  ['Shooting', ['jumper', 'freeThrow']],
  ['Rim finishing', ['dunk', 'layup']],
  ['Defense and rebounding', ['defense', 'contest', 'rebound']],
  ['Stances and reactions', ['idle', 'lane', 'dejected']],
];

type FinishChoice = (typeof rimFinishes)[number];
function finishGroup(finish: FinishChoice) {
  switch (finish.move) {
    case 'dunk-alley-oop':
      return 'Alley-oop';
    case 'putback':
      return 'Putback';
    case 'tip-in':
      return 'Tip-in';
    case 'finger-roll':
      return 'Finger roll';
    case 'reverse-layup':
      return 'Reverse layup';
    case 'dunk-one-hand':
      return finish.approach === 'standing' ? 'Standing · One hand' : 'Driving · One hand';
    case 'dunk-two-hand':
      return finish.approach === 'standing' ? 'Standing · Two hands' : 'Driving · Two hands';
    default:
      return 'Standard layup';
  }
}

function finishOptions(style: 'dunk' | 'layup') {
  const groups = new Map<string, FinishChoice[]>();
  for (const finish of rimFinishes) {
    if (finish.style !== style) continue;
    const group = finishGroup(finish);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(finish);
  }
  return groups;
}
const finishGroups = { dunk: finishOptions('dunk'), layup: finishOptions('layup') };

type Props = {
  subject: HPlayer | HRecruit;
  roster?: HPlayer[];
  number?: number;
  onSave: (patch: HoopsPatch) => void | Promise<void>;
  onCancel: () => void;
};
export function HoopsEditor(props: Props) {
  return <BasketballEditor key={props.subject.id} {...props} />;
}
function BasketballEditor({ subject: p, roster, number, onSave, onCancel }: Props) {
  const before = useMemo<Draft>(
    () => ({
      name: p.name,
      pos: p.pos,
      ht: p.ht,
      wt: p.wt,
      state: p.state,
      intl: p.intl || '',
      r: [...p.r],
      pot: p.pot,
      styles: resolveBasketballStyles(p.id, p.styles, p.r),
      dev: p.dev,
      ...('school' in p
        ? { year: p.year, number: p.number ?? number ?? hoopsNumbers(roster ?? [p]).get(p.id) }
        : { stars: p.stars, rating: p.rating }),
    }),
    [p, roster, number],
  );
  const [d, setD] = useState(before);
  const [stylePreview, setStylePreview] = useState<BasketballStylePreview>();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setD((prev) => ({ ...prev, [key]: value }));
  const patch: HoopsPatch = changedFields(d, before);
  if (basketballStyles.every((style) => d.styles[style] === before.styles[style]))
    delete patch.styles;
  if ('intl' in patch && !d.intl) patch.state = d.state;
  let problem = '',
    preview = p;
  try {
    preview = applyHoopsPatch(p, patch, roster);
  } catch (e) {
    problem = (e as Error).message;
  }
  const bio = (
    <>
      <StudioSection title="Identity">
        <TextField label="Name" value={d.name} max={60} onChange={(v) => set('name', v)} />
        <OptionField label="Position" value={d.pos} onChange={(v) => set('pos', v as Pos)}>
          {T.POSITIONS.map((pos) => (
            <option key={pos}>{pos}</option>
          ))}
        </OptionField>
        {d.number !== undefined && (
          <NumberField
            label="Jersey number"
            value={d.number}
            min={0}
            max={99}
            onChange={(v) => set('number', v)}
          />
        )}
        {d.year !== undefined && (
          <OptionField label="Class" value={d.year} onChange={(v) => set('year', Number(v))}>
            {CLASSES.map((label, i) => (
              <option key={label} value={i}>
                {label}
              </option>
            ))}
          </OptionField>
        )}
        <TextField
          label="Home state"
          max={2}
          value={d.state}
          disabled={!!d.intl}
          onChange={(v) => set('state', v.toUpperCase())}
        />
        <TextField
          label="Country (international)"
          max={40}
          value={d.intl}
          onChange={(v) => set('intl', v)}
        />
      </StudioSection>
      <StudioSection title="Physical">
        <OptionField label="Height" value={d.ht} onChange={(v) => set('ht', Number(v))}>
          {HEIGHTS.map((h) => (
            <option key={h} value={h}>
              {heightLabel(h)}
            </option>
          ))}
        </OptionField>
        <NumberField
          label="Weight (lb)"
          value={d.wt}
          min={150}
          max={360}
          onChange={(v) => set('wt', v)}
        />
      </StudioSection>
      {d.stars !== undefined && (
        <StudioSection title="Recruiting">
          <OptionField label="Stars" value={d.stars} onChange={(v) => set('stars', Number(v))}>
            {[5, 4, 3, 2].map((v) => (
              <option key={v} value={v}>
                {'★'.repeat(v)}
              </option>
            ))}
          </OptionField>
          <NumberField
            label="Composite rating"
            min={0.7}
            max={1}
            step={0.0001}
            value={d.rating!}
            onChange={(v) => set('rating', v)}
          />
        </StudioSection>
      )}
    </>
  );
  const ratings = (
    <StudioSection title="Attributes">
      {keyRatings(d.pos).map((i) => (
        <NumberField
          key={i}
          label={T.RATING_LABELS[i]}
          min={1}
          max={99}
          value={d.r[i]}
          onChange={(v) =>
            set(
              'r',
              d.r.map((x, j) => (i === j ? v : x)),
            )
          }
        />
      ))}
      <NumberField
        label="Potential"
        min={1}
        max={99}
        value={d.pot}
        onChange={(v) => set('pot', v)}
      />
      <OptionField label="Development" value={d.dev} onChange={(v) => set('dev', v as T.DevTrait)}>
        {Object.entries(DEV_LABELS).map(([k, l]) => (
          <option value={k} key={k}>
            {l}
          </option>
        ))}
      </OptionField>
    </StudioSection>
  );
  const styles = styleGroups.map(([group, keys]) => (
    <StudioSection key={group} title={group}>
      {keys.map((style) => {
        const { label, options } = basketballStyleOptions[style];
        const id = `style-${style}-label`;
        return (
          <Field key={style} group label={<span id={id}>{label}</span>}>
            <div className="studio-style-control">
              <Select
                aria-labelledby={id}
                value={d.styles[style]}
                onChange={(e) => {
                  const choice = e.currentTarget.value;
                  set('styles', { ...d.styles, [style]: choice });
                  if (stylePreview) setStylePreview({ style, choice });
                }}
              >
                {style === 'dunk' || style === 'layup'
                  ? Array.from(finishGroups[style], ([group, finishes]) => (
                      <optgroup key={group} label={group}>
                        {finishes.map(({ id, label }) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </optgroup>
                    ))
                  : options.map(([value, name]) => (
                      <option key={value} value={value}>
                        {name}
                      </option>
                    ))}
              </Select>
              <button
                type="button"
                className="icon-btn"
                aria-label={'Preview ' + label.toLowerCase()}
                onClick={() => setStylePreview({ style, choice: d.styles[style] })}
              >
                <Play size={16} aria-hidden="true" />
              </button>
            </div>
          </Field>
        );
      })}
    </StudioSection>
  ));
  return (
    <PlayerStudio
      sport="basketball"
      id={p.id}
      name={d.name}
      position={d.pos}
      school={'school' in p ? p.school : p.commit || p.from}
      number={d.number}
      height={d.ht}
      weight={d.wt}
      ability={abilityGrade(preview.ovr)}
      initialAppearance={p.appearance}
      bio={bio}
      ratings={ratings}
      styles={styles}
      stylePreview={stylePreview}
      prospect={!('school' in p)}
      problem={problem}
      changed={!!Object.keys(patch).length}
      onReset={() => {
        setD(before);
        setStylePreview(undefined);
      }}
      onCancel={onCancel}
      onSave={(appearance) => onSave(appearance ? { ...patch, appearance } : patch)}
    />
  );
}
