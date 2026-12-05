'use client';
// The basketball conference office: rules, money and membership, a media rights deal, the
// members' report with removals, and the office's news.
import { SchoolCell, useSort } from '../dense-table';
import { Tabs } from '../tabs';
import { CommissionerMemberSchedule } from '../school-scheduling';
import { basketballSchedulingOpen } from '../../../lib/dynasty/hoops/schedule';
import { PageFrame } from '../page-frame';

import { useState } from 'react';
import * as CAL from '../../../lib/dynasty/calendar';
import * as HOA from '../../../lib/dynasty/hoops/actions';
import * as RK from '../../../lib/dynasty/hoops/rankings';
import * as V from '../../../lib/dynasty/hoops/view';
import { type HoopsProps } from './common';
import type { HConference, HSportState } from '../../../lib/dynasty/hoops/types';
import { ConferenceMoney } from './program';
import { Rules } from './pages';
import { PedigreeCard } from '../pedigree';
import * as PED from '../../../lib/dynasty/pedigree';
import { Readout, ReadoutRow, Stepper, Section } from '../ui';
import { Committee } from '../era';

export function HoopsOffice(p: HoopsProps & { bare?: boolean }) {
  const s = p.world.hoops![p.sport]!,
    c = HOA.linkedConference(p.world, s),
    [section, setSection] = useState('overview');
  if (!c) return <div className="empty-state">Your conference doesn’t sponsor this sport.</div>;
  if (p.bare) return <OfficeOverview {...p} s={s} c={c} />;
  const canSchedule =
    !!c.teams.length &&
    basketballSchedulingOpen(s) &&
    !!HOA.basketballScheduleSchool(p.world, s, c.teams[0]);
  return (
    <>
      <PageFrame
        title="Conference"
        detail={c.name}
        tabs={
          canSchedule && (
            <Tabs
              label="Conference sections"
              value={section}
              onChange={setSection}
              items={[
                ['overview', 'Overview'],
                ['schedule', 'Scheduling'],
              ]}
            />
          )
        }
      />
      {canSchedule && section === 'schedule' ? (
        <CommissionerMemberSchedule {...p} members={c.teams} />
      ) : (
        <OfficeOverview {...p} s={s} c={c} />
      )}
    </>
  );
}

