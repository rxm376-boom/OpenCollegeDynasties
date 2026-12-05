'use client';
// Commissioner mode: helping member schools (grants, loans, shared services and revenue sharing),
// conference health, and the rulebook with the member-vote toggles.
import { SchoolCell, useSort } from './dense-table';
import { Grade } from './app-parts';
import { PageFrame } from './page-frame';
import { SchoolName } from './school-logo';
import { useState } from 'react';
import { Check, HandCoins } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as COMM from '../../lib/dynasty/commissioner';
import * as O from '../../lib/dynasty/office';
import * as CAL from '../../lib/dynasty/calendar';
import { Tabs } from './tabs';
import { BallotButton } from './ballot';
import { Section, Segmented, Select, Readout, ReadoutRow, Field, Facts } from './ui';

type Run = (a: E.Action) => Promise<void>;
type Modal = { title: string; body: React.ReactNode } | null;

/** When a treasury entry was booked: its calendar date, or its season alone. */
const bookedOn = (b: { year: number; at?: number; day?: number }) =>
  b.at === undefined ? String(b.year) : CAL.shortDate(CAL.entryDate({ at: b.at, day: b.day }));

/**
 * The treasury ledger for a season: the opening balance, every entry in the order it was booked
 * with the balance after it, and the closing balance, so the treasury can be followed line by line.
 */
