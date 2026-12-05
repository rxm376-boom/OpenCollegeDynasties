'use client';
// Relationships: where the person playing stands with each CPU commissioner and athletic
// director, what each one cares about most, and the acts behind the standing.
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as REL from '../../lib/dynasty/relations';
import { Section, Segmented, Facts, Readout, ReadoutRow } from './ui';
import { SchoolList, SchoolLogo } from './school-logo';
import { ConferenceLogo } from './alignment-board';

const TONE: Record<string, string> = {
  Ally: 'positive',
  Friendly: 'positive',
  Neutral: 'neutral',
  Cold: 'negative',
  Rival: 'negative',
};

function RelationCard({ card: c, world: w }: { card: REL.Card; world: E.World }) {
  const conference = c.party.startsWith('c:')
    ? w.conferences.find((x) => x.id === c.party.slice(2))
    : undefined;
  return (
    <article className={'relation-card tone-' + TONE[c.standing]}>
      <header>
        {conference ? (
          <ConferenceLogo conference={conference} size={40} />
        ) : (
          <SchoolLogo name={c.party} size={40} />
        )}
        <div>
          <span className="section-label">{c.role.toUpperCase()}</span>
          <h3>{c.name}</h3>
        </div>
        <strong className="relation-standing">
          {`${c.standing} `}
          <small>{(c.s > 0 ? '+' : '') + c.s}</small>
        </strong>
      </header>
      <p className="relation-care">
        <b>{`Cares most about ${REL.CARES[c.care].label.toLowerCase()}.`}</b>
        {` ${REL.CARES[c.care].detail}`}
      </p>
      {c.notes.length ? (
        <ul className="relation-notes">
          {c.notes.map(([year, d, text], i) => (
            <li key={i}>
              <span>{`${year} · ${text}`}</span>
              <b className={d > 0 ? 'up' : 'down'}>{`${d > 0 ? '+' : ''}${d}`}</b>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

export function RelationshipsPage({ world: w }: { world: E.World }) {
  const all = REL.cards(w),
    [who, setWho] = useState<'Commissioner' | 'Athletic director'>(
      w.commissioner ? 'Commissioner' : 'Athletic director',
    ),
    mine = all.filter((c) => c.role === who),
    known = mine.filter((c) => c.notes.length),
    untouched = mine.filter((c) => !c.notes.length),
    tally = ['Ally', 'Friendly', 'Cold', 'Rival']
      .map((l) => [l, all.filter((c) => c.standing === l).length] as const)
      .filter(([, n]) => n)
      .map(([l, n]) => ({ label: l, value: n }));
  return (
    <Section title="Relationships">
      {tally.length > 0 && <Facts items={tally} />}
      <Segmented
        label="Show"
        value={who}
        onChange={setWho}
        options={[
          ['Commissioner', 'Commissioners'],
          ['Athletic director', 'ADs'],
        ]}
      />
      {known.length ? (
        <div className="relation-grid">
          {known.map((c) => (
            <RelationCard world={w} key={c.party} card={c} />
          ))}
        </div>
      ) : untouched.length ? null : (
        <p className="empty-state">No dealings yet.</p>
      )}
      {untouched.length > 0 && (
        <Readout>
          <ReadoutRow
            label="No dealings yet"
            value={
              who === 'Athletic director' ? (
                <SchoolList names={untouched.map((c) => c.name)} />
              ) : (
                <Facts items={untouched.map((c) => c.name)} />
              )
            }
          />
        </Readout>
      )}
    </Section>
  );
}
