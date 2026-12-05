'use client';
// The selection committee ballot: from midseason a commissioner (or an athletic director who
// represents their conference) ranks the top 25 each week, starting from the computed order.
import { SchoolCell } from './dense-table';
import { SchoolList } from './school-logo';
import { useState } from 'react';
import { ArrowDown, ArrowUp, Check } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as PS from '../../lib/dynasty/postseason';
import * as SEL from '../../lib/dynasty/selection';
import { Section } from './ui';

type Run = (a: E.Action) => unknown;

export function CommitteeBallot({
  world: w,
  run,
  disabled,
}: {
  world: E.World;
  run: Run;
  disabled: boolean;
}) {
  const rows = SEL.computedOrder(w),
    computed = rows.map((r) => r.team),
    byTeam = new Map(rows.map((r) => [r.team, r])),
    filed = SEL.myBallot(w),
    [list, setList] = useState<string[]>(() =>
      filed ? [...filed.teams, ...computed.filter((t) => !filed.teams.includes(t))] : computed,
    ),
    why = SEL.ballotBlocked(w),
    // the committee room with this ballot as it is arranged now: points and places move with it
    { points, rank: standing } = SEL.ballotRoom(w, SEL.ballotWeek(w), list),
    room = PS.rankingsOf(w)?.ballots?.filter((b) => b.week === SEL.ballotWeek(w)) || [],
    shown = list.slice(0, SEL.BALLOT_SIZE + 5),
    move = (i: number, by: number) =>
      setList((l) => {
        const next = [...l],
          j = i + by;
        if (j < 0 || j >= next.length) return l;
        [next[i], next[j]] = [next[j], next[i]];
        return next;
      });
  if (why && !filed)
    return (
      <Section title="Selection committee ballot">
        <p className="empty-state">{why}</p>
      </Section>
    );
  return (
    <>
      <Section
        title="Selection committee ballot"
        actions={
          <button
            className="primary"
            disabled={disabled || !!why}
            title={why || undefined}
            onClick={() => run({ type: 'committeeBallot', teams: list.slice(0, SEL.BALLOT_SIZE) })}
          >
            {filed ? 'Update ballot' : 'File ballot'}
          </button>
        }
      >
        {filed && (
          <p className="fine-print">
            <Check size={14} aria-hidden="true" /> Your ballot is in. You can change it until the
            week is played.
          </p>
        )}
        <div className="table-wrap dense-table">
          {/* fixed order: a ballot the voter arranges */}
          <table className="ballot-table">
            <thead>
              <tr>
                <th>#</th>
                <th>School</th>
                <th className="num">Computed</th>
                <th className="num">Committee</th>
                <th className="num">Points</th>
                <th>Move</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t, i) => (
                <tr key={t} className={i >= SEL.BALLOT_SIZE ? 'ballot-out' : ''}>
                  <td>{i < SEL.BALLOT_SIZE ? i + 1 : '—'}</td>
                  <td>
                    <b>
                      <SchoolCell name={t} />
                    </b>{' '}
                    <small className="muted">
                      {byTeam.get(t)?.wins}–{byTeam.get(t)?.losses}
                    </small>
                  </td>
                  <td className="num">{computed.indexOf(t) + 1}</td>
                  <td className="num">{standing.get(t) ?? '—'}</td>
                  <td className="num">{points.get(t) || 0}</td>
                  <td>
                    <div className="ballot-move">
                      <button
                        className="small"
                        aria-label={'Move ' + t + ' up'}
                        disabled={disabled || i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        className="small"
                        aria-label={'Move ' + t + ' down'}
                        disabled={disabled || i === shown.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Committee room">
        {!room.length ? (
          <p className="empty-state">No ballots filed yet this week.</p>
        ) : (
          <ul className="plain-list">
            {room.map((b) => (
              <li key={b.by}>
                <span>{SEL.voterName(w, b.by)}</span>
                <span className="muted">
                  <SchoolList names={b.teams.slice(0, 5)} size={16} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
