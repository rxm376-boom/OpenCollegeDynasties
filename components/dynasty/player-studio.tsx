'use client';
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Check, Undo2, X } from 'lucide-react';
import {
  appearanceWithoutPortrait,
  basketballTones,
  requiresCustomPortrait,
  withSkinTone,
  resolveAppearance,
  sameAppearance,
  type PlayerAppearance,
} from '../../lib/dynasty/player-appearance';
import { facialHairStyles } from '../../lib/dynasty/facial-hair.mjs';
import { FACE_FEATURES } from '../../lib/dynasty/face-features.mjs';
import { hairstyles, hairColors, eyeColors } from '../../lib/dynasty/hair-appearance.mjs';
import { schoolColors } from '../../lib/dynasty/school-colors';
import type { BasketballStylePreview } from '../../lib/dynasty/hoops/player-styles';
import { Field, Select, Stepper } from './ui';
import { SchoolLogo } from './school-logo';
import { SportName } from './sport-icon';
import { Tabs } from './tabs';
import { Notice } from './overlay';
import './styles/player-studio.css';

const PlayerPreview = lazy(() => import('./player-preview'));

type Sport = 'football' | 'basketball';
type Tab = 'bio' | 'ratings' | 'appearance' | 'styles' | 'contract';

/** Rating arrays can return to their original values through individual attribute edits. */
export function changedFields<D extends object>(draft: D, original: D): Partial<D> {
  const patch: Partial<D> = {};
  for (const key of Object.keys(draft) as (keyof D)[]) {
    const value = draft[key];
    const old = original[key];
    if (value === old) continue;
    if (
      Array.isArray(value) &&
      Array.isArray(old) &&
      value.length === old.length &&
      value.every((item, index) => item === old[index])
    )
      continue;
    patch[key] = value;
  }
  return patch;
}

export function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (n: number) => void;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
    </Field>
  );
}

export function TextField({
  label,
  value,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  disabled?: boolean;
  onChange: (text: string) => void;
}) {
  return (
    <Field label={label}>
      <input
        value={value}
        maxLength={max}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

export function OptionField({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <Field label={label}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </Select>
    </Field>
  );
}

export function StudioSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="studio-section">
      <legend>{title}</legend>
      <div className="studio-rows">{children}</div>
    </fieldset>
  );
}

const featureGroups = [
  ...new Set(FACE_FEATURES.map((feature) => feature.group)),
  'Hair',
  'Complexion',
];

