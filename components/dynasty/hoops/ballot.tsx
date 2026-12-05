'use client';
// The basketball selection committee ballot: from the start of conference play a commissioner
// (or an athletic director with a committee seat) ranks the top 25 each week, and the top 50 for
// Selection Day, starting from the committee's computed board.
import { SchoolList } from '../school-logo';
import { useState } from 'react';
import { ArrowDown, ArrowUp, Check } from 'lucide-react';
import type { HSportState } from '../../../lib/dynasty/hoops/types';
import * as V from '../../../lib/dynasty/hoops/view';
import * as HOA from '../../../lib/dynasty/hoops/actions';
import * as COM from '../../../lib/dynasty/hoops/committee';
import { Section } from '../ui';
import { TeamName, type HoopsProps } from './common';

export function HoopsBallot({ p, s }: { p: HoopsProps; s: HSportState }) {
  const w = p.world,
    computed = HOA.committeeBoard(s),
    rec = new Map(V.resumeTable(s).map((r) => [r.t, r])),
    filed = HOA.myBallot(w, s),
    [list, setList] = useState<string[]>(() =>
      filed ? [...filed.teams, ...computed.filter((t) => !filed.teams.includes(t))] : computed,
    ),
    // the committee room with this ballot as it is arranged now: points and places move with it
    { points, rank } = HOA.committeeRoom(w, s, list),
    why = HOA.ballotBlocked(w, s),
    disabled = p.busy || p.readOnly,
    size = COM.ballotSize(HOA.ballotWeek(s)),
    shown = list.slice(0, size + 10),
    room = COM.filedFor(s, HOA.ballotWeek(s)),
    move = (i: number, by: number) =>
      setList((l) => {
        const next = [...l],
          j = i + by;
        if (j < 0 || j >= next.length) return l;
        [next[i], next[j]] = [next[j], next[i]];
        return next;
      });
  const voterName = (by: string) => s.conferences.find((c) => c.id === by)?.name ?? by;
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
            onClick={() =>
              p.run({ type: 'hoopsBallot', sport: p.sport, teams: list.slice(0, size) })
            }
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
                <th className="num">NET</th>
                <th className="num">Computed</th>
                <th className="num">Committee</th>
                <th className="num">Points</th>
                <th>Move</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t, i) => (
                <tr key={t} className={i >= size ? 'ballot-out' : ''}>
                  <td>{i < size ? i + 1 : '—'}</td>
                  <td>
                    <TeamName s={s} name={t} />{' '}
                    <small className="muted">
                      {rec.get(t)?.w}–{rec.get(t)?.l}
                    </small>
                  </td>
                  <td className="num">{rec.get(t)?.net}</td>
                  <td className="num">{computed.indexOf(t) + 1}</td>
                  <td className="num">{rank.get(t) ?? '—'}</td>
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
                <span>{voterName(b.by)}</span>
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
