'use client';
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Tabs } from './tabs';
import {
  ArrowRight,
  ChevronLeft,
  Flame,
  Lock,
  Minus,
  Plus,
  Snowflake,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react';

/**
 * The game's shared controls. Every screen builds from these so the same kind of control looks
 * the same everywhere; styles/controls.css holds their look and tests/design-components.test.cjs
 * keeps one-off checkboxes, file pickers and button sizes out of the screens.
 */

/**
 * The way back out of a main-menu screen (setup, My Universes, Leagues, a league lobby):
 * the screen's first row, one level up. Inside a dynasty or a running league there is none; the
 * left panel's Home is the way around there.
 */
export function BackButton({
  onClick,
  href,
  disabled,
}: {
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
}) {
  const body = (
    <>
      <ChevronLeft size={20} aria-hidden />
      Back
    </>
  );
  return href ? (
    <a className="screen-back" href={href} onClick={onClick}>
      {body}
    </a>
  ) : (
    <button type="button" className="screen-back" onClick={onClick} disabled={disabled}>
      {body}
    </button>
  );
}

/**
 * The game's one select: the device's own list (the phone's picker on a phone), drawn in the
 * system's look with its own chevron, so it never reads as a browser form.
 */
export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={'select' + (className ? ' ' + className : '')} />;
}

/** A file picker that looks exactly like a secondary button. */
export function FileButton({
  children,
  accept,
  disabled,
  small,
  onFile,
}: {
  children: ReactNode;
  accept?: string;
  disabled?: boolean;
  small?: boolean;
  onFile: (file: File) => void;
}) {
  return (
    <label className={'file-button' + (small ? ' small' : '')}>
      {children}
      <input
        type="file"
        accept={accept}
        hidden
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </label>
  );
}

/** An on/off setting: label and one line of help on the left, a switch on the right. */
export function Toggle({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: ReactNode;
  help?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="toggle">
      <span className="toggle-text">
        {label}
        {help && <small>{help}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="toggle-switch" aria-hidden="true" />
    </label>
  );
}

/** An on/off filter in a filter bar. */
export function Chip({
  children,
  checked,
  disabled,
  onChange,
}: {
  children: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="chip">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children}
    </label>
  );
}

/**
 * One pick in a grid of real things (a bowl, a tie-in, a network): a game piece, never a plain
 * button. Its mark leads, the name is set in the display face, its one key number sits big on
 * the right with a short label, and a locked pick says what it needs beside a lock. The picked
 * look (filled card, check) comes from controls.css like every other choice card.
 */
export function PickCard({
  mark,
  name,
  detail,
  value,
  label,
  picked,
  locked,
  disabled,
  onPick,
}: {
  mark: ReactNode;
  name: ReactNode;
  detail?: ReactNode;
  value: ReactNode;
  label: ReactNode;
  picked: boolean;
  /** What it takes to open a locked pick. */
  locked?: ReactNode;
  disabled?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className={'pick-card' + (locked ? ' is-locked' : '')}
      aria-pressed={picked}
      disabled={disabled || !!locked}
      onClick={onPick}
    >
      <span className="pick-card-mark" aria-hidden="true">
        {locked ? <Lock size={22} /> : mark}
      </span>
      <span className="pick-card-name">
        <b>{name}</b>
        {(locked || detail) && <small>{locked || detail}</small>}
      </span>
      <span className="pick-card-value">
        <b>{value}</b>
        <small>{label}</small>
      </span>
    </button>
  );
}

/** A labeled control with an optional hint under it. */
export function Field({
  label,
  hint,
  group,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  /** A control made of several buttons (a Stepper): a box, so its label text presses nothing. */
  group?: boolean;
  children: ReactNode;
}) {
  const body = (
    <>
      {group ? <span>{label}</span> : label}
      {children}
      {hint && <small className="field-hint">{hint}</small>}
    </>
  );
  return group ? <div className="field">{body}</div> : <label className="field">{body}</label>;
}

/**
 * One choice on a form (who can join, league type, sports): its own label over its option cards.
 * Separate choices never share a grid, so each reads as its own question.
 */
export function ChoiceGroup({
  label,
  className,
  children,
}: {
  label: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className={'choice-group' + (className ? ' ' + className : '')}>
      <legend>{label}</legend>
      {children}
    </fieldset>
  );
}

/** Where the buttons of the card, sheet or detail panel around some content go. */
const ActionSlot = createContext<HTMLElement | null>(null);
export const ActionSlotProvider = ActionSlot.Provider;

/**
 * The buttons of the card, sheet or detail panel this content shows in, written where the content
 * is (a form's submit button, with `form=` its id): they render in the Section's header, the
 * sheet's footer or the detail panel's heading row, never on a row alone.
 */
