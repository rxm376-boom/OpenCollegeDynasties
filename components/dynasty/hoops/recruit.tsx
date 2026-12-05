'use client';
// A basketball prospect up close: what he wants, where he stands with the schools that offered,
// who else is in, and your visit and promise. Mirrors football's recruit card.
import { exactMoney } from '../../../lib/dynasty/engine';
import { SchoolCell } from '../dense-table';

import type { HRecruit, HSportState } from '../../../lib/dynasty/hoops/types';
import * as RC from '../../../lib/dynasty/hoops/recruiting';
import * as PRO from '../../../lib/dynasty/hoops/program';
import { heightLabel } from '../../../lib/dynasty/hoops/players';
import { ProfileHero, ProfileMark } from '../player-profile';
import { AbilityGrade, HoopsPortrait } from './common';
import { Readout } from '../ui';

const PREFS: [Exclude<keyof HRecruit['prefs'], 'favorite'>, string][] = [
  ['minutes', 'Playing time'],
  ['money', 'NIL'],
  ['winning', 'Winning'],
  ['development', 'Development'],
  ['prestige', 'Program prestige'],
  ['home', 'Close to home'],
];
/** Home states for a recruit list's state filter, with International last when anyone is from abroad. */
export const hoopsStates = (list: readonly HRecruit[]) => [
  ...[...new Set(list.filter((x) => !x.intl).map((x) => x.state))]
    .sort()
    .map((x) => [x, x] as const),
  ...(list.some((x) => x.intl) ? [['intl', 'International'] as const] : []),
];
const ordinal = (n: number) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

/** Where you stand, in a few words: leading, in the mix, behind, or not offered. */
export function standingLabel(x: HRecruit, user: string) {
  const list = x.standing || [],
    i = list.findIndex((r) => r.school === user);
  if (x.status === 'signed') return x.commit === user ? 'Signed with you' : 'Signed: ' + x.commit;
  if (!x.offers.some((o) => o.school === user)) return list[0] ? 'Leader: ' + list[0].school : '—';
  if (i < 0) return 'Waiting on a read';
  if (i === 0)
    return list[1] && list[0].pct - list[1].pct < 10
      ? `Narrow lead · ${list[0].pct}% (${list[1].school} ${list[1].pct}%)`
      : `Leading · ${list[0].pct}%`;
  return `${ordinal(i + 1)} · ${list[i].pct}% (${list[0].school} ${list[0].pct}%)`;
}

export function RecruitDetail({ s, x, user }: { s: HSportState; x: HRecruit; user: string }) {
  const mine = x.offers.find((o) => o.school === user),
    seen = PRO.scouted(s, user, x),
    rivals = x.offers.filter((o) => o.school !== user);
  return (
    <div className="hoops-recruit">
      <ProfileHero
        school={x.commit || x.from}
        portrait={<HoopsPortrait p={x} school={x.commit || x.from} size={112} cutout />}
        eyebrow={x.pos + (x.from ? ' · Transfer from ' + x.from : '')}
        name={x.name}
        meta={x.intl || x.state}
        marks={
          x.player ? (
            <>
              <ProfileMark label="Ability">
                <AbilityGrade n={x.player.ovr} large />
              </ProfileMark>
              <ProfileMark label="Potential">
                <AbilityGrade n={x.player.pot} large label="Potential" />
              </ProfileMark>
            </>
          ) : seen ? (
            <>
              <ProfileMark label="Ability">
                <AbilityGrade n={x.ovr} large />
              </ProfileMark>
              <ProfileMark label="Potential">
                <AbilityGrade n={x.pot} large label="Potential" />
              </ProfileMark>
            </>
          ) : undefined
        }
        facts={[
          ['Height', heightLabel(x.ht)],
          ['Stars', x.stars + '★'],
          ...(x.player
            ? []
            : ([
                ['National', 'No. ' + x.rank],
                ['Position', 'No. ' + x.posRank],
              ] as const)),
          ['Offers', x.offers.length],
        ]}
      />
      <section>
        <h4>What matters to him</h4>
        <Readout
          items={[...PREFS]
            .sort((a, b) => x.prefs[b[0]] - x.prefs[a[0]])
            .map(([k, label]) => ({ label, value: RC.prefLevel(x.prefs[k]) }))}
        />
        {x.prefs.favorite && <p className="fine-print">{`Grew up a ${x.prefs.favorite} fan.`}</p>}
      </section>
      <section>
        <h4>Where he stands</h4>
        {x.standing?.length ? (
          <div className="table-wrap dense-table">
            {/* fixed order: a few schools, already by interest */}
            <table>
              <thead>
                <tr>
                  <th>School</th>
                  <th className="num">Interest</th>
                  <th className="num">NIL offered</th>
                </tr>
              </thead>
              <tbody>
                {x.standing.map((r) => {
                  const o = x.offers.find((y) => y.school === r.school);
                  return (
                    <tr key={r.school} className={r.school === user ? 'own-row' : ''}>
                      <td>
                        <SchoolCell name={r.school} />
                      </td>
                      <td className="num">{`${r.pct}%`}</td>
                      <td className="num">
                        {`${r.school === user && o ? exactMoney(o.amount) : 'Private'}${o?.promise ? ' · starting role' : ''}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="fine-print">
            Put him on your board or offer him, and your staff reports where he stands each week.
          </p>
        )}
      </section>
      <section>
        <h4>Offers</h4>
        <p className="fine-print">
          {rivals.length
            ? rivals
                .map((o) => o.school)
                .sort()
                .join(', ')
            : 'No other school has offered yet.'}
        </p>
        <p className="fine-print">
          {`${
            mine
              ? `Your offer: ${exactMoney(mine.amount)} a season for ${mine.years} ${
                  mine.years === 1 ? 'year' : 'years'
                }${mine.promise ? ', with a starting role promised' : ''}.`
              : 'You haven’t offered.'
          } ${x.visited?.includes(user) ? 'He took an official visit to your campus.' : ''} Market value about ${PRO.money(RC.marketValue(s.sport, x))}.`}
        </p>
      </section>
    </div>
  );
}
