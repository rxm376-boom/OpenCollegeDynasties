'use client';
// A basketball player up close: ratings, this season and career lines, honors.
import type { HPlayer, HSportState } from '../../../lib/dynasty/hoops/types';
import * as T from '../../../lib/dynasty/hoops/types';
import * as V from '../../../lib/dynasty/hoops/view';
import { heightLabel, keyRatings } from '../../../lib/dynasty/hoops/players';
import { ProfileHero, ProfileMark } from '../player-profile';
import { contractLabel } from '../dense-table';
import { AbilityGrade, HoopsPortrait } from './common';
import { Readout } from '../ui';

const LINE: [string, (l: number[]) => string][] = [
  ['GP', (l) => String(l[T.GP])],
  ['MIN', (l) => avg(l, T.MIN)],
  ['PTS', (l) => avg(l, T.PTS)],
  ['REB', (l) => (l[T.GP] ? ((l[T.ORB] + l[T.DRB]) / l[T.GP]).toFixed(1) : '0.0')],
  ['AST', (l) => avg(l, T.AST)],
  ['STL', (l) => avg(l, T.STL)],
  ['BLK', (l) => avg(l, T.BLK)],
  ['FG%', (l) => pct(l[T.FGM], l[T.FGA])],
  ['3P%', (l) => pct(l[T.TPM], l[T.TPA])],
  ['FT%', (l) => pct(l[T.FTM], l[T.FTA])],
];
const avg = (l: number[], i: number) => (l[T.GP] ? (l[i] / l[T.GP]).toFixed(1) : '0.0');
const pct = (m: number, a: number) => (a ? ((m / a) * 100).toFixed(1) : '—');

export function PlayerDetail({ s, p }: { s: HSportState; p: HPlayer }) {
  const career = p.car ? p.car.map((x, i) => x + p.st[i]) : p.st,
    honors = s.history.flatMap((h) => [
      ...h.awards.filter((a) => a.pid === p.id).map((a) => `${a.name} (${h.year})`),
      ...h.allAmerica
        .filter((a) => a.pid === p.id)
        .map((a) => `All-America team ${a.team} (${h.year})`),
    ]);
  return (
    <div className="hoops-recruit">
      <ProfileHero
        school={p.school}
        portrait={<HoopsPortrait p={p} school={p.school} size={112} cutout />}
        eyebrow={p.pos + (p.transfer ? ' · Transfer' : '')}
        name={p.name}
        meta={V.classLabel(p) + ' · ' + (p.intl || p.state)}
        marks={
          <>
            <ProfileMark label="Ability">
              <AbilityGrade n={p.ovr} large />
            </ProfileMark>
            <ProfileMark label="Potential">
              <AbilityGrade n={p.pot} large label="Potential" />
            </ProfileMark>
          </>
        }
        facts={[
          ['Height', heightLabel(p.ht)],
          [
            'Weight',
            <>
              {`${p.wt} `}
              <small>lb</small>
            </>,
          ],
          ['Contract', contractLabel(p.end > s.year ? p.sal : 0, p.end - s.year)],
          ['Redshirt', p.rs ? 'Used' : p.red ? 'This year' : 'Open'],
        ]}
      />
      <section>
        <h4>Ratings</h4>
        <Readout
          items={keyRatings(p.pos).map((i) => ({
            label: T.RATING_LABELS[i],
            value: <AbilityGrade n={p.r[i]} label={T.RATING_LABELS[i]} />,
          }))}
        />
      </section>
      <section>
        <h4>Per game</h4>
        <div className="table-wrap dense-table">
          {/* fixed order: this season against career */}
          <table>
            <thead>
              <tr>
                <th></th>
                {LINE.map(([k]) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                ['This season', p.st],
                ['Career', career],
              ].map(([label, l]) => (
                <tr key={label as string}>
                  <td>{label as string}</td>
                  {LINE.map(([k, f]) => (
                    <td key={k} className="num">
                      {f(l as number[])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {honors.length ? (
        <section>
          <h4>Honors</h4>
          <p className="fine-print">{honors.join(', ')}</p>
        </section>
      ) : null}
    </div>
  );
}
