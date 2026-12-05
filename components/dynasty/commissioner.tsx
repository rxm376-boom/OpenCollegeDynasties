'use client';
// Commissioner mode screens: the league office, members and expansion, and the conference's
// rules and TV agreement. The national view reuses the World page.
import { SchoolCell, useSort } from './dense-table';
import { Grade } from './app-parts';
import { PageFrame } from './page-frame';
import { SchoolLogo, SchoolName } from './school-logo';
import { SchoolField } from './school-picker';
import { useState } from 'react';
import { ArrowRight, Landmark, Plus, Scale, Trash2, Tv, X } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as COMM from '../../lib/dynasty/commissioner';
import * as TV from '../../lib/dynasty/media';
import type * as CAL from '../../lib/dynasty/calendar';
import type { ConferenceRule } from '../../lib/dynasty/schedule-rules';
import { CommissionerMemberSchedule } from './school-scheduling';
import { ConferencePolicyForm } from './conference-membership';
import MediaCenter from './media';
import { Rulebook } from './support';
import { BowlsAndRights, TVMarket } from './market';
import { Committee, ConferenceTree, EraLog, ReportCard } from './era';
import * as O from '../../lib/dynasty/office';
import { Tabs } from './tabs';
import { DepartmentPanel } from './department';
import './commissioner.css';
import { BallotButton } from './ballot';
import {
  Segmented,
  Toggle,
  Select,
  Readout,
  StatusFlag,
  ReadoutRow,
  Facts,
  Section,
  Field,
} from './ui';
import * as HUB from '../../lib/dynasty/hub';
import {
  HubCard,
  HubNews,
  HubPoll,
  HubScoreboard,
  HubStandings,
  WeekPanel,
  weekTasks,
} from './home-hub';
import { RelationshipsPage } from './relationships';

import { CalendarAdvance } from './calendar';
import { ChampionBanner, MomentBanner } from './champion-banner';
import { postseasonMoment } from './college-season';
import { openBracketStage } from './bracket-stage';
import * as PS from '../../lib/dynasty/postseason';
import * as FCS from '../../lib/dynasty/fcs';
import { footballChampion } from '../../lib/dynasty/moments';
import { isFcsConference, phaseTitle } from '../../lib/dynasty/divisions';
type Run = (a: E.Action) => Promise<void>;
type Modal = { title: string; body: React.ReactNode } | null;
export type OfficeView = 'office' | 'members' | 'support' | 'conference';
/** Opens an office page, or a sport's page when an item belongs to one sport. */
type Go = (view: OfficeView | 'world', section?: string, sport?: CAL.Sport) => void;

/** The advance button and week picker, worded for the league office. */
function AdvanceBar({
  world: w,
  run,
  busy,
  readOnly,
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
}) {
  const [target, setTarget] = useState<'next' | 'end'>('next'),
    weeks = E.seasonWeeks(w),
    label =
      w.phase === 'regular'
        ? 'Advance week'
        : w.phase === 'early'
          ? 'Continue past early signing'
          : w.phase === 'championship'
            ? 'Play championship week'
            : w.phase === 'playoff'
              ? 'Play the bowls and playoff'
              : w.phase === 'review'
                ? 'Close the window and start ' + (w.year + 1)
                : 'Continue the offseason';
  return (
    <>
      <div className="week-advance-note">
        <b>{phaseTitle(w, E.phaseLabel)}</b>
        <span>
          {w.phase === 'regular'
            ? 'Week ' + w.week + ' of ' + weeks
            : w.phase === 'review'
              ? 'Membership decisions and TV renewals happen now.'
              : 'Member schools handle their own rosters.'}
        </span>
      </div>
      <div className="week-advance-actions">
        {w.phase === 'regular' && (
          <Segmented
            label="How far to advance"
            value={target}
            onChange={setTarget}
            options={[
              ['next', 'One Week'],
              ['end', 'Season End'],
            ]}
          />
        )}
        <button
          className="primary"
          disabled={busy || readOnly}
          onClick={() =>
            run({ type: 'advance', target: target === 'next' ? w.week + 1 : weeks + 1 })
          }
        >
          {`${label} `}
          <ArrowRight size={15} />
        </button>
      </div>
    </>
  );
}

