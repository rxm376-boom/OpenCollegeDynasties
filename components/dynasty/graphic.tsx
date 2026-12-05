'use client';
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Trophy } from 'lucide-react';
import { fitRows } from './fit-rows';

/**
 * The parts every big-moment graphic is built from, so each one reads the same way and a
 * player's eye learns where to look: the eyebrow (what and when), the hero (a logo, a score, a
 * card), the title and one line, the line of figures, badges, titled lists, and the actions at the
 * bottom with the main one on the right. A graphic uses these in that order and nothing else.
 */

/** How loud a stage is: bad news is quiet, a win is lit, a title is gold. */
export type StageTone = 'quiet' | 'lit' | 'gold';

/**
 * The full-screen stage every big moment stands on: the school's colors with depth behind the
 * words (the school's mark, oversized, off the far edge), the lights, then the body. The eyebrow
 * is pinned to the top of the body and the actions to the bottom rail, so every moment opens with
 * the same frame and only the middle changes.
 */
export function GraphicStage({
  kind,
  label,
  style,
  tone = 'lit',
  ghost,
  behind,
  rootRef,
  bodyKey,
  children,
}: {
  /** The stage's own classes: "kind-bowl", "signing-stage". */
  kind: string;
  label: string;
  style?: CSSProperties;
  tone?: StageTone;
  /** The school's or conference's mark, drawn huge and faint behind the hero. */
  ghost?: ReactNode;
  /** Anything else behind the words: falling paper. */
  behind?: ReactNode;
  rootRef?: Ref<HTMLDivElement>;
  bodyKey?: string | number;
  children: ReactNode;
}) {
  return (
    <div
      ref={rootRef}
      className={`showcase moment tone-${tone} ${kind}`}
      // The stage shares the platform’s dark palette.
      data-theme="dark"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      style={style}
    >
      <div className="stage-floor" aria-hidden="true" />
      {ghost && (
        <div className="stage-ghost" aria-hidden="true">
          {ghost}
        </div>
      )}
      <div className="moment-lights" aria-hidden="true" />
      {behind}
      <div className="moment-body" key={bodyKey}>
        {children}
      </div>
    </div>
  );
}

/** The top line: what the graphic is and when. */
export function GraphicEyebrow({ children }: { children: ReactNode }) {
  return (
    <header className="graphic-eyebrow">
      <p className="eyebrow named-sport">{children}</p>
    </header>
  );
}

/** The headline under the hero, with at most one line under it. */
export function GraphicTitle({ title, line }: { title: ReactNode; line?: ReactNode }) {
  return (
    <div className="graphic-title">
      <h2>{title}</h2>
      {line && <p className="moment-line">{line}</p>}
    </div>
  );
}

export type GraphicFigure = {
  value: ReactNode;
  /** The words read after the value: "net income", "signed". */
  label: string;
  /** A change since last time, up or down. */
  delta?: { text: string; up: boolean };
};

/**
 * The moment's main number set into the hero beside the logo, big, with one line under it
 * (a season's record over its final poll, a class's rank over its grade). Never a label over a
 * value in a box of its own.
 */
export function GraphicHeroStat({
  value,
  caption,
  words,
}: {
  value: ReactNode;
  caption?: ReactNode;
  /** The hero is a name, not a number: set smaller, and it may take two lines. */
  words?: boolean;
}) {
  return (
    <div className={'graphic-hero-stat' + (words ? ' is-words' : '')}>
      <strong>{value}</strong>
      {caption && <span>{caption}</span>}
    </div>
  );
}

/**
 * The graphic's other numbers as one line of figures under the hero, each value read with its
 * words after it ("+$3.2M net income | $41.0M school funds"), divided by thin rules. Never a
 * row of tiles or stat cards.
 */
export function GraphicLine({ items }: { items: readonly GraphicFigure[] }) {
  if (!items.length) return null;
  return (
    <p className="graphic-line">
      {items.map((f) => (
        <span key={f.label}>
          <b>{f.value}</b>
          {` ${f.label}`}
          {f.delta && <em className={f.delta.up ? 'up' : 'down'}>{f.delta.text}</em>}
        </span>
      ))}
    </p>
  );
}

/** Trophies and honors the moment earned, as chips under the figures. */
export function GraphicBadges({ items }: { items: readonly string[] }) {
  if (!items.length) return null;
  return (
    <ul className="graphic-badges">
      {items.map((t) => (
        <li key={t}>
          <Trophy size={15} aria-hidden="true" />
          {` ${t}`}
        </li>
      ))}
    </ul>
  );
}

/** A titled list of rows (results, the poll, a class) under the figures. */
export function GraphicList({ title, children }: { title: ReactNode; children: ReactNode }) {
  // in a moment the list ends on the last whole row that fits the screen
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const fit = () => fitRows(list.closest<HTMLElement>('.moment-body') ?? list);
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  });
  return (
    <section ref={ref} className="graphic-list recap-around">
      <h3>{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

/** The rail along the bottom edge: other choices on the left, the one main button on the right. */
export function GraphicActions({
  secondary,
  primary,
}: {
  secondary?: ReactNode;
  primary: ReactNode;
}) {
  return (
    <footer className="graphic-actions moment-actions">
      <span className="graphic-actions-secondary">{secondary}</span>
      {primary}
    </footer>
  );
}
