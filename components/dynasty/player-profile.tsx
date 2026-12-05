'use client';
// The top of every player card, in every sport: the player on his school's colors with the grades
// that matter, then one strip of facts. Each fact appears once on the card.
import type { ReactNode } from 'react';
import { schoolStyle } from './showcase';
import { Readout } from './ui';

export type ProfileFact = readonly [label: string, value: ReactNode];

export function ProfileHero({
  school,
  portrait,
  eyebrow,
  name,
  meta,
  marks,
  facts,
  actions,
}: {
  /** Whose colors the card wears: the player's school, or none for an unsigned prospect. */
  school?: string | null;
  /** The player's portrait; a card without one (a coach's Quick Game record) starts with the name. */
  portrait?: ReactNode;
  eyebrow: ReactNode;
  name: string;
  meta?: ReactNode;
  /** The big grades or numbers on the right, each a <ProfileMark>. */
  marks?: ReactNode;
  facts: readonly ProfileFact[];
  /** The card's own buttons, at the right end of its facts strip. */
  actions?: ReactNode;
}) {
  return (
    <div className="profile-card">
      <header
        className={'profile-hero' + (portrait ? '' : ' no-face')}
        style={school ? schoolStyle(school) : undefined}
      >
        {portrait && <div className="profile-hero-face">{portrait}</div>}
        <div className="profile-hero-main">
          <p className="profile-hero-eyebrow">{eyebrow}</p>
          <h3>{name}</h3>
          {meta && <p className="profile-hero-meta">{meta}</p>}
        </div>
        {marks && <div className="profile-hero-marks">{marks}</div>}
      </header>
      {actions ? (
        <div className="profile-strip">
          <Readout items={facts.map(([label, value]) => ({ label, value }))} />
          <div className="profile-actions">{actions}</div>
        </div>
      ) : (
        <Readout items={facts.map(([label, value]) => ({ label, value }))} />
      )}
    </div>
  );
}

/** One grade or number on the card: the value large, its name under it. */
export function ProfileMark({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="profile-mark">
      {children}
      <small>{label}</small>
    </div>
  );
}