export function PanelActions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionSlot);
  // before the slot mounts (the first render), or outside any card, they stay with the content
  return slot ? createPortal(children, slot) : <div className="action-row">{children}</div>;
}

/** A section header: a title, an optional line of help and optional actions on the right. */
export function SectionHeading({
  title,
  help,
  actions,
  level = 2,
  slot,
}: {
  title: ReactNode;
  help?: ReactNode;
  actions?: ReactNode;
  level?: 2 | 3;
  /** Receives the actions box, where the content's `PanelActions` go. */
  slot?: (el: HTMLElement | null) => void;
}) {
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <div className="section-heading">
      <div className="section-heading-text">
        <H>{title}</H>
        {help && <p>{help}</p>}
      </div>
      {(actions || slot) && (
        <div ref={slot} className="section-heading-actions">
          {actions}
        </div>
      )}
    </div>
  );
}

/** A card with a section header. Every group of controls sits in one of these. */
export function Section({
  title,
  help,
  actions,
  className,
  children,
}: {
  title: ReactNode;
  help?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <section className={'section-card' + (className ? ' ' + className : '')}>
      <SectionHeading title={title} help={help} actions={actions} slot={setSlot} />
      <ActionSlotProvider value={slot}>{children}</ActionSlotProvider>
    </section>
  );
}

/**
 * How hot something burns (a rivalry, or one forming): the status in the tone's color, from red
 * hot to cold, with an icon for the states that need a look (on fire, cooling, could fade,
 * building). Never a bar.
 */
export type HeatTone = 'hot' | 'heated' | 'strong' | 'mild' | 'cooling' | 'fading' | 'building';
const HEAT_ICON: Partial<Record<HeatTone, typeof Flame>> = {
  hot: Flame,
  heated: Flame,
  cooling: Snowflake,
  fading: TriangleAlert,
  building: TrendingUp,
};
export function HeatStatus({ tone, text }: { tone: HeatTone; text: string }) {
  const Icon = HEAT_ICON[tone];
  return (
    <span className={'heat-status ' + tone}>
      {Icon && <Icon aria-hidden="true" />}
      {text}
    </span>
  );
}

function StepperInteger({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const entry = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (entry.current && entry.current !== document.activeElement)
      entry.current.value = String(value);
  }, [value]);
  return (
    <input
      ref={entry}
      type="number"
      aria-label={label}
      defaultValue={value}
      min={min}
      max={max}
      step={1}
      disabled={disabled}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const n = e.currentTarget.valueAsNumber;
        if (Number.isInteger(n) && n >= min && n <= max) onChange(n);
      }}
      onBlur={(e) => {
        const field = e.currentTarget;
        const n = field.valueAsNumber;
        const next = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : value;
        field.value = String(next);
        if (next !== value) onChange(next);
      }}
    />
  );
}

/**
 * A number the player sets within limits (a price, a count, a share): lower, the value, raise.
 * The game has no sliders.
 */
export function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  editableInteger = false,
  text,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Type an exact whole number between the coarser button increments. */
  editableInteger?: boolean;
  /** How the value reads ("110%", "3 years"); the number itself when left out. */
  text?: ReactNode;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const move = (dir: number) => {
    const next = value + dir * step;
    onChange(clamp(editableInteger ? next : Number((Math.round(next / step) * step).toFixed(4))));
  };
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={'Lower ' + label}
        disabled={disabled || value <= min}
        onClick={() => move(-1)}
      >
        <Minus aria-hidden="true" />
      </button>
      {editableInteger ? (
        <StepperInteger
          label={label}
          value={value}
          min={min}
          max={max}
          disabled={disabled}
          onChange={onChange}
        />
      ) : (
        <output aria-live="polite">{text ?? value}</output>
      )}
      <button
        type="button"
        aria-label={'Raise ' + label}
        disabled={disabled || value >= max}
        onClick={() => move(1)}
      >
        <Plus aria-hidden="true" />
      </button>
    </span>
  );
}

export type ReadoutItem = {
  label: ReactNode;
  value: ReactNode;
  /** A few words under the label: where the number comes from or what it means. */
  note?: ReactNode;
  tone?: 'positive' | 'negative';
};

/** One line of a Readout: the label on the left, the value on the right. */
export function ReadoutRow({ label, value, note, tone }: ReadoutItem) {
  return (
    <div className={tone}>
      <dt>{label}</dt>
      <dd>
        {value}
        {note && <small>{note}</small>}
      </dd>
    </div>
  );
}

/** A value that a choice changes, as a Readout value: what it is now, an arrow, and what it
 * becomes, the new value bold. */