function TreasuryBooks({ world: w }: { world: E.World }) {
  const c = COMM.managed(w)!,
    years = [...new Set([w.year, ...(c.office?.books || []).map((b) => b.year)])]
      .sort((a, b) => b - a)
      .slice(0, O.BOOK_SEASONS),
    [year, setYear] = useState(years[0]),
    l = O.ledger(c, year),
    signed = (n: number) => (n < 0 ? '\u2212' : '+') + E.money(Math.abs(n));
  return (
    <Section
      title="Treasury Ledger"
      actions={
        years.length > 1 ? (
          <Segmented
            label="Season"
            value={String(year)}
            onChange={(v) => setYear(Number(v))}
            options={years.map((y) => [String(y), String(y)] as const)}
          />
        ) : undefined
      }
    >
      <div className="table-wrap dense-table">
        {/* fixed order: the ledger in the order entries were booked */}
        <table>
          <thead>
            <tr>
              <th className="col-wide">Date</th>
              <th>Entry</th>
              <th className="num">Amount</th>
              <th className="num">Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr className="subtotal">
              <th className="col-wide" />
              <th scope="row" colSpan={2}>
                Opening Balance
              </th>
              <td className="num">{E.money(l.opening)}</td>
            </tr>
            {l.rows.map((r, i) => (
              <tr key={i}>
                <td className="col-wide">{bookedOn(r)}</td>
                <td className="ledger-line">{r.label}</td>
                <td className={'num ' + (r.amount < 0 ? 'down' : 'up')}>{signed(r.amount)}</td>
                <td className="num">{E.money(r.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th className="col-wide" />
              <th scope="row">{year === w.year ? 'Treasury Now' : 'Closing Balance'}</th>
              <td className={'num ' + (l.income - l.spending < 0 ? 'down' : 'up')}>
                {signed(l.income - l.spending)}
              </td>
              <td className="num">{E.money(l.closing)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Section>
  );
}

/** An option's words in Title Case: every word capitalized but the small joining ones. */
const SMALL_WORDS = new Set(['a', 'an', 'and', 'in', 'of', 'or', 'the']);
const titleCase = (text: string) =>
  text
    .split(' ')
    .map((word, i) =>
      i && SMALL_WORDS.has(word.replace(/\W/g, '')) ? word : word[0].toUpperCase() + word.slice(1),
    )
    .join(' ');

const HEALTH_PARTS: [keyof ReturnType<typeof O.health>['parts'], string, string][] = [
  ['strength', 'Strength', 'Members’ power against conferences of the same level'],
  ['money', 'Money', 'TV money per school against conferences of the same level'],
  ['balance', 'Balance', 'How close the members are to each other'],
  ['mood', 'Member mood', 'How happy the schools are with the conference'],
  ['facilities', 'Facilities', 'Average member facilities'],
];

export function SupportPage({
  world: w,
  run,
  busy,
  readOnly,
  profile,
  setModal,
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
  profile: (n: string) => void;
  setModal: (m: Modal) => void;
}) {
  const c = COMM.managed(w)!,
    o = c.office!,
    h = O.health(w, c),
    rows = O.supportBoard(w),
    canAct = !busy && !readOnly,
    [section, setSection] = useState('members'),
    [cut, setCut] = useState(Math.round(o.cut * 100)),
    [need, setNeed] = useState(Math.round(o.need * 100)),
    revenue: E.Action = { type: 'commRevenue', cut: cut / 100, need: need / 100 },
    // terms being drafted compare with today's; with nothing changed, today's terms compare with
    // no terms at all, so the table always shows what the terms do
    drafted = cut !== Math.round(o.cut * 100) || need !== Math.round(o.need * 100),
    preview = section === 'revenue' ? O.projected(w, c, revenue) : {},
    current =
      section !== 'revenue'
        ? {}
        : drafted
          ? E.contractPayouts(w, c)
          : O.projected(w, c, { type: 'commRevenue', cut: 0, need: 0 }),
    upkeep = O.serviceCost(c),
    held = O.promised(w, c),
    owed = o.loans.reduce((n, l) => n + l.balance, 0),
    board = useSort(rows, {
      name: (r) => r.name,
      mood: (r) => r.mood,
      need: (r) => r.need,
      funds: (r) => r.cash,
      facilities: (r) => r.facilities,
      payout: (r) => r.payout,
      owes: (r) => r.owed || 0,
    }),
    change = (n: string) => (preview[n] ?? 0) - (current[n] ?? 0),
    terms = useSort(
      c.teams.slice().sort((a, b) => change(b) - change(a)),
      {
        name: (n) => n,
        now: (n) => current[n] ?? 0,
        terms: (n) => preview[n] ?? 0,
        change,
      },
    );
  const help = (name: string) =>
    setModal({
      title: 'Help ' + name,
      body: (
        <HelpForm
          world={w}
          school={name}
          disabled={!canAct}
          submit={async (a) => {
            await run(a);
            setModal(null);
          }}
        />
      ),
    });
  return (
    <div className="commissioner-support">
      <PageFrame title={'Support'} />
      <Section title="Overview">
        <Readout>
          <ReadoutRow
            label="Conference health"
            value={h.score}
            note={'Grade ' + E.grade(h.score)}
          />
          <ReadoutRow
            label="Last season"
            value={o.health.length > 0 ? o.health[o.health.length - 1].score : '—'}
            note={o.health.length > 0 ? undefined : 'Scored after each season'}
          />
          <ReadoutRow
            label="Treasury"
            value={E.money(c.treasury || 0)}
            note={owed ? E.money(owed) + ' out on loans' : 'No loans out'}
          />
          {held > 0 && (
            <ReadoutRow label="Promised" value={E.money(held)} note="Held for open offers" />
          )}
          <ReadoutRow
            label="Office share"
            value={E.money(O.officeShare(c))}
            note={<>{`${Math.round(o.cut * 100)}% of the TV pool each year`}</>}
          />
          <ReadoutRow
            label="Shared services"
            value={E.money(upkeep)}
            note="Paid after each season"
          />
          <ReadoutRow label="Services running" value={o.services.length} />
        </Readout>
      </Section>
      <TreasuryBooks world={w} />
      <Section title="Health">
        <Readout
          items={HEALTH_PARTS.map(([key, label, detail]) => ({
            label,
            value: (
              <>
                <Grade letter={E.grade(h.parts[key])} />
                {` ${h.parts[key]}`}
              </>
            ),
            note: detail,
          }))}
        />
      </Section>
      <Tabs
        label="Support sections"
        value={section}
        onChange={setSection}
        items={[
          ['members', 'Members in need'],
          ['services', 'Shared services'],
          ['revenue', 'Revenue sharing'],
          ['history', 'Support given'],
        ]}
      />
      {section === 'members' && (
        <section className="panel">
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {board.head('School', 'name')}
                  {board.head('Mood', 'mood')}
                  {board.head('Need', 'need', 'num')}
                  {board.head('Funds', 'funds', 'num')}
                  {board.head('Facilities', 'facilities', 'col-wide')}
                  {board.head('TV payout', 'payout', 'num col-wide')}
                  {board.head('Owes', 'owes', 'num col-wide')}
                  <th />
                </tr>
              </thead>
              <tbody>
                {board.rows.map((r) => (
                  <tr key={r.name}>
                    <td>
                      <button className="name-link" onClick={() => profile(r.name)}>
                        <SchoolCell name={r.name} />
                      </button>
                    </td>
                    <td>{`${r.moodLabel} · ${Math.round(r.mood)}`}</td>
                    <td className="num">{r.need}</td>
                    <td className="num">{E.money(r.cash)}</td>
                    <td className="col-wide">
                      <Grade letter={E.grade(r.facilities)} />
                      {r.project ? ' Building' : ''}
                    </td>
                    <td className="num col-wide">{E.money(r.payout)}</td>
                    <td className="num col-wide">{r.owed ? E.money(r.owed) : '—'}</td>
                    <td className="row-actions">
                      <button className="small" disabled={!canAct} onClick={() => help(r.name)}>
                        <HandCoins size={15} /> Help
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {section === 'services' && (
        <section className="panel">
          <ul className="service-list">
            {O.SERVICES.map((s) => {
              const on = o.services.includes(s.key),
                cost = O.serviceCost(c, s.key);
              return (
                <li key={s.key}>
                  <div>
                    <b>
                      {`${s.label} `}
                      {on && <Check size={14} aria-label="running" />}
                    </b>
                    <small>{s.detail}</small>
                    <small>{`${E.money(cost)} a year`}</small>
                  </div>
                  <BallotButton
                    world={w}
                    action={{ type: 'commService', key: s.key, on: !on }}
                    label={on ? 'Stop' : 'Start'}
                    kind="secondary"
                    disabled={!canAct || (!on && O.room(w, c) < cost)}
                    onClick={() => run({ type: 'commService', key: s.key, on: !on })}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {section === 'revenue' && (
        <Section
          title="Revenue Terms"
          actions={
            <BallotButton
              world={w}
              action={revenue}
              label="Save Revenue Terms"
              disabled={!canAct || !drafted}
              onClick={() => run(revenue)}
            />
          }
        >
          <div className="field-row">
            <Field label="Office share of the TV pool (0–10%)">
              <input
                type="number"
                min={0}
                max={10}
                value={cut}
                onChange={(e) => setCut(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
              />
            </Field>
            <Field label="Need sharing (0–25%)">
              <input
                type="number"
                min={0}
                max={25}
                value={need}
                onChange={(e) => setNeed(Math.max(0, Math.min(25, Number(e.target.value) || 0)))}
              />
            </Field>
          </div>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {terms.head('School', 'name')}
                  {terms.head(drafted ? 'Now' : 'Without Terms', 'now', 'num')}
                  {terms.head(drafted ? 'With These Terms' : 'With Terms', 'terms', 'num')}
                  {terms.head('Change', 'change', 'num')}
                </tr>
              </thead>
              <tbody>
                {terms.rows.map((n) => {
                  const delta = change(n);
                  return (
                    <tr key={n}>
                      <td>
                        <SchoolCell name={n} />
                      </td>
                      <td className="num">{E.money(current[n] ?? 0)}</td>
                      <td className="num">{E.money(preview[n] ?? 0)}</td>
                      <td className={'num' + (delta > 0 ? ' up' : delta < 0 ? ' down' : '')}>
                        {`${delta > 0 ? '+' : delta < 0 ? '−' : ''}${E.money(Math.abs(delta))}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      {section === 'history' && (
        <section className="panel">
          {!o.support.length && <div className="empty-state">No support given yet.</div>}
          <ul className="plain-list">
            {o.support.slice(0, 40).map((g, i) => (
              <li key={i}>
                <span>{`${g.year} · ${g.school}`}</span>
                <span>
                  {`${g.kind === 'lobby' ? 'Courted' : g.kind === 'loan' ? 'Loan' : g.kind + ' grant'} · ${E.money(g.amount)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function HelpForm({
  world: w,
  school,
  disabled,
  submit,
}: {
  world: E.World;
  school: string;
  disabled: boolean;
  submit: (a: E.Action) => Promise<void>;
}) {
  const c = COMM.managed(w)!,
    o = c.office!,
    s = E.schoolOf(w, school),
    treasury = O.room(w, c),
    held = O.promised(w, c),
    owed = o.loans.filter((l) => l.school === school).reduce((n, l) => n + l.balance, 0),
    [kind, setKind] = useState<'grant' | 'loan' | 'court'>('grant'),
    [purpose, setPurpose] = useState('facilities'),
    [amount, setAmount] = useState(1),
    action: E.Action =
      kind === 'grant'
        ? { type: 'commGrant', school, kind: purpose, amount: Math.round(amount * 1000000) }
        : kind === 'loan'
          ? { type: 'commLoan', school, amount: Math.round(amount * 1000000) }
          : { type: 'commLobby', school },
    room = O.grantRoom(w, school),
    recruiting = kind === 'grant' && purpose === 'recruiting',
    asked = Math.round(amount * 1000000),
    cost = kind === 'court' ? O.LOBBY_COST : recruiting ? Math.min(asked, room) : asked;
  return (
    <div className="help-form">
      <Readout>
        <ReadoutRow
          label={<SchoolName name={school} />}
          value={O.moodLabel(O.mood(c, school))}
          note={'Mood ' + Math.round(O.mood(c, school))}
        />
        <ReadoutRow label="School funds" value={E.money(s.cash)} />
        <ReadoutRow
          label="Facilities"
          value={E.grade(s.attributes.facilities)}
          note={s.project ? 'Project under way' : undefined}
        />
        <ReadoutRow label="Conference treasury" value={E.money(c.treasury || 0)} />
        {held > 0 && (
          <ReadoutRow
            label="Free to spend"
            value={E.money(Math.max(0, treasury))}
            note={E.money(held) + ' held for open offers'}
          />
        )}
      </Readout>
      <Tabs
        level={2}
        label="Kind of help"
        value={kind}
        onChange={setKind}
        items={[
          ['grant', 'Grant'],
          ['loan', 'Loan'],
          ['court', 'Court'],
        ]}
      />
      {kind === 'grant' && (
        <label>
          Pays for
          <Select value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            <option value="facilities">
              Facilities: starts a training project when it covers one
            </option>
            <option value="recruiting">{`Recruiting: added to the player budget, up to the cap (${E.money(room)} left)`}</option>
            <option value="operations">Operations: added to school funds</option>
          </Select>
        </label>
      )}
      {kind !== 'court' && (
        <label>
          Amount ($M)
          <input
            type="number"
            min={kind === 'grant' ? 0.25 : 0.5}
            step={0.25}
            value={amount}
            onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>
      )}
      <p className="fine-print">
        {recruiting && room < 250000
          ? `${school}’s player budget is already at the revenue-sharing cap. A recruiting grant can’t add to it.`
          : recruiting && asked > room
            ? `Only ${E.money(room)} fits under ${school}’s revenue-sharing cap, so the grant is ${E.money(room)}.`
            : kind === 'grant'
              ? 'A gift: the school’s mood rises with the size of the grant.'
              : kind === 'loan'
                ? `Repaid in equal parts after each of the next ${O.LOAN_YEARS} seasons. Up to ${E.money(O.LOAN_LIMIT)} outstanding per school${owed ? '; ' + school + ' owes ' + E.money(owed) : ''}.`
                : `Dinners, visits and attention for ${E.money(O.LOBBY_COST)}. Once per school each season.`}
      </p>
      <BallotButton
        world={w}
        action={action}
        label={
          (kind === 'grant' ? 'Give Grant' : kind === 'loan' ? 'Make Loan' : 'Court ' + school) +
          ' · ' +
          E.money(cost)
        }
        disabled={
          disabled ||
          cost > treasury ||
          (recruiting && room < 250000) ||
          (kind === 'court' && o.courted.includes(school))
        }
        onClick={() => submit(action)}
      />
    </div>
  );
}

/** The conference rulebook: title game rules, which decisions go to a vote, and past votes. */
export function Rulebook({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const c = COMM.managed(w)!,
    o = c.office!,
    [format, setFormat] = useState<O.TitleFormat>(o.title),
    [site, setSite] = useState<O.TitleSite>(o.site),
    title: E.Action = { type: 'commTitle', format, site };
  return (
    <>
      <Section
        title="Championship Game"
        actions={
          <BallotButton
            world={w}
            action={title}
            label="Save Title Game Rules"
            disabled={disabled || (format === o.title && site === o.site)}
            onClick={() => run(title)}
          />
        }
      >
        <div className="field-row">
          <Field label="Who Plays">
            <Select value={format} onChange={(e) => setFormat(e.target.value as O.TitleFormat)}>
              {(Object.keys(O.TITLE_LABELS) as O.TitleFormat[]).map((k) => (
                <option key={k} value={k} disabled={k === 'groups' && c.groups?.length !== 2}>
                  {titleCase(O.TITLE_LABELS[k])}
                </option>
              ))}
            </Select>
          </Field>
          {/* a site only for a game: with no title game there is nothing to place */}
          {format !== 'none' && (
            <Field label="Where">
              <Select value={site} onChange={(e) => setSite(e.target.value as O.TitleSite)}>
                <option value="neutral">Neutral Site</option>
                <option value="host">Higher Seed Hosts</option>
              </Select>
            </Field>
          )}
        </div>
      </Section>
      <section className="panel">
        <h2>Who decides</h2>
        <ul className="service-list">
          {O.AREAS.map((a) => (
            <li key={a.key}>
              <div>
                <b>{a.label}</b>
                <small>{a.detail}</small>
                <Facts
                  items={[
                    { label: 'Decides', value: o.votes[a.key] ? 'Members' : 'You' },
                    {
                      label: 'To Pass',
                      value:
                        a.threshold > 0.7
                          ? 'Three Quarters'
                          : a.threshold > 0.6
                            ? 'Two Thirds'
                            : 'Majority',
                    },
                  ]}
                />
              </div>
              {o.votes[a.key] ? (
                <BallotButton
                  world={w}
                  action={{ type: 'commVotes', area: a.key, vote: false }}
                  label="I Decide"
                  kind="secondary"
                  disabled={disabled}
                  onClick={() => run({ type: 'commVotes', area: a.key, vote: false })}
                />
              ) : (
                <button
                  disabled={disabled}
                  onClick={() => run({ type: 'commVotes', area: a.key, vote: true })}
                >
                  Give Members the Vote
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="panel">
        <h2>Recent decisions</h2>
        {!o.ballots.length && <div className="empty-state">No decisions on the books yet.</div>}
        <ul className="plain-list">
          {o.ballots.slice(0, 20).map((b) => (
            <li key={b.id}>
              <span>{`${b.year} · ${b.title}`}</span>
              <span>
                {`${b.vote ? (b.passed ? 'Passed ' : 'Failed ') : 'Decided by you · '}${b.yes.length}–${b.no.length}`}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
