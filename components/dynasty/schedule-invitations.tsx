'use client';

import { type ComponentProps, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { exactMoney, type Action, type World } from '../../lib/dynasty/engine';
import type { Sport } from '../../lib/dynasty/calendar';
import {
  guaranteeLimit,
  recommendedGuarantee,
  scheduleOpponents,
  scheduleYear,
  schedulingInvitations,
  type ScheduleInvitation,
} from '../../lib/dynasty/scheduling-invitations';
import { scheduleGameEstimate } from '../../lib/dynasty/scheduling-money';
import { useSort } from './dense-table';
import { Sheet } from './overlay';
import { SchoolName } from './school-logo';
import { SchoolField } from './school-picker';
import { Tabs } from './tabs';
import { Field, Readout, Section, Select, Stepper } from './ui';

type Leg = ScheduleInvitation['legs'][number];
type Site = 'home' | 'away' | 'neutral';
type View = 'incoming' | 'outgoing' | 'agreements';
type Props = {
  world: World;
  sport: Sport;
  school: string;
  busy: boolean;
  readOnly: boolean;
  run: (action: Action) => Promise<void>;
};

// The game screen scrolls below the phone navigation. Put these sheets in the
// app's overlay layer, preserving its school theme and its pinned footer.
function SchedulingSheet(props: ComponentProps<typeof Sheet>) {
  const sheet = <Sheet {...props} />;
  const app = document.querySelector('.dynasty-app');
  return app ? createPortal(sheet, app) : sheet;
}

function venue(leg: Leg, school: string) {
  return leg.neutral ? 'Neutral' : leg.home === school ? 'Home' : 'Away';
}

function LegEstimate({
  world,
  sport,
  school,
  leg,
}: Pick<Props, 'world' | 'sport' | 'school'> & { leg: Leg }) {
  const estimate = scheduleGameEstimate(world, sport, leg);
  return (
    <Readout
      items={[
        { label: 'Est. attendance', value: estimate.attendance.toLocaleString() },
        { label: 'Est. gate', value: exactMoney(estimate.gate) },
        {
          label: 'Est. net to ' + school,
          value: exactMoney(school === leg.home ? estimate.hostNet : estimate.visitorNet),
        },
        {
          label: 'Est. net to ' + (leg.home === school ? leg.away : leg.home),
          value: exactMoney(school === leg.home ? estimate.visitorNet : estimate.hostNet),
        },
      ]}
    />
  );
}

function InvitationDraft({
  world,
  sport,
  school,
  busy,
  readOnly,
  invitations,
  close,
  send,
}: Omit<Props, 'run'> & {
  invitations: ScheduleInvitation[];
  close: () => void;
  send: (opponent: string, sites: Site[], guarantees: number[]) => void;
}) {
  const opponents = useMemo(() => {
    const year = scheduleYear(world, sport) + 1;
    const unavailable = new Set(
      invitations
        .filter(
          (inv) =>
            inv.status === 'pending' ||
            (inv.status === 'accepted' &&
              inv.legs.some((leg) => leg.year === year && !leg.voidReason)),
        )
        .map((inv) => (inv.from === school ? inv.to : inv.from)),
    );
    return scheduleOpponents(world, sport, school).filter((name) => !unavailable.has(name));
  }, [world, sport, school, invitations]);
  const groups = useMemo(() => {
    const conferences =
      sport === 'football' ? world.conferences : (world.hoops?.mbb?.conferences ?? []);
    const available = new Set(opponents);
    return conferences.filter((c) => c.teams.some((name) => available.has(name)));
  }, [world, sport, opponents]);
  const conferenceOf = (name: string) => groups.find((c) => c.teams.includes(name));
  const [opponent, setOpponent] = useState('');
  const [sites, setSites] = useState<Site[]>(['home']);
  const [amounts, setAmounts] = useState<(number | undefined)[]>([]);
  const locked = readOnly || busy;
  const homeAndHome = sites.length === 2 && sites.includes('home') && sites.includes('away');
  const legs = sites.map((site, i) => {
    const home = site === 'away' ? opponent : school;
    const away = home === school ? opponent : school;
    return {
      year: scheduleYear(world, sport) + i + 1,
      home,
      away,
      neutral: site === 'neutral',
      guarantee:
        amounts[i] ??
        (!opponent || site === 'neutral' || homeAndHome
          ? 0
          : recommendedGuarantee(world, sport, home, away)),
    };
  });
  const eligible = opponents.includes(opponent);
  return (
    <SchedulingSheet
      title="New invitation"
      close={close}
      actions={
        <button
          className="primary"
          disabled={locked || !eligible}
          onClick={() =>
            send(
              opponent,
              sites,
              legs.map((leg) => leg.guarantee),
            )
          }
        >
          Send invitation
        </button>
      }
    >
      <div className="field-row">
        <Field label="Opponent" group>
          <SchoolField
            label="Opponent"
            value={opponent}
            schools={opponents}
            groups={groups}
            groupOf={(name) => conferenceOf(name)?.id}
            detail={(name) => conferenceOf(name)?.name}
            disabled={locked || !opponents.length}
            onChange={(name) => {
              setOpponent(name);
              setAmounts([]);
            }}
          />
        </Field>
        <Field label="Agreement length">
          <Select
            aria-label="Agreement length"
            disabled={locked}
            value={sites.length}
            onChange={(e) => {
              const first = sites[0];
              setSites(
                e.target.value === '1' ? [first] : [first, first === 'away' ? 'home' : 'away'],
              );
              setAmounts([]);
            }}
          >
            <option value="1">1 season</option>
            <option value="2">2 seasons</option>
          </Select>
        </Field>
      </div>
      {!opponents.length && <p className="empty-state">No available opponents.</p>}
      {opponent &&
        legs.map((leg, i) => (
          <Section key={leg.year} title={String(leg.year)} className="schedule-invitation-leg">
            <div className="field-row">
              <Field label="Site">
                <Select
                  aria-label={leg.year + ' site'}
                  disabled={locked}
                  value={sites[i]}
                  onChange={(e) => {
                    setSites(
                      sites.map((value, index) => (index === i ? (e.target.value as Site) : value)),
                    );
                    setAmounts(amounts.map((value, index) => (i === index ? undefined : value)));
                  }}
                >
                  <option value="home">Home</option>
                  <option value="away">Away</option>
                  <option value="neutral">Neutral</option>
                </Select>
              </Field>
              <Field label="Host guarantee ($)" group>
                <Stepper
                  label={leg.year + ' host guarantee'}
                  disabled={locked}
                  min={0}
                  max={guaranteeLimit(sport)}
                  step={sport === 'football' ? 25000 : 5000}
                  editableInteger
                  value={leg.guarantee}
                  onChange={(amount) =>
                    setAmounts(legs.map((_, index) => (index === i ? amount : amounts[index])))
                  }
                />
              </Field>
            </div>
            <Readout
              items={[{ label: 'Guarantee paid by', value: <SchoolName name={leg.home} /> }]}
            />
            <LegEstimate world={world} sport={sport} school={school} leg={leg} />
          </Section>
        ))}
    </SchedulingSheet>
  );
}

export function ScheduleInvitations({ world, sport, school, busy, readOnly, run }: Props) {
  const [view, setView] = useState<View>('incoming');
  const [composing, setComposing] = useState(false);
  const [detailId, setDetailId] = useState('');
  const [awaiting, setAwaiting] = useState<{ opponent: string; pending: string[] }>();
  const invitations = useMemo(
    () => schedulingInvitations(world, sport, school),
    [world, sport, school],
  );
  const submitted =
    awaiting &&
    invitations.some(
      (inv) =>
        inv.from === school &&
        inv.to === awaiting.opponent &&
        inv.status === 'pending' &&
        !awaiting.pending.includes(inv.id),
    );
  if (submitted) {
    setAwaiting(undefined);
    setComposing(false);
    setView('outgoing');
  }
  const detail = invitations.find((inv) => inv.id === detailId);
  const opponent = (inv: ScheduleInvitation) => (inv.from === school ? inv.to : inv.from);
  const shown = invitations.filter((inv) =>
    view === 'agreements'
      ? inv.status === 'accepted'
      : inv.status !== 'accepted' &&
        (view === 'incoming' ? inv.to === school : inv.from === school),
  );
  const { rows, head } = useSort(shown, {
    school: opponent,
    season: (inv) => inv.legs[0].year,
    status: (inv) => inv.status,
  });
  const locked = readOnly || busy;
  const reply = (inv: ScheduleInvitation, decision: 'accept' | 'decline' | 'withdraw') =>
    run({ type: 'scheduleInviteReply', sport, school, id: inv.id, decision });
  const decisions = (inv: ScheduleInvitation) => {
    if (inv.status !== 'pending') return null;
    return inv.to === school ? (
      <>
        <button className="primary small" disabled={locked} onClick={() => reply(inv, 'accept')}>
          Accept
        </button>
        <button className="small" disabled={locked} onClick={() => reply(inv, 'decline')}>
          Decline
        </button>
      </>
    ) : (
      <button className="small" disabled={locked} onClick={() => reply(inv, 'withdraw')}>
        Withdraw
      </button>
    );
  };
  return (
    <Section
      title="Scheduling invitations"
      className="school-schedule-editor scheduling-invitations"
      actions={
        <button className="primary" disabled={locked} onClick={() => setComposing(true)}>
          New invitation
        </button>
      }
    >
      <Tabs
        level={3}
        label="Scheduling invitations"
        value={view}
        onChange={setView}
        items={[
          ['incoming', 'Incoming'],
          ['outgoing', 'Outgoing'],
          ['agreements', 'Agreements'],
        ]}
      />
      {rows.length ? (
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {head('Opponent', 'school')}
                {head('Season', 'season')}
                {head('Status', 'status', 'col-wide')}
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => (
                <tr key={inv.id}>
                  <td>
                    <button className="name-link" onClick={() => setDetailId(inv.id)}>
                      <SchoolName name={opponent(inv)} />
                    </button>
                  </td>
                  <td>
                    {inv.legs.map((leg) => (
                      <div key={leg.year}>
                        {leg.year + ' · ' + (leg.voidReason ? 'Canceled' : venue(leg, school))}
                        {!leg.voidReason && (
                          <small>
                            {leg.guarantee === 0
                              ? 'No guarantee'
                              : (leg.home === school ? 'Pay ' : 'Receive ') +
                                exactMoney(leg.guarantee)}
                          </small>
                        )}
                      </div>
                    ))}
                  </td>
                  <td className="col-wide">
                    {inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                  </td>
                  <td className="row-actions">
                    {decisions(inv) ?? (
                      <button className="small" onClick={() => setDetailId(inv.id)}>
                        Details
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-state">
          {view === 'incoming'
            ? 'No incoming invitations.'
            : view === 'outgoing'
              ? 'No outgoing invitations.'
              : 'No agreements.'}
        </p>
      )}
      {detail && (
        <SchedulingSheet
          title={opponent(detail)}
          close={() => setDetailId('')}
          actions={decisions(detail)}
        >
          <Readout
            items={[
              {
                label: 'Status',
                value: detail.status.charAt(0).toUpperCase() + detail.status.slice(1),
              },
            ]}
          />
          {detail.legs.map((leg) => (
            <Section title={leg.year + ' · ' + venue(leg, school)} key={leg.year}>
              {leg.voidReason ? (
                <Readout items={[{ label: 'Canceled', value: leg.voidReason }]} />
              ) : (
                <>
                  <Readout
                    items={[
                      {
                        label: 'Host guarantee',
                        value: exactMoney(leg.guarantee),
                        note: leg.home + ' pays ' + leg.away,
                      },
                    ]}
                  />
                  <LegEstimate world={world} sport={sport} school={school} leg={leg} />
                </>
              )}
            </Section>
          ))}
        </SchedulingSheet>
      )}
      {composing && (
        <InvitationDraft
          invitations={invitations}
          world={world}
          sport={sport}
          school={school}
          busy={busy}
          readOnly={readOnly}
          close={() => {
            setComposing(false);
            setAwaiting(undefined);
          }}
          send={(opponent, sites, guarantees) => {
            setAwaiting({
              opponent,
              pending: invitations.filter((inv) => inv.status === 'pending').map((inv) => inv.id),
            });
            void run({ type: 'scheduleInvite', sport, school, opponent, sites, guarantees });
          }}
        />
      )}
    </Section>
  );
}
