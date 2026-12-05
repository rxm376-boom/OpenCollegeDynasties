'use client';
// An athletic director's votes: their conference's ballots in both sports (each a vote card: the
// item and its projected result, then every member as a tile), what they can put to the vote
// with Conference agenda, and the national committee once they represent their conference.
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as CV from '../../lib/dynasty/conference-votes';
import * as CM from '../../lib/dynasty/committee';
import * as CAL from '../../lib/dynasty/calendar';
import { Committee } from './era';
import { SchoolName } from './school-logo';
import { SchoolField } from './school-picker';
import { SportName } from './sport-icon';
import { Field, Section, Segmented, Select, Stepper } from './ui';
import './commissioner.css';

type Run = (a: E.Action) => Promise<void>;

export function ConferenceVotes({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const { open, past } = CV.ballotsFor(w, w.user),
    mine = open.some((b) => b.by === w.user);
  return (
    <div className="conference-votes">
      {open.map((b) => (
        <BallotCard key={b.id} world={w} ballot={b} run={run} disabled={disabled} />
      ))}
      {!mine && (CV.setsAgenda(w, w.user, 'football') || CV.setsAgenda(w, w.user, 'mbb')) && (
        <ProposeForm world={w} run={run} disabled={disabled} />
      )}
      {!!past.length && (
        <Section title="Past Votes">
          <ul className="plain-list">
            {past.map((b) => (
              <li key={b.id}>
                <span>
                  <SportName sport={b.sport} short />
                  {` ${b.year} · ${CV.describe(w, b)}`}
                </span>
                <b className={b.result!.passed ? 'positive' : 'negative'}>
                  {`${b.result!.passed ? 'Passed' : 'Failed'} ${b.result!.yes.length}–${b.result!.no.length}`}
                </b>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {CM.seated(w) && <Committee world={w} run={run} disabled={disabled} />}
    </div>
  );
}

function BallotCard({
  world: w,
  ballot: b,
  run,
  disabled,
}: {
  world: E.World;
  ballot: CV.ConferenceBallot;
  run: Run;
  disabled: boolean;
}) {
  const t = CV.tally(w, b),
    own = b.by === w.user,
    cast = b.votes[w.user],
    conference = CV.conferenceName(w, b),
    title = CV.describe(w, b),
    firm = (n: string) => b.votes[n] !== undefined || n === b.by,
    voters = [...t.yes.map((n) => [n, true] as const), ...t.no.map((n) => [n, false] as const)];
  return (
    <section className="panel vote-card">
      <header className="vote-card-head">
        <div>
          <p className="eyebrow">
            <SportName sport={b.sport} short />
            {` ${
              (own
                ? 'Your Proposal'
                : b.by === CV.OFFICE_BY
                  ? 'Brought by the ' + conference
                  : 'Proposed by ' + b.by) +
              ' · Members Vote ' +
              CV.voteDate(w, b)
            }`}
          </p>
          <h2>{title}</h2>
        </div>
        <div className={'vote-verdict' + (t.passed ? ' pass' : ' fail')}>
          <strong>{`${t.yes.length}–${t.no.length}`}</strong>
          <span>{`${t.passed ? 'Would pass' : 'Would fail'} · ${t.need} needed`}</span>
        </div>
      </header>
      <ul className="vote-voters">
        {voters.map(([n, yes]) => (
          <li key={n} className={(yes ? 'yes' : 'no') + (firm(n) ? '' : ' leaning')}>
            <div>
              <SchoolName name={n} />
            </div>
            <em>{firm(n) ? (yes ? 'Yes' : 'No') : 'Leans ' + (yes ? 'yes' : 'no')}</em>
          </li>
        ))}
      </ul>
      <footer className="vote-card-foot">
        {own ? (
          <button disabled={disabled} onClick={() => run({ type: 'confWithdraw', id: b.id })}>
            Withdraw
          </button>
        ) : (
          <div className="segmented" role="group" aria-label={'Your vote on ' + title}>
            <button
              aria-pressed={cast === true}
              disabled={disabled}
              onClick={() => run({ type: 'confVote', id: b.id, yes: true })}
            >
              Vote Yes
            </button>
            <button
              aria-pressed={cast === false}
              disabled={disabled}
              onClick={() => run({ type: 'confVote', id: b.id, yes: false })}
            >
              Vote No
            </button>
          </div>
        )}
      </footer>
    </section>
  );
}

type Kind = 'invite' | 'games' | 'title' | 'hoopsGames' | 'hoopsField';

function ProposeForm({ world: w, run, disabled }: { world: E.World; run: Run; disabled: boolean }) {
  const football = CAL.hasSport(w, 'football') && CV.setsAgenda(w, w.user, 'football'),
    h = CV.hoopsHome(w, w.user),
    hoops = !!h && CV.setsAgenda(w, w.user, 'mbb'),
    c = E.conferenceOf(w, w.user),
    kinds: [Kind, string, CAL.Sport][] = [
      ...(football && w.phase === 'review'
        ? [['invite', 'Invite a School', 'football'] as [Kind, string, CAL.Sport]]
        : []),
      ...(football
        ? ([
            ['games', 'Conference Games', 'football'],
            ['title', 'Title Game', 'football'],
          ] as [Kind, string, CAL.Sport][])
        : []),
      ...(hoops
        ? ([
            ['hoopsGames', 'Conference Games', 'mbb'],
            ['hoopsField', 'Tournament Field', 'mbb'],
          ] as [Kind, string, CAL.Sport][])
        : []),
    ],
    [picked, setKind] = useState<Kind>(kinds[0]?.[0] ?? 'games'),
    kind = kinds.some(([k]) => k === picked) ? picked : kinds[0]?.[0],
    gamesNow =
      (c && w.settings?.rules.conferenceRules?.[c.id]?.games) ??
      w.settings?.rules.conferenceGames ??
      9,
    [school, setSchool] = useState(''),
    [games, setGames] = useState(gamesNow),
    [hGames, setHGames] = useState(h?.games ?? 18),
    [field, setField] = useState(h ? h.format.size || h.teams.length : 8),
    titleNow = !!c && CV.playsTitleGame(w, c),
    [title, setTitle] = useState<'on' | 'off'>(titleNow ? 'on' : 'off');
  if (!kind || !c) return null;
  const range = CV.gamesRange(w, c),
    hRange = h ? CV.hoopsGamesRange(h) : ([0, 0] as const),
    outsiders = w.schools
      .map((s) => s.name)
      .filter((n) => !c.teams.includes(n) && !E.isHuman(w, n))
      .sort(),
    action: E.Action | null =
      kind === 'invite'
        ? school
          ? { type: 'confPropose', kind, school }
          : null
        : kind === 'title'
          ? (title === 'on') !== titleNow
            ? { type: 'confPropose', kind, value: title === 'on' ? 1 : 0 }
            : null
          : kind === 'games'
            ? games !== gamesNow
              ? { type: 'confPropose', kind, value: games }
              : null
            : kind === 'hoopsGames'
              ? hGames !== h?.games
                ? { type: 'confPropose', kind, value: hGames }
                : null
              : { type: 'confPropose', kind, value: field >= (h?.teams.length ?? 0) ? 0 : field };
  return (
    <Section title="Put to a Vote">
      <div className="field-row conference-propose">
        <Field label="Item">
          <Select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {(['football', 'mbb'] as const).map((sport) => {
              const list = kinds.filter(([, , s]) => s === sport);
              return list.length ? (
                <optgroup key={sport} label={CAL.SPORT_LABEL[sport]}>
                  {list.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </Select>
        </Field>
        {kind === 'invite' && (
          <Field label="School" group>
            <SchoolField
              label="School"
              value={school}
              schools={outsiders}
              onChange={setSchool}
              detail={(n) => E.conferenceOf(w, n)?.name}
            />
          </Field>
        )}
        {kind === 'games' && (
          <Field label="Games" group>
            <Stepper
              label="Conference games"
              value={games}
              min={range[0]}
              max={range[1]}
              onChange={setGames}
            />
          </Field>
        )}
        {kind === 'title' && (
          <Field label="Title game" group>
            <Segmented
              label="Football title game"
              value={title}
              options={[
                ['on', 'Play One'],
                ['off', 'No Title Game'],
              ]}
              onChange={setTitle}
            />
          </Field>
        )}
        {kind === 'hoopsGames' && (
          <Field label="Games" group>
            <Stepper
              label="Basketball conference games"
              value={hGames}
              min={hRange[0]}
              max={hRange[1]}
              onChange={setHGames}
            />
          </Field>
        )}
        {kind === 'hoopsField' && h && (
          <Field label="Teams" group>
            <Stepper
              label="Tournament field"
              value={field}
              min={4}
              max={h.teams.length}
              text={field >= h.teams.length ? 'Everyone' : field + ' teams'}
              onChange={setField}
            />
          </Field>
        )}
        <button
          className="primary"
          disabled={disabled || !action}
          onClick={() => action && run(action)}
        >
          Send to Vote
        </button>
      </div>
    </Section>
  );
}