function OfficeOverview(p: HoopsProps & { s: HSportState; c: HConference }) {
  const { s, c } = p,
    [years, setYears] = useState(6),
    locked = p.busy || p.readOnly;
  const last = s.history[s.history.length - 1],
    // counted when the season ended, so later membership changes leave it alone
    bids = last?.confChamps[c.id]?.bids ?? 0,
    prestige = Math.round(c.teams.reduce((n, t) => n + s.programs[t].prestige, 0) / c.teams.length),
    offer = HOA.rightsOffer(s, c, years),
    renewable = !c.deal || c.deal.through <= s.year,
    bundled = !!c.football && CAL.hasSport(p.world, 'football');
  return (
    <>
      <Section title="Conference profile">
        <Readout>
          <ReadoutRow label="Members" value={c.teams.length} />
          {!!c.joining?.length && (
            <ReadoutRow label="Joining" value={c.joining.length} note="Next season" />
          )}
          {!!c.leaving?.length && (
            <ReadoutRow label="Leaving" value={c.leaving.length} note="Next season" />
          )}
          <ReadoutRow
            label="Average prestige"
            value={prestige}
            note={c.power ? 'Power conference' : 'Conference strength'}
          />
          <ReadoutRow
            label="Tournament bids last year"
            value={last ? bids : '—'}
            note={last ? V.seasonLabel(last.year) : 'No season finished yet'}
          />
          <ReadoutRow
            label="Media rights"
            value={c.deal ? '+' + Math.round(c.deal.bonus * 100) + '%' : 'Open'}
            note={<>{c.deal ? `through ${V.seasonLabel(c.deal.through)}` : 'No deal signed'}</>}
          />
        </Readout>
      </Section>
      <div className="two-columns">
        <Rules {...p} s={s} />
        <section className="panel">
          <h3>Media rights</h3>
          {bundled ? null : (
            <>
              <div className="hoops-field">
                <span>Term</span>
                <div className="action-row">
                  <Stepper
                    label="Term"
                    value={years}
                    min={3}
                    max={10}
                    text={years + ' years'}
                    disabled={locked || !renewable}
                    onChange={setYears}
                  />
                  <button
                    className="primary"
                    disabled={locked || !renewable}
                    onClick={() => p.run({ type: 'hoopsRights', sport: p.sport, years })}
                  >
                    {c.deal ? 'Renew the Deal' : 'Sign the Deal'}
                  </button>
                </div>
              </div>
              <Readout>
                <ReadoutRow label="Windows Pay" value={'+' + Math.round(offer * 100) + '%'} />
              </Readout>
              {!renewable && (
                <p className="fine-print">{`You can renew in the deal’s last season (${V.seasonLabel(c.deal!.through)}).`}</p>
              )}
            </>
          )}
        </section>
      </div>
      <ConferenceMoney {...p} s={s} />
      {/* without football the national committee meets here: it votes on the tournament */}
      {!CAL.hasSport(p.world, 'football') && (
        <Committee world={p.world} run={p.run} disabled={locked} />
      )}
      <section className="panel">
        <h3>Members</h3>
        <MemberTable {...p} s={s} teams={c.teams} units={c.units || []} leaving={c.leaving || []} />
      </section>
      <PedigreeCard
        world={p.world}
        conferenceKey={PED.hoopsKey(p.world, c)}
        title="Pedigree and trophy case"
      />
      <section className="panel">
        <h3>Office news</h3>
        {c.news?.length ? (
          <ul className="hoops-plain">
            {c.news.map((n, i) => (
              <li key={i}>{n.text}</li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}

/** The conference's members in this sport; every column sorts. */
function MemberTable(
  p: HoopsProps & {
    s: HSportState;
    teams: string[];
    units: { by: Record<string, number> }[];
    leaving: string[];
  },
) {
  const { s } = p,
    rec = RK.records(s),
    locked = p.busy || p.readOnly,
    unitsOf = (t: string) => p.units.reduce((n, u) => n + (u.by[t] || 0), 0),
    { rows, head } = useSort(
      [...p.teams].sort((a, b) => s.programs[b].prestige - s.programs[a].prestige),
      {
        name: (t) => t,
        record: (t) => (rec.get(t) ? rec.get(t)!.w - rec.get(t)!.l : -99),
        net: (t) => s.net?.[t] ?? 999,
        prestige: (t) => s.programs[t].prestige,
        fans: (t) => s.programs[t].fans,
        units: unitsOf,
      },
      { asc: ['net'] },
    );
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {head('School', 'name')}
            {head('Record', 'record', 'num')}
            {head('NET', 'net', 'num')}
            {head('Prestige', 'prestige', 'num')}
            {head('Fans', 'fans', 'num col-wide')}
            {head('Units (6 yrs)', 'units', 'num col-wide')}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const x = rec.get(t),
              leaving = p.leaving.includes(t);
            return (
              <tr key={t}>
                <td>
                  <SchoolCell name={t} />
                </td>
                <td className="num">{x ? `${x.w}–${x.l}` : '—'}</td>
                <td className="num">{s.net?.[t] ?? '—'}</td>
                <td className="num">{Math.round(s.programs[t].prestige)}</td>
                <td className="num col-wide">{s.programs[t].fans}</td>
                <td className="num col-wide">{unitsOf(t)}</td>
                <td className="row-actions">
                  <button
                    className="small"
                    disabled={locked}
                    onClick={() => p.run({ type: 'hoopsRemove', sport: p.sport, school: t })}
                  >
                    {leaving ? 'Keep' : 'Remove'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
