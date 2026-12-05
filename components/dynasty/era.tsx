'use client';
// Commissioner mode: the report card and conference ranking, the conference tree, the era log
// and the national committee.
import * as CAL from '../../lib/dynasty/calendar';
import * as LR from '../../lib/dynasty/league-rules';
import { RulesBoard } from './league-rules';
import { Grade } from './app-parts';
import { ConferenceCell, SchoolCell, useSort } from './dense-table';
import { Tabs } from './tabs';
import { SchoolList } from './school-logo';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as COMM from '../../lib/dynasty/commissioner';
import * as CM from '../../lib/dynasty/committee';
import * as ERA from '../../lib/dynasty/era';
import * as O from '../../lib/dynasty/office';
import * as PED from '../../lib/dynasty/pedigree';
import { PedigreeCard } from './pedigree';
import { TreeBoard, closes, confirmUnlock, type TreeOption } from './school-tree';
import { Select, Readout, ReadoutRow, Facts, Section } from './ui';

type Run = (a: E.Action) => Promise<void>;

export function ReportCard({ world: w }: { world: E.World }) {
  const c = COMM.managed(w)!,
    card = ERA.reportCard(w, c),
    ranking = ERA.powerRanking(w),
    rank = ranking.findIndex((r) => r.id === c.id) + 1,
    power = useSort(
      ranking.map((r, i) => ({ ...r, rank: i + 1 })),
      {
        rank: (r) => r.rank,
        name: (r) => r.name,
        strength: (r) => r.strength,
        tv: (r) => r.perSchool,
        score: (r) => r.score,
      },
      { asc: ['rank'] },
    );
  return (
    <>
      <section className="panel">
        <div className="section-heading">
          <h2>Report card</h2>
          <span className="muted">{`Ranked ${rank} of ${ranking.length} conferences`}</span>
        </div>
        <Readout
          items={card.map((r) => ({
            label: r.label,
            value: (
              <>
                <Grade letter={E.grade(r.score)} />
                {` ${r.score}`}
              </>
            ),
            note: r.detail,
          }))}
        />
      </section>
      <PedigreeCard world={w} conferenceKey={c.id} title="Pedigree and trophy case" />
      <section className="panel">
        <h2>Conference power ranking</h2>
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {power.head('#', 'rank', 'num')}
                {power.head('Conference', 'name')}
                {power.head('Strength', 'strength')}
                {power.head('TV per school', 'tv', 'num')}
                {power.head('Score', 'score', 'num')}
              </tr>
            </thead>
            <tbody>
              {power.rows.map((r) => (
                <tr key={r.id} className={r.id === c.id ? 'own-row' : ''}>
                  <td className="num">{r.rank}</td>
                  <td>{r.name}</td>
                  <td>
                    <Grade letter={E.grade(r.strength)} />
                  </td>
                  <td className="num">{E.money(r.perSchool)}</td>
                  <td className="num">{r.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export function ConferenceTree({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const c = COMM.managed(w)!,
    t = ERA.treeOf(c),
    tier = PED.tierFor(w, c.id),
    branches = ERA.BRANCHES.map((b) => ({
      ...b,
      tiers: [1, 2, 3].map((n) => {
        const options = ERA.NODES.filter((x) => x.branch === b.key && x.tier === n);
        return {
          tier: n,
          price: ERA.tierPrice(c, n),
          need: b.key === 'legacy' ? ERA.legacyNeed(n) + ' pedigree' : undefined,
          held: options.find((x) => t.nodes.includes(x.key))?.key,
          options,
        };
      }),
    }));
  async function buy(n: TreeOption, price: number) {
    if (await confirmUnlock(n, price, 'the treasury', O.room(w, c), closes(branches, n.key)))
      run({ type: 'commTreeBuy', key: n.key });
  }
  return (
    <>
      <section className="section-card tree-summary">
        <Readout
          items={[
            { label: 'Treasury', value: E.money(c.treasury || 0) },
            {
              label: 'Unlocked',
              value: t.nodes.length + ' of ' + ERA.MAX_NODES,
            },
            { label: 'Pedigree', value: tier.label },
          ]}
        />
      </section>
      <TreeBoard
        branches={branches}
        funds={O.room(w, c)}
        blocked={(key) => ERA.blocked(w, c, key) || null}
        busy={disabled}
        readOnly={false}
        buy={buy}
      />
    </>
  );
}

export function EraLog({ world: w }: { world: E.World }) {
  const c = COMM.managed(w)!,
    era = (c.office!.era || []).slice().reverse(),
    titles = era.filter((e) => e.nationalChampion).length,
    berths = era.reduce((n, e) => n + e.playoff.length, 0),
    best = era.reduce((m, e) => Math.min(m, e.rank || 99), 99),
    log = useSort(
      era.map((e, i) => ({ e, prev: era[i + 1] })),
      {
        year: (r) => r.e.year,
        champion: (r) => r.e.champion || '',
        record: (r) => r.e.wins - r.e.losses,
        ranked: (r) => r.e.ranked.length,
        health: (r) => r.e.health,
        rank: (r) => r.e.rank || 99,
        members: (r) => r.e.members.length,
        pool: (r) => r.e.pool,
        treasury: (r) => r.e.treasury,
      },
      { asc: ['rank'] },
    );
  return (
    <>
      <Section title="Totals">
        <Readout>
          <ReadoutRow
            label="Seasons in charge"
            value={era.length}
            note={<>{`Since ${w.commissioner!.since}`}</>}
          />
          <ReadoutRow
            label="Playoff berths"
            value={berths}
            note={<>{`${titles} national title${titles === 1 ? '' : 's'}`}</>}
          />
          <ReadoutRow
            label="Ranked finishes"
            value={era.reduce((n, e) => n + e.ranked.length, 0)}
          />
          <ReadoutRow
            label="Best ranking"
            value={best < 99 ? best : '—'}
            note="Among all conferences"
          />
          <ReadoutRow
            label="Members"
            value={c.teams.length}
            note={<>{`Started with ${era[era.length - 1]?.members.length ?? c.teams.length}`}</>}
          />
        </Readout>
      </Section>
      <section className="panel">
        <h2>Season by season</h2>
        {!era.length && (
          <div className="empty-state">Your first season is still being written.</div>
        )}
        {!!era.length && (
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {log.head('Season', 'year', 'num')}
                  {log.head('Champion', 'champion')}
                  {log.head(
                    'Record',
                    'record',
                    'num',
                    'Members against other conferences, postseason included',
                  )}
                  {log.head('Ranked', 'ranked', 'num')}
                  <th>Playoff</th>
                  {log.head('Health', 'health', 'num')}
                  {log.head('#', 'rank', 'num')}
                  {log.head('Members', 'members')}
                  {log.head('TV pool', 'pool', 'num')}
                  {log.head('Treasury', 'treasury', 'num')}
                </tr>
              </thead>
              <tbody>
                {log.rows.map(({ e, prev }) => {
                  const joined = prev ? e.members.filter((t) => !prev.members.includes(t)) : [],
                    left = prev ? prev.members.filter((t) => !e.members.includes(t)) : [];
                  return (
                    <tr key={e.year}>
                      <td className="num">{e.year}</td>
                      <td>{e.champion ? <SchoolCell name={e.champion} /> : '—'}</td>
                      <td className="num">{`${e.wins}–${e.losses}`}</td>
                      <td className="num" title={e.ranked.join(', ')}>
                        {e.ranked.length || '—'}
                      </td>
                      <td>
                        {e.playoff.length ? <SchoolList names={e.playoff} /> : '—'}
                        {e.nationalChampion && (
                          <Facts
                            items={[
                              {
                                label: 'National champion',
                                value: <SchoolCell name={e.nationalChampion} />,
                              },
                            ]}
                          />
                        )}
                      </td>
                      <td className="num">{e.health}</td>
                      <td className="num">{e.rank || '—'}</td>
                      <td>
                        <Facts
                          items={[
                            { label: 'Members', value: e.members.length },
                            joined.length > 0 && {
                              label: 'Joined',
                              value: <SchoolList names={joined} />,
                            },
                            left.length > 0 && {
                              label: 'Left',
                              value: <SchoolList names={left} />,
                            },
                          ]}
                        />
                      </td>
                      <td className="num">{E.money(e.pool)}</td>
                      <td className="num">{E.money(e.treasury)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

const COMMITTEES = {
  football: 'Football',
  hoops: 'Basketball',
} as const;
/** What each seat's vote is weighted by, for every committee the player sits on: one table per
 * set of voters, each seat's strength and media money beside its share of the vote. */
function CommitteeWeights({ world: w, topics }: { world: E.World; topics: CM.Topic[] }) {
  const groups = [...new Map(topics.map((t) => [CM.committeeOf(w, t), t] as const)).entries()].sort(
      (a, b) => Object.keys(COMMITTEES).indexOf(a[0]) - Object.keys(COMMITTEES).indexOf(b[0]),
    ),
    [picked, setPicked] = useState<string>(''),
    [key, topic] = groups.find(([k]) => k === picked) ?? groups[0] ?? [],
    rows = topic ? CM.seats(w, topic) : [],
    marks = rows.map((r) => ({ ...CM.voterMark(w, r.id), name: r.name }) as E.Conference),
    { rows: sorted, head } = useSort(rows, {
      name: (r) => r.name,
      strength: (r) => r.strength,
      pool: (r) => r.pool,
      share: (r) => r.share,
    });
  if (!key) return null;
  return (
    <Section title="Committee Weights">
      {groups.length > 1 && (
        <Tabs
          level={3}
          label="Committee"
          value={key}
          onChange={setPicked}
          items={groups.map(([k]) => [k, COMMITTEES[k]] as const)}
        />
      )}
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('Conference', 'name')}
              {head('Strength', 'strength')}
              {head('TV Money', 'pool', 'num')}
              {head('Weight', 'share', 'num')}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id}>
                <td>
                  <ConferenceCell world={w} name={r.name} conferences={marks} />
                </td>
                <td>
                  <Grade letter={E.grade(r.strength)} />
                </td>
                <td className="num">{E.money(r.pool)}</td>
                <td className="num">{`${r.share}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

export function Committee({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const topics = CM.seatTopics(w),
    seat = (p: { topic: CM.Topic }) => CM.seatOf(w, p.topic),
    open = CM.openProposals(w).filter((p) => !!seat(p)),
    mine = open.find((p) => p.by === seat(p)),
    past = (w.committee?.proposals || []).filter((p) => p.result && !!seat(p)).slice(0, 12),
    funds = CM.lobbyFunds(w),
    [picked, setTopic] = useState<CM.Topic>(topics[0]),
    topic = topics.includes(picked) ? picked : topics[0],
    [value, setValue] = useState<string>(''),
    name = (id: string) => CM.voterName(w, id),
    options = CM.options(topic)
      .filter((v) => v !== CM.current(w, topic))
      .map((v) => [String(v), CM.valueLabel(topic, v)]),
    groups: [string, CM.Topic[]][] = (
      [
        ['Football', 'football'],
        ['Basketball', 'mbb'],
        ['Both sports', 'both'],
      ] as const
    ).map(([label, sport]) => [label, topics.filter((t) => LR.RULES[t].sport === sport)]);
  return (
    <>
      <section className="panel">
        <h2>National committee</h2>
        <RulesBoard settings={w.settings} sports={CAL.sportsOf(w)} />
        {!mine ? (
          <div className="field-row committee-propose">
            <label className="field">
              Setting
              <Select
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value as CM.Topic);
                  setValue('');
                }}
              >
                {groups
                  .filter(([, list]) => list.length)
                  .map(([label, list]) => (
                    <optgroup key={label} label={label}>
                      {list.map((t) => (
                        <option key={t} value={t}>
                          {CM.TOPIC_LABELS[t]}
                        </option>
                      ))}
                    </optgroup>
                  ))}
              </Select>
            </label>
            <label className="field">
              Proposal
              <Select value={value} onChange={(e) => setValue(e.target.value)}>
                <option value="">Choose…</option>
                {options.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <button
              className="primary"
              disabled={disabled || !value}
              onClick={() => run({ type: 'commPropose', topic, value })}
            >
              Bring to the committee
            </button>
          </div>
        ) : null}
      </section>
      <CommitteeWeights world={w} topics={topics} />
      {open.map((p) => {
        const t = CM.tally(w, p),
          weights = CM.weights(w, p.topic),
          me = seat(p)!,
          own = p.by === me,
          title = CM.describe(p)[0].toUpperCase() + CM.describe(p).slice(1),
          voters = Object.entries(t.votes)
            .sort((a, b) => Number(b[1]) - Number(a[1]) || weights[b[0]] - weights[a[0]])
            .map(([id, yes]) => ({
              id,
              yes,
              share: weights[id],
              firm: p.stances?.[id] !== undefined || id === p.by || p.lobbied.includes(id),
              price: CM.lobbyPrice(w, p, id),
            }));
        return (
          <section key={p.id} className="panel vote-card">
            <header className="vote-card-head">
              <div>
                <p className="eyebrow">
                  {(own ? 'Your Proposal' : 'Proposed by the ' + name(p.by)) +
                    ' · Committee Votes ' +
                    CM.meetingDate(w, p.topic)}
                </p>
                <h2>{title}</h2>
              </div>
              <div className={'vote-verdict' + (t.passed ? ' pass' : ' fail')}>
                <strong>{`${t.yes}–${t.no}`}</strong>
                <span>{t.passed ? 'Would pass' : 'Would fail'}</span>
                {t.out > 0 && <span>{`${t.out}% Not Voting`}</span>}
              </div>
            </header>
            <ul className="vote-voters">
              {voters.map((v) => (
                <li key={v.id} className={(v.yes ? 'yes' : 'no') + (v.firm ? '' : ' leaning')}>
                  <div>
                    <b>{name(v.id)}</b>
                    <small>{`${v.share}%${p.lobbied.includes(v.id) ? ' · lobbied' : ''}`}</small>
                  </div>
                  {own && v.id !== me && !v.yes && !p.lobbied.includes(v.id) ? (
                    <button
                      className="small"
                      disabled={disabled || funds < v.price}
                      onClick={() =>
                        run({ type: 'commCommitteeLobby', id: p.id, conference: v.id })
                      }
                    >
                      {`Lobby · ${E.money(v.price)}`}
                    </button>
                  ) : (
                    <em>{v.firm ? (v.yes ? 'Yes' : 'No') : 'Leans ' + (v.yes ? 'yes' : 'no')}</em>
                  )}
                </li>
              ))}
            </ul>
            <footer className="vote-card-foot">
              {own ? (
                <>
                  <button
                    disabled={disabled}
                    onClick={() => run({ type: 'commWithdrawProposal', id: p.id })}
                  >
                    Withdraw Proposal
                  </button>
                  <button
                    className="primary"
                    disabled={disabled}
                    onClick={() => run({ type: 'commCallVote', id: p.id })}
                  >
                    Call the Vote
                  </button>
                </>
              ) : (
                <>
                  <small className="muted">
                    {p.stances?.[me] === undefined
                      ? (w.commissioner
                          ? 'Not voted. Your office leans '
                          : 'Not voted. Your conference leans ') + (t.votes[me] ? 'yes.' : 'no.')
                      : 'You can change your vote until the committee meets.'}
                  </small>
                  <div className="segmented" role="group" aria-label={'Your vote on ' + title}>
                    <button
                      aria-pressed={p.stances?.[me] === true}
                      disabled={disabled}
                      onClick={() => run({ type: 'commCommitteeVote', id: p.id, yes: true })}
                    >
                      Vote yes
                    </button>
                    <button
                      aria-pressed={p.stances?.[me] === false}
                      disabled={disabled}
                      onClick={() => run({ type: 'commCommitteeVote', id: p.id, yes: false })}
                    >
                      Vote no
                    </button>
                  </div>
                </>
              )}
            </footer>
          </section>
        );
      })}
      {!!past.length && (
        <section className="panel">
          <h2>Past votes</h2>
          <ul className="plain-list">
            {past.map((p) => (
              <li key={p.id}>
                <span>{`${p.year} · ${CM.describe(p)} (${CM.seatName(w, p, p.by)})`}</span>
                <b className={p.result!.passed ? 'positive' : 'negative'}>
                  {`${p.result!.passed ? 'Adopted' : 'Rejected'} ${p.result!.yes}–${p.result!.no}${p.result!.out > 0 ? `, ${p.result!.out} Not Voting` : ''}`}
                </b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
