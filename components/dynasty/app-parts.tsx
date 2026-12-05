'use client';
// Small pieces the game screens share: logos, scores, metrics, school facts, attribute forms.

import { SchoolLogo } from './school-logo';
import { ChevronRight } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';

import { SchoolFacts } from './data-center';

import './dynasty.css';
import './theme.css';

export type View =
  | 'home'
  | 'calendar'
  | 'team'
  | 'recruiting'
  | 'school'
  | 'world'
  | 'game'
  | 'members'
  | 'support'
  | 'conference';
/** A dialog. A function body is drawn on every render, so it shows live state (a league's). */
export type Modal = { title: string; body: React.ReactNode | (() => React.ReactNode) } | null;
export const iconSize = 19;
export const fmt = (n: number) => Math.round(n).toLocaleString();

/**
 * A news feed. An item about one school's program names that school, unless it is the reader's
 * own (`mine`), so another school's budget or upgrade never reads as yours.
 */
export function NewsList({
  items,
  mine,
  arrows,
}: {
  items: E.World['news'];
  mine?: string;
  arrows?: boolean;
}) {
  return (
    <div className="news-list">
      {items.map((n) => (
        <article key={n.id}>
          <span>{n.year}</span>
          <div>
            {n.school && n.school !== mine && (
              <span className="news-school">
                <SchoolLogo name={n.school} size={16} />
                {` ${n.school}`}
              </span>
            )}
            <h3>{n.title}</h3>
            <p>{n.detail}</p>
          </div>
          {arrows && <ChevronRight size={17} />}
        </article>
      ))}
    </div>
  );
}

export function Score({ n, label, large }: { n: number; label?: string; large?: boolean }) {
  return (
    <Grade
      letter={E.grade(n)}
      large={large}
      title={(label || 'Grade ' + E.grade(n)) + ' · ' + Math.round(n) + '/100'}
    />
  );
}
/** A letter grade as the badge every screen uses; `large` is the player-card size. */
export function Grade({
  letter,
  large,
  title,
}: {
  letter: string;
  large?: boolean;
  title?: string;
}) {
  return (
    <span
      className={
        'rating rating-' +
        (/^[A-F]/.test(letter) ? letter.slice(0, 1).toLowerCase() : 'none') +
        (large ? ' rating-large' : '')
      }
      title={title}
    >
      {letter}
    </span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty-state">{children}</div>;
}

/** Basketball takes over Home, Team, Recruiting and World while a basketball sport is selected. */

export function Facts({ name }: { name: string }) {
  return <SchoolFacts name={name} place={false} />;
}

export function AttributeForm({
  world: w,
  name,
  onSave,
}: {
  world: E.World;
  name: string;
  onSave: (attrs: E.Attributes) => void;
}) {
  const attrs = E.schoolOf(w, name).attributes;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget),
          a = { ...attrs };
        for (const k of Object.keys(a)) a[k as keyof E.Attributes] = Number(d.get(k));
        onSave(a);
      }}
    >
      {Object.entries(attrs).map(([k, v]) => (
        <label key={k}>
          {(
            {
              recentSuccess: 'Recent success',
              academics: 'Academics',
              tradition: 'Program history',
            } as Record<string, string>
          )[k] || k}
          <input name={k} type="number" min="0" max="100" defaultValue={v} required />
        </label>
      ))}
      <button className="primary">Save attributes</button>
    </form>
  );
}
