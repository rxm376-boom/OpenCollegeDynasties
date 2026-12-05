'use client';
// Program screens: the coach and the carousel, money against plan, the NIL split, the arena and
// practice facility, promises, news, retention pitches, summer events and showcase visits.
import { CalendarDays, MapPin } from 'lucide-react';
import { PanelActions, Sheet } from '../overlay';
import { SportIcon } from '../sport-icon';
import { ContractCell, useSort } from '../dense-table';
import { SchoolList } from '../school-logo';
import { useState } from 'react';
import * as CAL from '../../../lib/dynasty/calendar';
import * as E from '../../../lib/dynasty/engine';
import type { HPlayer, HRecruit, HSportState } from '../../../lib/dynasty/hoops/types';
import * as V from '../../../lib/dynasty/hoops/view';
import * as SE from '../../../lib/dynasty/hoops/season';
import * as PRO from '../../../lib/dynasty/hoops/program';
import * as HOA from '../../../lib/dynasty/hoops/actions';
import * as RC from '../../../lib/dynasty/hoops/recruiting';
import * as TREE from '../../../lib/dynasty/hoops/tree';
import { hoopsSports, onFootballBudget } from '../../../lib/dynasty/hoops';
import { heightLabel } from '../../../lib/dynasty/hoops/players';
import { AbilityGrade, HoopsPortrait, type HoopsProps } from './common';
import { SchoolField } from '../school-picker';
import { SchedulePayments } from '../schedule-payments';
import { ProjectFunding } from '../treasury';
import { VenueBoard } from '../venue-board';
import {
  Field,
  Pips,
  RecruitFilters,
  Toggle,
  Readout,
  ReadoutRow,
  Facts,
  Stepper,
  SectionHeading,
  Section,
} from '../ui';
import { ListDetail } from '../list-detail';
import { hoopsStates } from './recruit';
import * as T from '../../../lib/dynasty/hoops/types';
import * as PHY from '../../../lib/dynasty/physique';

const usd = PRO.money;
const signed = (n: number) => (n >= 0 ? '+' : '−') + usd(Math.abs(n));
const pctLabel = (x: number) => Math.round(x * 100) + '%';

// ---- School: basketball's money, fans and buildings ---------------------------------------------
/**
 * Basketball's part of a School tab, beside football's: Finances (books against plan and the NIL
 * collective), Fan support (fans and tickets) and Facilities (arena and practice facility).
 */
export function HoopsSchoolPart({
  part,
  ...rest
}: Omit<HoopsProps, 'sport'> & { part: 'finances' | 'fans' | 'facilities' }) {
  const s = rest.world.hoops?.mbb,
    user = HOA.actor(rest.world);
  if (!s?.programs[user]) return null;
  const p = { ...rest, sport: 'mbb' as const, s, user };
  return part === 'fans' ? (
    <FansPanel {...p} />
  ) : part === 'facilities' ? (
    <Facilities {...p} />
  ) : (
    <>
      <MoneyPanel {...p} />
      <SchedulePayments world={p.world} sport="mbb" school={p.user} />
      <NilSplit {...p} />
    </>
  );
}