export function CommissionerOffice({
  world: w,
  run,
  busy,
  readOnly,
  go,
  profile,
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
  go: Go;
  profile: (n: string) => void;
  setModal: (m: Modal) => void;
}) {
  const c = COMM.managed(w)!,
    [section, setSection] = useState('overview'),
    snap = COMM.snapshot(w, c),
    scope = { teams: c.teams },
    top = HUB.topGames(w, scope, 6),
    poll = HUB.pollBoard(w, scope),
    table = HUB.standingsSnapshot(w, c.id),
    news = COMM.officeNews(w, c.id).slice(0, 5),
    mark = (n: string) => <SchoolLogo name={n} size={22} />,
    // the season's national champion, in the conference's own division
    champ = w.phase === 'playoff' ? footballChampion(w, isFcsConference(c)) : null;
  return (
    <div className="commissioner-office">
      <PageFrame
        title="Office"
        detail={
          <Facts
            items={[
              { label: 'Commissioner since', value: w.commissioner!.since },
              { label: 'Members', value: c.teams.length },
              c.tier === 'power'
                ? 'Power Conference'
                : isFcsConference(c)
                  ? 'FCS'
                  : 'Group of Five',
            ]}
          />
        }
      />
      <WeekPanel
        tasks={
          section === 'overview'
            ? weekTasks(w, (d, s, sport) => go(d as Parameters<typeof go>[0], s, sport))
            : []
        }
      >
        {w.calendar ? (
          <CalendarAdvance world={w} run={run} busy={busy} readOnly={readOnly} />
        ) : (
          <AdvanceBar world={w} run={run} busy={busy} readOnly={readOnly} />
        )}
      </WeekPanel>
      <div className="office-members-strip" aria-label={c.name + ' members'}>
        {c.teams.map((t) => (
          <button
            key={t}
            className="office-member"
            title={t}
            aria-label={t}
            onClick={() => profile(t)}
          >
            <SchoolLogo name={t} size={34} />
          </button>
        ))}
      </div>
      <Section title="Conference">
        <Readout>
          <ReadoutRow
            label="TV pool"
            value={E.money(snap.pool)}
            note={
              <Facts
                items={[
                  snap.dealEnds > w.year ? 'Through ' + snap.dealEnds : 'Renewal open',
                  ...(c.tv ? TV.poolParts(c.tv) : []).map((p, i) => ({
                    label: p.label,
                    value: (i && p.amount > 0 ? '+' : '') + E.money(p.amount),
                  })),
                ]}
              />
            }
          />
          <ReadoutRow
            label="Average member payout"
            value={E.money(snap.perSchool)}
            note={
              c.office?.cut ? 'Per school per year, after the office share' : 'Per school per year'
            }
          />
          <ReadoutRow label="Treasury" value={E.money(snap.treasury)} note="Conference funds" />
          <ReadoutRow
            label="Conference health"
            value={c.office ? O.health(w, c).score : '—'}
            note={
              <>
                <button className="text-link" onClick={() => go('support')}>
                  Details
                </button>
              </>
            }
          />
        </Readout>
      </Section>
      {champ && (
        <ChampionBanner
          card={champ}
          mine={c.teams.includes(champ.school)}
          ribbon={'A national title for the ' + c.name}
        >
          <button onClick={() => openBracketStage(isFcsConference(c) ? 'fcs' : 'fbs')}>
            Full-Screen Bracket
          </button>
        </ChampionBanner>
      )}
      {!champ && (w.phase === 'championship' || w.phase === 'playoff') && (
        <MomentBanner
          card={postseasonMoment(w, {
            pgOther: '',
            seed: -1,
            size: isFcsConference(c)
              ? FCS.fcsSeason(w)?.field.length || FCS.playoffSize(w)
              : w.field.length || PS.playoffSize(w),
            alive: false,
          })}
        >
          {w.phase === 'playoff' &&
            (isFcsConference(c) ? !!FCS.fcsSeason(w)?.field.length : w.field.length > 0) && (
              <button onClick={() => openBracketStage(isFcsConference(c) ? 'fcs' : 'fbs')}>
                Full-Screen Bracket
              </button>
            )}
        </MomentBanner>
      )}
      {c.office && (
        <Tabs
          label="League office sections"
          value={section}
          onChange={setSection}
          items={[
            ['overview', 'This week'],
            ['report', 'Report card'],
            ['tree', 'Conference tree'],
            ['era', 'Your era'],
            ['relations', 'Relationships'],
          ]}
        />
      )}
      {section === 'report' && <ReportCard world={w} />}
      {section === 'tree' && <ConferenceTree world={w} run={run} disabled={busy || readOnly} />}
      {section === 'era' && <EraLog world={w} />}
      {section === 'relations' && <RelationshipsPage world={w} />}
      {section === 'overview' && (
        <>
          {c.office?.away?.shown && (
            <section className="panel">
              <div className="section-heading">
                <h2>While nothing needed you</h2>
                <span className="muted">
                  {`${c.office.away.steps.length} step${c.office.away.steps.length === 1 ? '' : 's'} with nothing for you to decide`}
                </span>
              </div>
              <ul className="plain-list">
                {c.office.away.steps.map((s, i) => (
                  <li key={i}>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="hub-grid">
            {top && (
              <HubCard
                title="Top conference games"
                eyebrow={top.label}
                link={{ label: 'Schedule', onClick: () => go('world', 'season') }}
              >
                <HubScoreboard games={top.games} mark={mark} />
              </HubCard>
            )}
            {table && (
              <HubCard
                title="Standings"
                eyebrow={c.name}
                link={{ label: 'All members', onClick: () => go('members') }}
              >
                <HubStandings rows={table.rows} mark={mark} limit={c.teams.length} />
              </HubCard>
            )}
            <HubCard
              title="Rankings"
              eyebrow={poll.label + ' media poll'}
              link={{ label: 'All rankings', onClick: () => go('world', 'rankings') }}
            >
              <HubPoll rows={poll.rows} extra={poll.extra} mark={mark} mine={c.teams} />
            </HubCard>
            {news.length > 0 && (
              <HubCard title="League news" eyebrow={c.name}>
                <HubNews
                  items={news.map((n) => ({
                    key: n.id,
                    title: n.title,
                    detail: n.detail,
                    school: n.school,
                  }))}
                  schools={w.schools.map((x) => x.name)}
                />
              </HubCard>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function MembersPage({
  world: w,
  run,
  busy,
  readOnly,
  profile,
  setModal,
  initialSection,
  sport = 'football',
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
  profile: (n: string) => void;
  setModal: (m: Modal) => void;
  initialSection?: string;
  /** The sport the switch shows: records, ranks and strength are that sport's. */
  sport?: CAL.Sport;
}) {
  const c = COMM.managed(w)!,
    [section, setSection] = useState(initialSection || 'members'),
    board = COMM.membershipBoard(w),
    canAct = !busy && !readOnly,
    review = w.phase === 'review',
    { rows, head } = useSort(
      COMM.memberTable(w, sport),
      {
        name: (r) => r.name,
        rank: (r) => r.rank ?? 9999,
        record: (r) => r.w - r.l,
        power: (r) => r.power,
        payout: (r) => r.payout,
        cash: (r) => r.cash,
        facilities: (r) => r.facilities,
        fans: (r) => r.fans,
      },
      { asc: ['rank'] },
    );
  function removal(name: string) {
    const block = COMM.removalBlock(w, c, name),
      home = COMM.removalHome(w, c, name),
      buyout = O.removalBuyout(w, c, name);
    setModal({
      title: 'Remove ' + name + ' from the ' + c.name,
      body: (
        <>
          <Readout>
            <ReadoutRow
              label="Buyout"
              value={E.money(buyout)}
              note="A year of its TV payout, from the treasury"
            />
            <ReadoutRow label="Goes to" value={home?.name || '—'} note="From next season" />
          </Readout>
          <p className="fine-print">{`Every member’s mood drops, its rivals’ most, and ${name}’s athletic director won’t forget it. Its share of the TV pool stays with the members who remain.`}</p>
          {block && <StatusFlag tone="negative">{block}</StatusFlag>}
          <div className="action-row">
            <BallotButton
              world={w}
              action={{ type: 'commRemove', school: name }}
              label={'Remove ' + name}
              kind="danger"
              disabled={!canAct || !!block}
              onClick={() => {
                run({ type: 'commRemove', school: name });
                setModal(null);
              }}
            />
          </div>
        </>
      ),
    });
  }
  return (
    <div className="commissioner-members">
      <PageFrame
        title={'Members'}
        tabs={
          <Tabs
            label="Member sections"
            value={section}
            onChange={setSection}
            items={[
              ['members', 'Member schools'],
              [
                'expansion',
                <>
                  Expansion
                  {board.applications.length > 0 && (
                    <span className="count-badge">{board.applications.length}</span>
                  )}
                </>,
              ],
            ]}
          />
        }
      />
      {section === 'members' && (
        <section className="panel">
          <div className="section-heading">
            <h2>{`${c.teams.length} member schools`}</h2>
          </div>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {head('School', 'name')}
                  {head('#', 'rank', 'num')}
                  {head('Record', 'record', 'num')}
                  {head('Strength', 'power', 'col-wide')}
                  {head('TV payout', 'payout', 'num')}
                  {head('School Funds', 'cash', 'num col-wide')}
                  {head('Facilities', 'facilities', 'col-wide')}
                  {head('Fans', 'fans', 'col-wide')}
                  {review && c.office && <th />}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name}>
                    <td>
                      <button className="name-link" onClick={() => profile(r.name)}>
                        <SchoolCell name={r.name} />
                      </button>
                    </td>
                    <td className="num">{r.rank || '—'}</td>
                    <td className="num">
                      {r.plays ? `${r.w}–${r.l}` : '—'}
                      {r.plays && <span className="col-wide">{` (${r.cw}–${r.cl})`}</span>}
                    </td>
                    <td className="col-wide">
                      {r.plays ? <Grade letter={E.grade(r.power)} /> : '—'}
                    </td>
                    <td className="num">{E.money(r.payout)}</td>
                    <td className={'num col-wide' + (r.cash < 0 ? ' down' : '')}>
                      {E.money(r.cash)}
                    </td>
                    <td className="col-wide">
                      <Grade letter={E.grade(r.facilities)} />
                    </td>
                    <td className="col-wide">
                      <Grade letter={E.grade(r.fans)} />
                    </td>
                    {review && c.office && (
                      <td className="row-actions">
                        <button
                          className="small"
                          disabled={!canAct}
                          onClick={() => removal(r.name)}
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {section === 'expansion' && (
        <Expansion world={w} run={run} canAct={canAct} setModal={setModal} profile={profile} />
      )}
    </div>
  );
}

/**
 * The terms the office offers a school: who pays the entry costs, a signing bonus and a
 * make-whole for the members who lose by it. Approving an application offers the make-whole
 * alone: the school asked to join, and splits its entry costs with the conference.
 */
function InviteForm({
  world: w,
  school,
  application,
  disabled,
  block,
  send,
}: {
  world: E.World;
  school: string;
  /** The application being approved, when the school applied. */
  application?: string;
  disabled: boolean;
  /** Why the offer can't go out right now, shown beside its button. */
  block: string | null;
  send: (action: E.Action) => void;
}) {
  const c = COMM.managed(w)!,
    [bonus, setBonus] = useState(0),
    [pick, setShare] = useState<O.EntryShare>(1),
    share: O.EntryShare = application ? 0.5 : pick,
    [cover, setCover] = useState(0),
    entry = c.office ? O.entryCost(c) : 0,
    covered = O.coverCost(w, c, school, cover),
    free = O.room(w, c) - entry * share,
    room = free - covered - bonus,
    action: E.Action = application
      ? { type: 'commApplication', id: application, approve: true, cover }
      : { type: 'commInvite', school, bonus, share, cover };
  return (
    <div className="help-form">
      {c.office && !application && (
        <label>
          {`Entry costs (${E.money(entry)} for travel, scheduling and TV setup)`}
          <Select value={pick} onChange={(e) => setShare(Number(e.target.value) as O.EntryShare)}>
            <option value={1}>The conference pays it all</option>
            <option value={0.5}>Split it evenly</option>
            <option value={0}>{`${school} pays it all`}</option>
          </Select>
        </label>
      )}
      {c.office && (
        <p className="fine-print">
          {`${E.money(Math.max(0, room + bonus))} of the treasury is free after open offers and bonuses.`}
        </p>
      )}
      {c.office && !application && (
        <label>
          {`Signing bonus, paid from the treasury if ${school} joins`}
          <Select value={bonus} onChange={(e) => setBonus(Number(e.target.value))}>
            {O.BONUS_STEPS.map((n) => (
              <option key={n} value={n} disabled={n > free - covered}>
                {n ? E.money(n) : 'No bonus'}
              </option>
            ))}
          </Select>
        </label>
      )}
      {c.office && (
        <label>
          Make members whole
          <Select value={cover} onChange={(e) => setCover(Number(e.target.value))}>
            {O.COVER_YEARS.map((n) => {
              const cost = O.coverCost(w, c, school, n);
              return (
                <option key={n} value={n} disabled={cost > free - bonus}>
                  {n
                    ? n + (n > 1 ? ' seasons' : ' season') + ' of their losses · ' + E.money(cost)
                    : 'No make-whole'}
                </option>
              );
            })}
          </Select>
        </label>
      )}
      {block && <StatusFlag>{block}</StatusFlag>}
      <div className="action-row">
        <BallotButton
          world={w}
          action={action}
          label={application ? 'Approve' : 'Send Invitation'}
          disabled={disabled || !!block || room < 0}
          onClick={() => send(action)}
        />
      </div>
    </div>
  );
}

/** A revenue guarantee for a member weighing an offer: pick the amount a season, then send it on. */
function RetentionOffer({
  world: w,
  school,
  offered,
  room,
  disabled,
  run,
}: {
  world: E.World;
  school: string;
  offered: number;
  room: number;
  disabled: boolean;
  run: Run;
}) {
  const price = COMM.stayPrice(w, school),
    // the steps short of what keeps it, then the amount that does
    steps = [...new Set([...O.GUARANTEE_STEPS.filter((n) => n < price), price, offered])].sort(
      (a, b) => a - b,
    ),
    [amount, setAmount] = useState(offered),
    action: E.Action = { type: 'commRetain', school, amount };
  return (
    <div className="action-row">
      <Select
        aria-label={'Revenue guarantee for ' + school}
        value={amount}
        disabled={disabled}
        onChange={(e) => setAmount(Number(e.target.value))}
      >
        {steps.map((n) => (
          <option key={n} value={n} disabled={n > room}>
            {n
              ? E.exactMoney(n) + ' a Season' + (n >= price ? ' Keeps It' : ' Short of Its Price')
              : 'No Revenue Guarantee'}
          </option>
        ))}
      </Select>
      <BallotButton
        world={w}
        action={action}
        label={amount ? 'Offer Guarantee' : 'Withdraw Guarantee'}
        kind="secondary"
        disabled={disabled || amount === offered}
        onClick={() => run(action)}
      />
    </div>
  );
}

function Expansion({
  world: w,
  run,
  canAct,
  setModal,
  profile,
}: {
  world: E.World;
  run: Run;
  canAct: boolean;
  setModal: (m: Modal) => void;
  profile: (n: string) => void;
}) {
  const c = COMM.managed(w)!,
    board = COMM.membershipBoard(w),
    { rows: list, head } = useSort(COMM.prospects(w), {
      name: (p) => p.name,
      conf: (p) => p.conference,
      fit: (p) => p.score,
      interest: (p) => p.block || p.interest,
    });
  /** A school joining: what it does to the payouts, then the terms. An application is approved
   * from here, with the same make-whole an invitation can carry. */
  function preview(name: string, application?: string) {
    const p = E.joinPreview(w, name, c);
    setModal({
      title: name + ' joining the ' + c.name,
      body: (
        <>
          <Readout>
            <ReadoutRow
              label="Conference pool"
              value={E.money(p.to.afterPool)}
              note={<>{`From ${E.money(p.to.beforePool)}`}</>}
            />
            <ReadoutRow
              label="Its payout"
              value={E.money(p.after)}
              note={<>{`From ${E.money(p.before)} today`}</>}
            />
            <ReadoutRow
              label="Each member"
              value={(p.memberGain >= 0 ? '+' : '') + E.money(p.memberGain)}
              note={p.joining.length ? 'Per year, with ' + p.joining.join(' and ') : 'Per year'}
              tone={p.memberGain < 0 ? 'negative' : undefined}
            />
            <ReadoutRow
              label="Exit fee"
              value={E.money(p.exitFee)}
              note="Owed to its old conference"
            />
            {c.office && (
              <ReadoutRow
                label="Members' losses"
                value={E.money(O.coverCost(w, c, name, 1))}
                note="A year, in TV money and strength"
                tone={O.coverCost(w, c, name, 1) > 0 ? 'negative' : undefined}
              />
            )}
          </Readout>
          <InviteForm
            world={w}
            school={name}
            application={application}
            disabled={!canAct}
            block={application ? COMM.windowBlock(w) : COMM.inviteBlock(w, c, name)}
            send={(action) => {
              run(action);
              setModal(null);
            }}
          />
        </>
      ),
    });
  }
  return (
    <>
      {!!board.applications.length && (
        <section className="panel">
          <h2>Applications</h2>
          {board.applications.map((r) => (
            <div className="offer-row" key={r.id}>
              <div>
                <b>
                  <SchoolLogo name={r.school} size={22} />
                  {` ${r.school}`}
                </b>
                <p>
                  From the {w.conferences.find((x) => x.id === r.from)?.name}
                  {` · fit ${r.grade}`}
                </p>
              </div>
              <div className="action-row">
                <button
                  className="primary"
                  disabled={!canAct}
                  onClick={() => preview(r.school, r.id)}
                >
                  Approve
                </button>
                <button
                  disabled={!canAct}
                  onClick={() => run({ type: 'commApplication', id: r.id, approve: false })}
                >
                  <X size={15} /> Decline
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
      {!!board.offers.length && (
        <section className="panel">
          <h2>Your offers</h2>
          {board.offers.map((r) => (
            <div className="offer-row" key={r.id}>
              <div>
                <b>
                  <SchoolName name={r.school} />
                </b>
                <p>
                  {r.status === 'invited' || r.status === 'approved'
                    ? 'Waiting on the school'
                    : r.status === 'accepted'
                      ? 'Joined'
                      : r.reason}
                </p>
              </div>
              {['invited', 'approved'].includes(r.status) && (
                <button disabled={!canAct} onClick={() => run({ type: 'commWithdraw', id: r.id })}>
                  Withdraw
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {!!board.threats.length && (
        <section className="panel">
          <h2>Members being courted</h2>
          {board.threats.map((r) => {
            const open = ['invited', 'approved'].includes(r.status),
              offered = O.offeredGuarantee(w, c, r.school),
              room = O.guaranteeRoom(w, c, r.school),
              to = w.conferences.find((x) => x.id === r.to);
            return (
              <div className="offer-row" key={r.id}>
                <div>
                  <b>
                    <SchoolName name={r.school} />
                  </b>
                  <Facts
                    items={[
                      to?.name,
                      open
                        ? 'Offer open until next season'
                        : r.status === 'applied'
                          ? 'Applied to join, that conference decides first'
                          : r.reason,
                      open && {
                        label: 'Exit fee',
                        value: to ? E.money(E.movePreview(w, r.school, to).exitFee) : '—',
                      },
                      open &&
                        c.office && {
                          label: 'Price to Stay',
                          value: E.exactMoney(COMM.stayPrice(w, r.school)) + ' a season',
                        },
                    ]}
                  />
                </div>
                {open && c.office && (
                  <RetentionOffer
                    world={w}
                    school={r.school}
                    offered={offered}
                    room={room}
                    disabled={!canAct}
                    run={run}
                  />
                )}
              </div>
            );
          })}
        </section>
      )}
      <section className="panel">
        <div className="section-heading">
          <h2>Candidates</h2>
          <span className="fine-print">Ranked by fit with your membership priorities</span>
        </div>
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {head('School', 'name')}
                {head('Now in', 'conf', 'col-wide')}
                {head('Fit', 'fit')}
                {head('Interest', 'interest')}
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.name}>
                  <td>
                    <button className="name-link" onClick={() => profile(p.name)}>
                      <SchoolCell name={p.name} />
                    </button>
                  </td>
                  <td className="col-wide">{p.conference}</td>
                  <td title={p.rows.map((r) => r.label + ': ' + r.detail).join('\n')}>
                    <Grade letter={p.grade} />
                  </td>
                  <td>{p.block || p.interest}</td>
                  <td className="row-actions">
                    <button
                      className="small"
                      disabled={!canAct || !!p.block}
                      onClick={() => preview(p.name)}
                    >
                      <Plus size={14} /> Invite
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {!!board.history.length && (
        <section className="panel">
          <h2>Membership history</h2>
          <ul className="plain-list">
            {board.history.map((r) => (
              <li key={r.id}>
                {`${r.year}: ${r.school} ${
                  r.to === c.id
                    ? 'joined from the ' + w.conferences.find((x) => x.id === r.from)?.name
                    : (r.kind === 'removal' ? 'removed, now in the ' : 'left for the ') +
                      w.conferences.find((x) => x.id === r.to)?.name
                }`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function ConferencePage({
  world: w,
  run,
  busy,
  readOnly,
  setModal,
  initialSection,
}: {
  world: E.World;
  run: Run;
  busy: boolean;
  readOnly: boolean;
  setModal: (m: Modal) => void;
  initialSection?: string;
}) {
  const c = COMM.managed(w)!,
    [section, setSection] = useState(initialSection || 'schedule'),
    [scheduleView, setScheduleView] = useState('members'),
    membersOpen = !!c.teams.length && E.footballSchedulingOpen(w, c.teams[0]);
  return (
    <div className="commissioner-conference">
      <PageFrame
        title={'Conference'}
        tabs={
          <Tabs
            label="Conference sections"
            value={section}
            onChange={setSection}
            items={[
              ['schedule', 'Scheduling'],
              ['media', 'TV & payouts'],
              ['bowls', 'Bowls & rights'],
              ['priorities', 'Membership priorities'],
              ['rules', 'Rulebook & votes'],
              ['committee', 'National committee'],
              ['sports', 'Sports & cup'],
            ]}
          />
        }
      />
      {section === 'sports' && (
        <DepartmentPanel world={w} run={run} busy={busy} readOnly={readOnly} />
      )}
      {section === 'schedule' && (
        <>
          {membersOpen && (
            <Tabs
              level={2}
              label="Football scheduling"
              value={scheduleView}
              onChange={setScheduleView}
              items={[
                ['members', 'Member schedules'],
                ['rules', 'Conference rules'],
              ]}
            />
          )}
          {membersOpen && scheduleView === 'members' ? (
            <CommissionerMemberSchedule
              world={w}
              members={c.teams}
              sport="football"
              run={run}
              busy={busy}
              readOnly={readOnly}
            />
          ) : (
            <ScheduleRules world={w} run={run} disabled={busy || readOnly} />
          )}
        </>
      )}
      {section === 'media' && c.office && (
        <TVMarket world={w} run={run} disabled={busy || readOnly} />
      )}
      {section === 'bowls' && c.office && (
        <BowlsAndRights world={w} run={run} disabled={busy || readOnly} />
      )}
      {section === 'media' && (
        <MediaCenter
          world={w}
          run={run}
          readOnly={readOnly}
          busy={busy}
          setModal={setModal}
          initialConference={c.id}
        />
      )}
      {section === 'committee' && c.office && (
        <Committee world={w} run={run} disabled={busy || readOnly} />
      )}
      {section === 'rules' && c.office && (
        <Rulebook world={w} run={run} disabled={busy || readOnly} />
      )}
      {section === 'priorities' && (
        <section className="panel">
          <ConferencePolicyForm
            world={w}
            conference={c}
            save={(policy) => run({ type: 'conferencePolicy', conference: c.id, policy })}
          />
        </section>
      )}
    </div>
  );
}

function ScheduleRules({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const c = COMM.managed(w)!,
    saved = w.settings!.rules.conferenceRules?.[c.id],
    [rule, setRule] = useState<ConferenceRule>(
      () =>
        structuredClone(saved) || {
          games: Math.min(w.settings!.rules.conferenceGames, c.teams.length - 1),
          structure: c.groups?.length ? 'divisions' : 'none',
          groups: structuredClone(c.groups || []),
          playGroupAnnually: false,
          protected: [],
        },
    ),
    [a, setA] = useState(''),
    [b, setB] = useState(''),
    [week, setWeek] = useState(0),
    weeks = E.SEASON_WEEKS,
    maxGames = Math.min(E.SEASON_GAMES, c.teams.length - 1);
  function setStructure(structure: ConferenceRule['structure']) {
    if (structure === 'none') return setRule({ ...rule, structure, groups: [] });
    if (rule.groups.length) return setRule({ ...rule, structure });
    // Split members into two groups by longitude, west and east.
    const sorted = c.teams
        .slice()
        .sort((x, y) => E.schoolFact(x).longitude - E.schoolFact(y).longitude),
      half = Math.ceil(sorted.length / 2);
    setRule({
      ...rule,
      structure,
      groups: [
        { id: c.id + '-west', name: 'West', teams: sorted.slice(0, half) },
        { id: c.id + '-east', name: 'East', teams: sorted.slice(half) },
      ],
    });
  }
  function moveTeam(team: string, to: number) {
    setRule({
      ...rule,
      groups: rule.groups.map((g, i) => ({
        ...g,
        teams:
          i === to
            ? [...g.teams.filter((t) => t !== team), team]
            : g.teams.filter((t) => t !== team),
      })),
    });
  }
  return (
    <Section
      className="schedule-rules"
      title="Scheduling Rules"
      help={'From the ' + COMM.nextScheduleYear(w) + ' Schedule'}
      actions={
        <BallotButton
          world={w}
          action={{ type: 'commSchedule', rule }}
          label="Save Scheduling Rules"
          disabled={disabled}
          onClick={() => run({ type: 'commSchedule', rule })}
        />
      }
    >
      <div className="field-row">
        <Field label="Conference Games Per School">
          <input
            aria-label="Conference games per school"
            type="number"
            min={0}
            max={maxGames}
            value={rule.games}
            onChange={(e) => setRule({ ...rule, games: Number(e.target.value) })}
          />
        </Field>
        <Field label="Structure">
          <Select
            aria-label="Conference structure"
            value={rule.structure}
            onChange={(e) => setStructure(e.target.value as ConferenceRule['structure'])}
          >
            <option value="none">Single Table</option>
            <option value="divisions">Two Divisions</option>
            <option value="pods">Pods (Title Game Takes the Top Two)</option>
          </Select>
        </Field>
      </div>
      {rule.structure !== 'none' && (
        <>
          <Toggle
            label="Play your whole group every year"
            checked={rule.playGroupAnnually}
            onChange={(on) => setRule({ ...rule, playGroupAnnually: on })}
          />
          <div className="group-columns">
            {rule.groups.map((g, i) => (
              <div key={g.id} className="group-column">
                <input
                  aria-label={'Group ' + (i + 1) + ' name'}
                  value={g.name}
                  maxLength={40}
                  onChange={(e) =>
                    setRule({
                      ...rule,
                      groups: rule.groups.map((x, j) =>
                        j === i ? { ...x, name: e.target.value } : x,
                      ),
                    })
                  }
                />
                <ul>
                  {g.teams.map((t) => (
                    <li key={t}>
                      <SchoolName name={t} />
                      <button
                        className="text-link"
                        aria-label={'Move ' + t}
                        onClick={() => moveTeam(t, (i + 1) % rule.groups.length)}
                      >
                        Move
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
      <h3>Locked Opponents</h3>
      {rule.protected.map((p, i) => (
        <div className="offer-row" key={p.a + p.b}>
          <span>
            {`${p.a} vs ${p.b}`}
            {p.week ? <small>{`Week ${p.week}`}</small> : null}
          </span>
          <button
            aria-label="Remove locked opponent"
            onClick={() =>
              setRule({ ...rule, protected: rule.protected.filter((_, j) => j !== i) })
            }
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div className="field-row">
        <Field group label="School">
          <SchoolField
            label="School"
            placeholder="School…"
            value={a}
            schools={c.teams}
            onChange={setA}
          />
        </Field>
        <Field group label="Locked Opponent">
          <SchoolField
            label="Locked opponent"
            placeholder="Opponent…"
            value={b}
            schools={c.teams.filter((n) => n !== a)}
            onChange={setB}
          />
        </Field>
        <Field label="Week">
          <Select aria-label="Week" value={week} onChange={(e) => setWeek(Number(e.target.value))}>
            <option value={0}>Any Week</option>
            {Array.from({ length: weeks }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {`Week ${n}`}
              </option>
            ))}
          </Select>
        </Field>
        <button
          disabled={
            !a || !b || rule.protected.some((p) => [p.a, p.b].includes(a) && [p.a, p.b].includes(b))
          }
          onClick={() => {
            setRule({ ...rule, protected: [...rule.protected, { a, b, week, firstHome: a }] });
            setA('');
            setB('');
          }}
        >
          <Plus size={14} /> Lock
        </button>
      </div>
    </Section>
  );
}

export const COMMISSIONER_NAV = [
  ['office', 'Office', Landmark],
  ['members', 'Members', Scale],
  ['conference', 'Conference', Tv],
] as const;
