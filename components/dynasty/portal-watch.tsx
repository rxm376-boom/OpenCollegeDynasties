'use client';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import { DecisionPreview } from './experience';
import { RosterPortrait } from './portrait';
import { Grade } from './app-parts';
import { ContractCell, useSort } from './dense-table';
import { ListDetail } from './list-detail';
import { Readout, ReadoutRow, Facts, Section } from './ui';
type Run = (a: E.Action) => Promise<void>;
type SetModal = (m: { title: string; body: React.ReactNode } | null) => void;

const pct = (n: number) => Math.round(n * 100) + '%';

/** Players under contract who might enter the transfer portal, and what the school can do. */
export default function PortalWatch({
  world: w,
  school,
  run,
  disabled,
  setModal,
  person,
}: {
  world: E.World;
  school: string;
  run: Run;
  disabled: boolean;
  setModal: SetModal;
  person: (p: E.Player) => void;
}) {
  const own = school === w.user,
    open = E.retentionOpen(w),
    rows = E.portalWatch(w, school),
    used = E.promisesUsed(w, school),
    [id, setId] = useState<string | null>(null),
    picked = rows.find((r) => r.player.id === id),
    { rows: sorted, head } = useSort(rows, {
      name: (r) => r.player.name,
      pos: (r) => r.player.position,
      year: (r) => r.player.year - (r.player.redshirted && !r.player.redshirt ? 1 : 0),
      ability: (r) => r.player.ability,
      role: (r) => E.PORTAL_ROLE_LABELS[r.risk.role],
      pay: (r) => r.player.salary,
      portal: (r) => r.risk.chance,
    });
  return (
    <div className="portal-watch">
      <Section title="Retention">
        <Readout>
          <ReadoutRow label="Might Leave" value={rows.length} />
          <ReadoutRow label="Promises This Year" value={used + ' of ' + E.PROMISES} />
          <ReadoutRow label="Retention Talks" value={E.retentionStage(w)} />
        </Readout>
      </Section>
      {rows.length ? (
        <ListDetail
          title={picked?.player.name ?? ''}
          close={() => setId(null)}
          empty={<p>No player picked</p>}
          detail={
            picked && (
              <PortalDetail
                key={picked.player.id}
                world={w}
                row={picked}
                own={own}
                open={open}
                used={used}
                disabled={disabled}
                run={run}
                setModal={setModal}
                person={person}
              />
            )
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
                    {head('Role', 'role', 'col-wide')}
                    {head('Contract', 'pay', 'num col-wide')}
                    {head('Portal', 'portal')}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map(({ player: p, risk }) => (
                    <tr
                      key={p.id}
                      className={'pickable' + (p.id === id ? ' picked' : '')}
                      onClick={() => setId(p.id)}
                    >
                      <td>
                        <button
                          className="name-link portrait-cell"
                          aria-pressed={p.id === id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setId(p.id);
                          }}
                        >
                          <RosterPortrait world={w} player={p} size={24} />
                          <span>{p.name}</span>
                        </button>
                      </td>
                      <td>{p.position}</td>
                      <td>{E.footballClass(p)}</td>
                      <td className="num">
                        <Grade letter={E.grade(p.ability)} />
                      </td>
                      <td className="col-wide">{E.PORTAL_ROLE_LABELS[risk.role]}</td>
                      <ContractCell amount={p.salary} years={p.end - w.year} />
                      <td className="num">{pct(risk.chance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        />
      ) : (
        <p className="empty-state">No likely portal entries.</p>
      )}
    </div>
  );
}

/** One player who might leave: why, and the promise or raise that could keep him. */
function PortalDetail({
  world: w,
  row: { player: p, risk },
  own,
  open,
  used,
  disabled,
  run,
  setModal,
  person,
}: {
  world: E.World;
  row: ReturnType<typeof E.portalWatch>[number];
  own: boolean;
  open: boolean;
  used: number;
  disabled: boolean;
  run: Run;
  setModal: SetModal;
  person: (p: E.Player) => void;
}) {
  return (
    <div className="portal-detail">
      <Readout
        items={[
          { label: 'Chance to leave', value: pct(risk.chance) },
          { label: 'Ability', value: <Grade letter={E.grade(p.ability)} /> },
          { label: 'Role', value: E.PORTAL_ROLE_LABELS[risk.role] },
          { label: 'Pay', value: E.money(p.salary) + ' a year', note: 'Through ' + (p.end - 1) },
        ]}
      />
      {!!risk.reasons.length && <Facts items={risk.reasons.map((r) => r.label)} />}
      <div className="action-row">
        <button onClick={() => person(p)}>Player Profile</button>
        {own && open && (
          <>
            <button
              disabled={disabled || p.raised === w.year}
              onClick={() =>
                setModal({
                  title: 'Give ' + p.name + ' a raise',
                  body: (
                    <Retain world={w} player={p} raise run={run} close={() => setModal(null)} />
                  ),
                })
              }
            >
              {p.raised === w.year ? 'Raise Given' : 'Offer a Raise'}
            </button>
            <button
              className="primary"
              disabled={disabled || p.promised === w.year || used >= E.PROMISES}
              onClick={() =>
                setModal({
                  title: 'Promise ' + p.name + ' a bigger role',
                  body: (
                    <Retain
                      world={w}
                      player={p}
                      raise={false}
                      run={run}
                      close={() => setModal(null)}
                    />
                  ),
                })
              }
            >
              {p.promised === w.year ? 'Role Promised' : 'Promise a Bigger Role'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
function Retain({
  world: w,
  player: p,
  raise,
  run,
  close,
}: {
  world: E.World;
  player: E.Player;
  raise: boolean;
  run: Run;
  close: () => void;
}) {
  const [amount, setAmount] = useState(E.suggestedRaise(p.salary, E.marketPay(w, p.ability))),
    action = raise
      ? { type: 'retentionRaise', id: p.id, amount }
      : { type: 'promiseRole', id: p.id },
    preview = E.previewDecision(w, action);
  return (
    <>
      {raise && (
        <label>
          Raise per Year
          <input
            type="number"
            min={E.minimumRaise(p)}
            step={5000}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
          />
        </label>
      )}
      <DecisionPreview report={preview} />
      <button
        className="primary"
        disabled={!preview.canConfirm}
        onClick={async () => {
          await run(action);
          close();
        }}
      >
        {raise ? 'Give raise' : 'Make the promise'}
      </button>
    </>
  );
}