export function Change({ from, to }: { from: ReactNode; to: ReactNode }) {
  return (
    <span className="readout-change">
      <span>{from}</span>
      <ArrowRight size={14} aria-label="becomes" />
      <b>{to}</b>
    </span>
  );
}

/** One fact on a row's detail line: a muted label and its value, or a value alone. */
export type Fact = { label?: ReactNode; value: ReactNode } | ReactNode;
/**
 * A list row's short facts (a player's position, height and ratings; a game's week and score):
 * each fact its own piece, the label muted and the value bold, spaced apart. Never a sentence of
 * facts strung together with "·". A card's facts are a Readout instead.
 */
export function Facts({ items }: { items: readonly (Fact | false | null | undefined | '')[] }) {
  const list = items.filter((f) => f !== false && f !== null && f !== undefined && f !== '');
  return (
    <span className="facts">
      {list.map((f, i) => {
        const pair =
          typeof f === 'object' && f !== null && !isValidElement(f) && 'value' in (f as object)
            ? (f as { label?: ReactNode; value: ReactNode })
            : { value: f as ReactNode };
        return (
          <span key={i} className="fact">
            {pair.label !== undefined && <small>{pair.label}</small>}
            <b>{pair.value}</b>
          </span>
        );
      })}
    </span>
  );
}

/**
 * A card's numbers as ruled lines, like a spec sheet: each label reads across to its value.
 * Never a set of single stat tiles or cards. Wherever its box is wide the lines flow into two
 * label and value pairs a row, so a short fact never takes a whole row; a narrow box (a phone, a
 * sheet, a side panel) keeps one pair a row.
 */
export function Readout({
  items = [],
  children,
}: {
  items?: readonly ReadoutItem[];
  children?: ReactNode;
}) {
  return (
    <div className="readout-box">
      <dl className="readout">
        {items.map((t, n) => (
          <ReadoutRow key={n} {...t} />
        ))}
        {children}
      </dl>
    </div>
  );
}

/** A status the player should act on, as a mark with a few words, never a sentence. */
/**
 * A level out of a few, as pips: one slanted pip a level, filled up to where it stands. For a
 * built level (a venue's board, concourse or lounge), never for a count or a share.
 */
export function Pips({ value, max }: { value: number; max: number }) {
  return (
    <span className="pips" role="img" aria-label={`${value} of ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < value ? 'on' : undefined} />
      ))}
    </span>
  );
}

export function StatusFlag({
  tone = 'warning',
  children,
  title,
}: {
  tone?: 'warning' | 'negative' | 'positive';
  children: ReactNode;
  title?: string;
}) {
  return (
    <p className={'status-flag ' + tone} title={title}>
      {tone === 'positive' ? (
        <TrendingUp aria-hidden="true" />
      ) : (
        <TriangleAlert aria-hidden="true" />
      )}
      {children}
    </p>
  );
}

/** Tabs that keep their own state, for dialogs and panels built as plain content. */
export function TabPanels<K extends string>({
  label,
  panels,
}: {
  label: string;
  panels: readonly (readonly [K, ReactNode, ReactNode])[];
}) {
  const [tab, setTab] = useState<K>(panels[0][0]);
  return (
    <>
      <Tabs
        level={2}
        label={label}
        value={tab}
        onChange={setTab}
        items={panels.map(([k, title]) => [k, title] as const)}
      />
      {panels.find(([k]) => k === tab)?.[2]}
    </>
  );
}

/** A segmented switch for how a view shows: layout, scope or period. Two to four options. */
export function Segmented<K extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: K;
  options: readonly (readonly [K, ReactNode])[];
  onChange: (value: K) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * Position and home-state pickers for any list of recruits or transfers, in every sport. Empty
 * values mean all. `states` lists [value, label] so basketball can add International.
 */
export function RecruitFilters({
  positions,
  states,
  position,
  state,
  onPosition,
  onState,
}: {
  positions: readonly string[];
  states: readonly (readonly [string, string])[];
  position: string;
  state: string;
  onPosition: (position: string) => void;
  onState: (state: string) => void;
}) {
  return (
    <>
      <Field label="Position">
        <Select value={position} onChange={(e) => onPosition(e.target.value)}>
          <option value="">All positions</option>
          {positions.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </Select>
      </Field>
      <Field label="Home state">
        <Select value={state} onChange={(e) => onState(e.target.value)}>
          <option value="">All states</option>
          {states.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}

/** The states a list of players comes from, sorted, for <RecruitFilters>. */
export const homeStates = (list: readonly { state?: string }[]) =>
  [...new Set(list.map((p) => p.state).filter((s): s is string => !!s))]
    .sort()
    .map((s) => [s, s] as const);