function ColorField({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { label: string; swatch: string }[];
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field
      label={
        <span className="studio-color-label">
          {label}
          {value !== 0 && (
            <i aria-hidden="true" style={{ backgroundColor: options[value].swatch }} />
          )}
        </span>
      }
    >
      <Select value={value} onChange={(e) => onChange(Number(e.currentTarget.value))}>
        {options.map((option, i) => (
          <option key={option.label} value={i}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function AppearanceControls({
  sport,
  value,
  onChange,
}: {
  sport: Sport;
  value: PlayerAppearance;
  onChange: (appearance: PlayerAppearance) => void;
}) {
  const [group, setGroup] = useState(featureGroups[0]);
  const cuts = hairstyles(sport);
  function setFeature(key: string, n: number) {
    const features = { ...value.features };
    if (n === 0) delete features[key];
    else features[key] = n;
    const next: PlayerAppearance = { ...value, features };
    if (!Object.keys(features).length) delete next.features;
    onChange(next);
  }
  return (
    <div className="studio-appearance">
      <Field label="Feature group">
        <Select value={group} onChange={(e) => setGroup(e.currentTarget.value)}>
          {featureGroups.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <fieldset className="studio-section">
        <legend className="sr-only">{group}</legend>
        <div className="studio-rows">
          {group === 'Complexion' && (
            <Field label="Skin tone" group>
              <Stepper
                label="Skin tone"
                min={0}
                max={basketballTones.length - 1}
                value={value.tone}
                text={value.tone + 1}
                onChange={(tone) => onChange(withSkinTone(sport, value, tone))}
              />
            </Field>
          )}
          {group === 'Hair' && (
            <>
              <OptionField
                label="Hairstyle"
                value={value.hair}
                onChange={(hair) => onChange({ ...value, hair: Number(hair) })}
              >
                {cuts.map((style, i) => (
                  <option key={i} value={i}>
                    {style.label}
                  </option>
                ))}
              </OptionField>
              {cuts[value.hair].model !== 0 && (
                <ColorField
                  label="Hair color"
                  options={hairColors}
                  value={value.hairColor ?? 0}
                  onChange={(hairColor) => onChange({ ...value, hairColor })}
                />
              )}
              <OptionField
                label="Facial hair"
                value={value.facialHair ?? 0}
                onChange={(style) => {
                  const next = { ...value, facialHair: Number(style) };
                  if (next.facialHair === 0) delete next.facialHairColor;
                  onChange(next);
                }}
              >
                {facialHairStyles.map((style, i) => (
                  <option key={style.label} value={i}>
                    {style.label}
                  </option>
                ))}
              </OptionField>
              {(value.facialHair ?? 0) > 0 && (
                <ColorField
                  label="Beard color"
                  options={hairColors}
                  value={value.facialHairColor ?? 0}
                  onChange={(facialHairColor) => onChange({ ...value, facialHairColor })}
                />
              )}
            </>
          )}
          {group === 'Eyes' && (
            <ColorField
              label="Eye color"
              options={eyeColors}
              value={value.eyeColor ?? 0}
              onChange={(eyeColor) => onChange({ ...value, eyeColor })}
            />
          )}
          {FACE_FEATURES.filter((feature) => feature.group === group).map(({ key, label }) => (
            <Field key={key} group label={label}>
              <Stepper
                label={label}
                min={-100}
                max={100}
                step={5}
                editableInteger
                value={value.features?.[key] ?? 0}
                onChange={(n) => setFeature(key, n)}
              />
            </Field>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <span className="studio-preview-message" role="status">
        Player preview unavailable
      </span>
    ) : (
      this.props.children
    );
  }
}

/** One editor across sports and modes. Sport adapters supply their validated field patches. */
export function PlayerStudio({
  sport,
  id,
  name,
  school,
  position,
  number,
  height,
  weight,
  ability,
  initialAppearance,
  bio,
  ratings,
  styles,
  stylePreview,
  contract,
  problem,
  changed,
  onReset,
  onCancel,
  onSave,
  prospect = false,
}: {
  sport: Sport;
  id: string;
  name: string;
  school?: string | null;
  position: string;
  number?: number;
  height?: number;
  weight?: number;
  ability: string;
  initialAppearance?: PlayerAppearance;
  bio: ReactNode;
  ratings?: ReactNode;
  styles?: ReactNode;
  stylePreview?: BasketballStylePreview;
  contract?: ReactNode;
  problem: string;
  changed: boolean;
  prospect?: boolean;
  onReset: () => void;
  onCancel: () => void;
  onSave: (appearance?: PlayerAppearance) => Promise<void> | void;
}) {
  const initial = resolveAppearance(sport, id, initialAppearance);
  const [appearance, setAppearance] = useState(initial);
  const [tab, setTab] = useState<Tab>('bio');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [canCapture, setCanCapture] = useState(false);
  const capture = useRef<(() => string) | null>(null);
  const fieldsRef = useRef<HTMLDivElement>(null);
  const onCapture = useCallback((fn: (() => string) | null) => {
    capture.current = fn;
    setCanCapture(!!fn);
  }, []);
  const lookChanged = !sameAppearance(initial, appearance);
  const dirty = changed || lookChanged;
  const needsCapture = lookChanged && requiresCustomPortrait(sport, appearance);
  const items: [Tab, string][] = [
    ['bio', 'Player bio'],
    ['appearance', 'Appearance'],
  ];
  if (ratings) items.push(['ratings', 'Ratings']);
  if (styles) items.push(['styles', 'Styles']);
  if (contract) items.push(['contract', 'Contract']);
  function chooseTab(next: Tab) {
    setTab(next);
    if (fieldsRef.current) fieldsRef.current.scrollTop = 0;
  }
  function changeAppearance(next: PlayerAppearance) {
    if (sameAppearance(appearance, next)) return;
    setAppearance(sameAppearance(initial, next) ? initial : appearanceWithoutPortrait(next));
    setSaveError('');
  }
  async function save() {
    if (saving || !dirty) return;
    if (problem) {
      setSaveError(problem);
      return;
    }
    setSaveError('');
    setSaving(true);
    try {
      let look: PlayerAppearance | undefined;
      if (lookChanged) {
        look = appearanceWithoutPortrait(appearance);
        if (needsCapture) {
          const portrait = capture.current?.();
          if (!portrait) throw Error('Wait for the appearance preview to load.');
          look.portrait = portrait;
        }
      }
      await onSave(look);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save this player.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <article
      data-theme="dark"
      className="player-studio"
      style={
        {
          '--school-primary': school ? schoolColors(school).primary : 'var(--brand-ink)',
        } as CSSProperties
      }
    >
      <header className="studio-header">
        <div className="studio-player-name">
          <div className="studio-breadcrumb">
            <SportName sport={sport === 'football' ? 'football' : 'mbb'} />
            <span aria-hidden="true">/</span>
            {prospect ? 'Edit recruit' : 'Edit player'}
          </div>
          <h2>{name || (prospect ? 'Recruit' : 'Player')}</h2>
        </div>
        <div className="studio-identity">
          {school && <SchoolLogo name={school} size={44} />}
          <div>
            {school && <b>{school}</b>}
            <span>
              {position}
              {number !== undefined && Number.isFinite(number) ? ' · #' + number : ''}
            </span>
            <span className="studio-compact-ability">{'Ability ' + ability}</span>
          </div>
        </div>
        <div className="studio-ability">
          <small>Ability</small>
          <b>{ability}</b>
        </div>
      </header>
      <Tabs label="Edit player" items={items} value={tab} onChange={chooseTab} />
      <div className="studio-main">
        <div
          className="studio-fields"
          ref={fieldsRef}
          role="region"
          aria-label={items.find(([key]) => key === tab)?.[1]}
        >
          {tab === 'bio' ? (
            bio
          ) : tab === 'ratings' ? (
            ratings
          ) : tab === 'styles' ? (
            styles
          ) : tab === 'contract' ? (
            contract
          ) : (
            <AppearanceControls sport={sport} value={appearance} onChange={changeAppearance} />
          )}
        </div>
        <div className="player-studio-stage">
          <PreviewBoundary>
            <Suspense
              fallback={
                <span className="studio-preview-message" role="status">
                  Loading player…
                </span>
              }
            >
              <PlayerPreview
                sport={sport}
                id={id}
                school={school}
                name={name}
                number={Number.isFinite(number) ? number : undefined}
                height={Number.isFinite(height) ? height : undefined}
                weight={Number.isFinite(weight) ? weight : undefined}
                appearance={appearance}
                closeup={tab === 'appearance'}
                stylePreview={tab === 'styles' ? stylePreview : undefined}
                onCapture={onCapture}
              />
            </Suspense>
          </PreviewBoundary>
        </div>
      </div>
      <footer className="studio-footer">
        <button type="button" onClick={onCancel} disabled={saving}>
          <X size={18} />
          Cancel
        </button>
        <button
          type="button"
          aria-label="Undo changes"
          disabled={!dirty || saving}
          onClick={() => {
            onReset();
            changeAppearance(initial);
            setSaveError('');
          }}
        >
          <Undo2 size={18} />
          <span>
            Undo<span className="studio-action-suffix"> changes</span>
          </span>
        </button>
        <button
          type="button"
          aria-label={saving ? 'Saving…' : 'Save changes'}
          className="studio-save"
          disabled={!dirty || saving || (needsCapture && !canCapture)}
          onClick={save}
        >
          <Check size={18} />
          {saving ? (
            'Saving…'
          ) : (
            <span>
              Save<span className="studio-action-suffix"> changes</span>
            </span>
          )}
        </button>
      </footer>
      {saveError && (
        <Notice title="Couldn’t Save Player" message={saveError} close={() => setSaveError('')} />
      )}
    </article>
  );
}