function MoneyPanel(p: HoopsProps & { s: HSportState; user: string }) {
  const prog = p.s.programs[p.user],
    { rows, head } = useSort(prog.money || [], {
      year: (m) => m.year,
      rev: (m) => m.rev,
      units: (m) => m.units,
      tv: (m) => m.tv,
      exp: (m) => m.exp,
      pay: (m) => m.pay,
      delta: (m) => m.delta,
    });
  if (!rows.length) return null;
  return (
    <section className="panel">
      <div className="section-heading">
        <h3>Books against plan</h3>
      </div>
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('Season', 'year')}
              {head('Revenue', 'rev', 'num')}
              {head('Units', 'units', 'num col-wide')}
              {head('TV', 'tv', 'num col-wide')}
              {head('Costs', 'exp', 'num')}
              {head('NIL paid', 'pay', 'num col-wide')}
              {head('Vs. plan', 'delta', 'num')}
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.year}>
                <td>{V.seasonLabel(m.year)}</td>
                <td className="num">{usd(m.rev)}</td>
                <td className="num col-wide">{usd(m.units)}</td>
                <td className="num col-wide">{usd(m.tv)}</td>
                <td className="num">{usd(m.exp)}</td>
                <td className="num col-wide">{usd(m.pay)}</td>
                <td className={'num ' + (m.delta >= 0 ? 'up' : 'down')}>{signed(m.delta)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function NilSplit(p: HoopsProps & { s: HSportState; user: string }) {
  const w = p.world,
    h = w.hoops!,
    sports = hoopsSports(w),
    football = onFootballBudget(w, p.user),
    fb = football ? E.schoolOf(w, p.user) : null,
    st = PRO.schoolState(h, p.user, football),
    // amounts in millions, as every other money figure reads ("18.49" is $18.49M)
    millions = (n: number) => String(Math.round(n / 10000) / 100),
    start = (() => {
      const out: Record<string, string> = {};
      if (fb) out.football = millions(fb.nil);
      for (const sp of sports) out[sp] = millions(h[sp]!.programs[p.user]?.nil || 0);
      return out;
    })(),
    [amounts, setAmounts] = useState<Record<string, string>>(start),
    locked = p.busy || p.readOnly,
    rows: [string, string][] = [
      ...(fb ? ([['football', 'Football']] as [string, string][]) : []),
      ...sports.map((sp) => [sp, V.sportTitle(sp)] as [string, string]),
    ];
  return (
    <section className="panel">
      <div className="section-heading">
        <h3>NIL collective</h3>
        <div className="section-heading-actions">
          <button
            className="primary"
            disabled={locked}
            onClick={() =>
              p.run({
                type: 'hoopsNil',
                // only budgets the player changed: an untouched one keeps its exact amount
                amounts: Object.fromEntries(
                  Object.entries(amounts)
                    .filter(([k, v]) => v !== start[k])
                    .map(([k, v]) => [k, Math.round((Number(v) || 0) * 1000000)]),
                ),
              })
            }
          >
            Save NIL Budgets
          </button>
        </div>
      </div>
      <p className="fine-print">
        {football
          ? `${E.HOOPS_SCHOOL_SHARE}% counts toward the ${usd(E.revenueShareCap(p.world))} revenue-sharing cap.`
          : `Paid from department cash (${usd(st.cash ?? 0)}).`}
      </p>
      {rows.map(([key, label]) => (
        <label key={key} className="hoops-money-field">
          <span className="named-sport">
            <SportIcon sport={key as CAL.Sport} size={16} />
            {label}
          </span>
          <span className="hoops-money-input">
            <span aria-hidden="true">$</span>
            <input
              inputMode="decimal"
              aria-label={label + ' NIL in millions'}
              value={amounts[key] ?? ''}
              disabled={locked}
              onChange={(e) =>
                setAmounts({ ...amounts, [key]: e.target.value.replace(/[^0-9.]/g, '') })
              }
            />
            <span aria-hidden="true">M</span>
          </span>
        </label>
      ))}
    </section>
  );
}

function Facilities(p: HoopsProps & { s: HSportState; user: string }) {
  const w = p.world,
    football = onFootballBudget(w, p.user),
    st = PRO.schoolState(w.hoops!, p.user, football),
    cash = football ? E.schoolOf(w, p.user).cash : (st.cash ?? 0),
    practice = PRO.projectQuote(st, 'practice'),
    strength = PRO.projectQuote(st, 'strength'),
    level = st.practice ?? 0,
    muscle = st.strength ?? 0,
    locked = p.busy || p.readOnly || !!st.project,
    // On the school budget, projects can use a donor campaign or a loan like football ones.
    start = (kind: 'practice' | 'strength') =>
      football
        ? p.setModal({
            title: 'Approve ' + E.arenaProject(w, kind).label.toLowerCase() + '?',
            body: (
              <ProjectFunding
                world={w}
                project={{ type: 'hoopsProject', kind }}
                run={p.run}
                close={() => p.setModal(null)}
              />
            ),
          })
        : p.run({ type: 'hoopsProject', kind });
  return (
    <>
      <VenueBoard
        world={w}
        sport="basketball"
        school={p.user}
        run={p.run}
        readOnly={p.readOnly}
        busy={p.busy}
      />
      <section className="panel">
        <div className="section-heading">
          <h3>Practice facility</h3>
        </div>
        <p className="fine-print">
          {`${football ? 'Paid from the school’s cash' : 'Paid from department cash'}: ${usd(cash)}.`}
        </p>
        <ul className="hoops-plain">
          <li>
            {'Practice facility '}
            <Pips value={level} max={3} />{' '}
            <small>
              {st.project?.kind === 'practice'
                ? `Next level opens in ${V.seasonLabel(st.project.finish)}`
                : `+${PRO.practiceBonus(w.hoops, p.user)} player development`}
            </small>
          </li>
          {!football && (
            <li>
              {'Strength and nutrition '}
              <Pips value={muscle} max={3} />{' '}
              <small>
                {st.project?.kind === 'strength'
                  ? `Next level opens in ${V.seasonLabel(st.project.finish)}`
                  : `+${muscle * PHY.STRENGTH_GAIN} lb of muscle a year`}
              </small>
            </li>
          )}
        </ul>
        <div className="action-row">
          {level < 3 && (
            <button
              disabled={locked || (!football && cash < practice.cost)}
              onClick={() => start('practice')}
            >
              {`Upgrade practice facility · ${usd(practice.cost)}`}
            </button>
          )}
          {!football && muscle < 3 && (
            <button disabled={locked || cash < strength.cost} onClick={() => start('strength')}>
              {`Upgrade strength and nutrition · ${usd(strength.cost)}`}
            </button>
          )}
        </div>
        {football ? null : st.ledger?.length ? (
          <>
            <h3 className="section-title">Department ledger</h3>
            <ul className="hoops-plain">
              {st.ledger.slice(0, 8).map((x, i) => (
                <li key={i}>
                  {`${x.label} `}
                  <small className={x.amount >= 0 ? 'positive' : 'loss'}>
                    {`${V.seasonLabel(x.year)} · ${signed(x.amount)}`}
                  </small>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </>
  );
}

// ---- Retention ----------------------------------------------------------------------------------
export function RetentionPanel(
  p: HoopsProps & { s: HSportState; user: string; roster: HPlayer[] },
) {
  const { s, user } = p,
    risk = s.risk || {},
    prog = s.programs[user],
    kept = (prog.promises || []).reduce((n, x) => n + x.kept, 0),
    broken = (prog.promises || []).reduce((n, x) => n + x.broken, 0),
    [id, setId] = useState<string | null>(null),
    { rows: list, head } = useSort(
      p.roster.filter((x) => risk[x.id]).sort((a, b) => risk[b.id][0] - risk[a.id][0]),
      {
        name: (x) => x.name,
        pos: (x) => x.pos,
        year: (x) => x.year,
        ability: (x) => x.ovr,
        salary: (x) => (x.sal && x.end > s.year ? x.sal : 0),
        portal: (x) => risk[x.id][0],
        draft: (x) => risk[x.id][1],
      },
    ),
    picked = list.find((x) => x.id === id);
  if (!s.risk)
    return (
      <div className="empty-state">
        After the season, players weigh the portal and the draft. You can pitch them here before
        they decide.
      </div>
    );
  return (
    <>
      <Section title="Retention">
        <Readout>
          <ReadoutRow label="Might leave" value={list.length} />
          <ReadoutRow label="Pitches made" value={list.filter((x) => x.retain).length} />
          <ReadoutRow
            label="Promises kept"
            value={kept + '/' + (kept + broken)}
            note={
              broken
                ? `recruits discount you ${pctLabel(PRO.trustPenalty(prog, s.year))}`
                : undefined
            }
          />
          <ReadoutRow
            label="NIL left for next season"
            value={usd(
              Math.max(0, prog.nil - RC.payroll(s, user, p.roster) - PRO.pledged(s, user)),
            )}
          />
        </Readout>
      </Section>
      <ListDetail
        title={picked?.name ?? ''}
        close={() => setId(null)}
        empty={<p>No player picked</p>}
        detail={
          picked && <RetainDetail key={picked.id} {...p} pl={picked} risk={risk[picked.id]} />
        }
        list={
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {head('Player', 'name')}
                  {head('Pos', 'pos')}
                  {head('Class', 'year')}
                  {head('Ability', 'ability', 'num')}
                  {head('Contract', 'salary', 'num col-wide')}
                  {head('Portal', 'portal', 'num')}
                  {head('Draft', 'draft', 'num col-wide')}
                </tr>
              </thead>
              <tbody>
                {list.map((pl) => (
                  <tr
                    key={pl.id}
                    className={
                      'pickable' + (pl.id === id ? ' picked' : '') + (pl.retain ? ' own-row' : '')
                    }
                    onClick={() => setId(pl.id)}
                  >
                    <td>
                      <button
                        className="name-link"
                        aria-pressed={pl.id === id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setId(pl.id);
                        }}
                      >
                        {pl.name}
                      </button>
                    </td>
                    <td>{pl.pos}</td>
                    <td>{V.classLabel(pl)}</td>
                    <td className="num">
                      <AbilityGrade n={pl.ovr} />
                    </td>
                    <ContractCell
                      amount={pl.sal && pl.end > s.year ? pl.sal : 0}
                      years={pl.end - s.year}
                    />
                    <td className="num">{pctLabel(risk[pl.id][0])}</td>
                    <td className="num col-wide">
                      {risk[pl.id][1] ? pctLabel(risk[pl.id][1]) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        }
      />
    </>
  );
}
/** One player who might leave: his chances, and the NIL or promise that could keep him. */
function RetainDetail(p: HoopsProps & { s: HSportState; pl: HPlayer; risk: [number, number] }) {
  const { pl, s } = p,
    value = PRO.playerValue(s.sport, pl),
    [amount, setAmount] = useState(
      String(Math.round((pl.retain?.amount ?? E.suggestedRaise(pl.sal, value)) / 1000)),
    ),
    [promise, setPromise] = useState(!!pl.retain?.promise),
    locked = p.busy || p.readOnly,
    after = PRO.retainFactor(s.sport, pl, TREE.retainBoost(p.world.hoops, pl.school));
  return (
    <div className="portal-detail">
      <Readout>
        <ReadoutRow
          label="Chance to transfer"
          value={pctLabel(p.risk[0])}
          note={pl.retain ? 'With your pitch: ' + pctLabel(p.risk[0] * after[0]) : undefined}
        />
        <ReadoutRow
          label="Chance to turn pro"
          value={p.risk[1] ? pctLabel(p.risk[1]) : '—'}
          note={
            pl.retain && p.risk[1]
              ? 'With your pitch: ' + pctLabel(p.risk[1] * after[1])
              : undefined
          }
        />
        <ReadoutRow label="Ability" value={<AbilityGrade n={pl.ovr} />} />
      </Readout>
      <div className="hoops-offer">
        <Field label="Raise per Year">
          <span className="hoops-money-input">
            <span aria-hidden="true">$</span>
            <input
              inputMode="numeric"
              value={amount}
              disabled={locked}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))}
            />
            <span aria-hidden="true">K</span>
          </span>
        </Field>
        <Toggle
          label="Promise a starting role"
          checked={promise}
          disabled={locked}
          onChange={setPromise}
        />
      </div>
      <PanelActions>
        <button
          className="primary"
          disabled={locked}
          onClick={() =>
            p.run({
              type: 'hoopsRetain',
              sport: p.sport,
              id: pl.id,
              amount: Number(amount || 0) * 1000,
              promise,
            })
          }
        >
          {pl.retain ? 'Update Pitch' : 'Make Pitch'}
        </button>
      </PanelActions>
    </div>
  );
}

/** Fan memory, home attendance and the season ticket price. */
function FansPanel(p: HoopsProps & { s: HSportState; user: string }) {
  const { s, user } = p,
    prog = s.programs[user],
    [price, setPrice] = useState(prog.ticket ?? 1),
    gate = PRO.homeGate(p.world.hoops, s, user),
    arena = PRO.arenaOf(p.world.hoops, user),
    scores = prog.fanScores || [],
    locked = p.busy || p.readOnly;
  return (
    <section className="panel">
      <SectionHeading title="Basketball fans and tickets" />
      <Readout>
        <ReadoutRow label="Fan support" value={prog.fans} />
        {scores.length > 0 && (
          <ReadoutRow
            label="Last season against expectations"
            value={(scores[0] > 0 ? '+' : '') + scores[0].toFixed(1)}
          />
        )}
        <ReadoutRow label="Prestige" value={Math.round(prog.prestige)} />
        <ReadoutRow label="Tradition" value={Math.round(prog.tradition)} />
        <ReadoutRow
          label="Home attendance"
          value={gate.games ? gate.avg.toLocaleString() : '—'}
          note={
            <>
              {gate.games
                ? `${Math.round(gate.share * 100)}% of ${arena.toLocaleString()} seats`
                : `${arena.toLocaleString()} seats`}
            </>
          }
        />
        <ReadoutRow
          label="Expected turnout"
          value={<>{`${Math.round(PRO.turnout({ ...prog, ticket: price }, 50, false) * 100)}%`}</>}
          note="for an average opponent"
        />
      </Readout>
      <div className="hoops-field">
        <span>Season Ticket Price</span>
        <div className="action-row">
          <Stepper
            label="Season ticket price"
            value={price}
            min={0.7}
            max={1.4}
            step={0.05}
            text={Math.round(price * 100) + '% of usual'}
            disabled={locked}
            onChange={setPrice}
          />
          <button
            className="primary"
            disabled={locked || price === (prog.ticket ?? 1)}
            onClick={() => p.run({ type: 'hoopsTicket', sport: p.sport, price })}
          >
            Set Ticket Price
          </button>
        </div>
      </div>
    </section>
  );
}

// ---- Recruiting: summer events and the showcase -------------------------------------------------
export function SummerPlanner(p: HoopsProps & { s: HSportState; user: string }) {
  const { s, user } = p,
    key = SE.currentEvent(s).key,
    eventsOpen = key === 'summer' || key === 'evaluation',
    window = PRO.visitWindow(s),
    [sheet, setSheet] = useState<'visits' | 'regions' | null>(null),
    visitTitle = window === 'winter' ? 'Winter official visits' : 'Season-opening visits',
    [regions, setRegions] = useState<string[]>(s.events?.[user] ?? [PRO.homeRegion(user)]),
    invited = new Set(s.visits?.[user] || []),
    visitLimit = PRO.visitLimit(s, user, p.world.hoops),
    locked = p.busy || p.readOnly,
    [pos, setPos] = useState(''),
    [home, setHome] = useState('');
  if (!window) return null;
  // any prospect still deciding can visit, as in football; the ones invited lead the list
  const invitable = sheet === 'visits' ? s.recruits.filter((x) => x.status === 'open') : [],
    candidates = invitable
      .filter((x) => (!pos || x.pos === pos) && (!home || (x.intl ? 'intl' : x.state) === home))
      .sort((a, b) => Number(invited.has(b.id)) - Number(invited.has(a.id)) || b.rating - a.rating)
      .slice(0, 24);
  const toggleVisit = (x: HRecruit) => {
    const next = invited.has(x.id)
      ? [...invited].filter((id) => id !== x.id)
      : [...invited, x.id].slice(0, visitLimit);
    p.run({ type: 'hoopsVisits', sport: p.sport, ids: next });
  };
  return (
    <>
      <div className="panel recruit-window-item">
        <CalendarDays aria-hidden className="recruit-window-icon" />
        <div className="recruit-window-title">
          <h3>{visitTitle}</h3>
          <small>{`${invited.size} of ${visitLimit} invited`}</small>
        </div>
        <button className="small" aria-haspopup="dialog" onClick={() => setSheet('visits')}>
          Manage invites
        </button>
      </div>
      {eventsOpen && (
        <div className="panel recruit-window-item">
          <MapPin aria-hidden className="recruit-window-icon" />
          <div className="recruit-window-title">
            <h3>Summer evaluation</h3>
            <small>{`${s.events?.[user]?.length ?? 1} of ${PRO.EVENT_LIMIT} regions`}</small>
          </div>
          <button
            className="small"
            aria-haspopup="dialog"
            onClick={() => {
              setRegions(s.events?.[user] ?? [PRO.homeRegion(user)]);
              setSheet('regions');
            }}
          >
            Staff regions
          </button>
        </div>
      )}
      {eventsOpen && sheet === 'regions' && (
        <Sheet
          title="Summer evaluation events"
          close={() => setSheet(null)}
          actions={
            <button
              className="primary"
              disabled={locked}
              onClick={async () => {
                await p.run({ type: 'hoopsEvents', sport: p.sport, regions });
                setSheet(null);
              }}
            >
              Send the staff
            </button>
          }
        >
          <p className="fine-print">{`Up to ${PRO.EVENT_LIMIT} regions`}</p>
          <div className="hoops-chips" role="group" aria-label="Regions">
            {PRO.REGIONS.map((r) => {
              const on = regions.includes(r);
              return (
                <button
                  key={r}
                  aria-pressed={on}
                  className={on ? 'selected' : ''}
                  disabled={locked || (!on && regions.length >= PRO.EVENT_LIMIT)}
                  onClick={() => setRegions(on ? regions.filter((x) => x !== r) : [...regions, r])}
                >
                  {`${r}${r === PRO.homeRegion(user) ? ' (home)' : ''}`}
                </button>
              );
            })}
          </div>
        </Sheet>
      )}
      {sheet === 'visits' && (
        <Sheet
          title={visitTitle}
          close={() => setSheet(null)}
          headerEnd={
            <span className="fine-print">{`${invited.size} of ${visitLimit} invited`}</span>
          }
        >
          {invitable.length > 0 && (
            <div className="field-row recruit-filter-row">
              <RecruitFilters
                positions={T.POSITIONS}
                states={hoopsStates(invitable)}
                position={pos}
                state={home}
                onPosition={setPos}
                onState={setHome}
              />
            </div>
          )}
          {candidates.length ? (
            <ul className="hoops-plain hoops-visits">
              {candidates.map((x) => (
                <li key={x.id}>
                  <span className="hoops-player">
                    <HoopsPortrait p={x} />
                    <span>
                      {`${x.name} `}
                      <Facts
                        items={['★'.repeat(x.stars), x.pos, heightLabel(x.ht), x.intl || x.state]}
                      />
                    </span>
                  </span>
                  <button
                    aria-pressed={invited.has(x.id)}
                    className={invited.has(x.id) ? 'selected' : ''}
                    disabled={locked || (!invited.has(x.id) && invited.size >= visitLimit)}
                    onClick={() => toggleVisit(x)}
                  >
                    {invited.has(x.id) ? 'Invited' : 'Invite'}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-state">No matching prospects.</p>
          )}
        </Sheet>
      )}
    </>
  );
}

/** Scouted prospects show true ratings; others only their public stars and composite. */
export function scoutedRating(s: HSportState, user: string, x: HRecruit) {
  return PRO.scouted(s, user, x) ? (
    <>
      <AbilityGrade n={x.ovr} /> <AbilityGrade n={x.pot} label="Potential" />
    </>
  ) : (
    '—'
  );
}

// ---- Commissioner: TV windows, unit sharing, invitations ----------------------------------------
export function ConferenceMoney(p: HoopsProps & { s: HSportState }) {
  const c = HOA.linkedConference(p.world, p.s)!,
    [tv, setTv] = useState(PRO.tvOf(c)),
    [keep, setKeep] = useState(String(c.unitKeep ?? 0)),
    [school, setSchool] = useState(''),
    locked = p.busy || p.readOnly,
    others = p.s.conferences
      .filter((x) => x !== c)
      .flatMap((x) =>
        x.teams.map((t) => ({ t, conf: x.short, prestige: p.s.programs[t].prestige })),
      )
      .filter((x) => !c.joining?.includes(x.t))
      .sort((a, b) => b.prestige - a.prestige);
  return (
    <section className="panel">
      <div className="section-heading">
        <h3>Money and membership</h3>
        <div className="section-heading-actions">
          <button
            className="primary"
            disabled={locked}
            onClick={() =>
              p.run({ type: 'hoopsConference', sport: p.sport, tv, unitKeep: Number(keep) })
            }
          >
            Save Money Rules
          </button>
        </div>
      </div>
      <div className="hoops-field">
        <span>National TV Windows a Week</span>
        <Stepper
          label="National TV windows a week"
          value={tv}
          min={0}
          max={3}
          disabled={locked}
          onChange={setTv}
        />
      </div>
      <p className="fine-print">{`Usual: ${PRO.defaultTv(c)}`}</p>
      <p className="hoops-field-label">Tournament units</p>
      <div className="hoops-chips" role="group" aria-label="Tournament unit sharing">
        {(
          [
            ['0', 'Split equally'],
            ['0.25', 'Earner keeps 25%'],
            ['0.5', 'Earner keeps 50%'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            aria-pressed={keep === v}
            className={keep === v ? 'selected' : ''}
            disabled={locked}
            onClick={() => setKeep(v)}
          >
            {label}
          </button>
        ))}
      </div>
      <h3 className="section-title">Invite a school</h3>
      <Readout>
        <ReadoutRow label="Most members" value={18} />
        {!!c.joining?.length && (
          <ReadoutRow
            label="Joining next season"
            value={<SchoolList names={c.joining} size={16} />}
          />
        )}
      </Readout>
      <div className="action-row">
        <SchoolField
          label="School to invite"
          placeholder="Choose a school"
          value={school}
          disabled={locked}
          onChange={setSchool}
          schools={others.map((x) => x.t)}
          detail={(n) => others.find((x) => x.t === n)?.conf}
        />
        <button
          disabled={locked || !school}
          onClick={() => p.run({ type: 'hoopsInvite', sport: p.sport, school })}
        >
          Send invitation
        </button>
      </div>
    </section>
  );
}
