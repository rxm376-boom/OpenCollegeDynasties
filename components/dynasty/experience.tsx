'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import { gameSound } from '../../lib/dynasty/sound';
import type { DecisionPreview as Preview } from '../../lib/dynasty/decisions';
import { Change, Pips, Readout, ReadoutRow, StatusFlag, Stepper, Toggle } from './ui';
export function useGameSound() {
  const prefs = useSyncExternalStore(
    gameSound.subscribe,
    gameSound.getSnapshot,
    gameSound.getServerSnapshot,
  );
  useEffect(() => gameSound.hydrate(), []);
  return { prefs, audio: gameSound };
}
export function SoundSettings() {
  const { prefs, audio } = useGameSound();
  return (
    <section className="sound-settings">
      <button
        className="primary"
        aria-pressed={prefs.enabled}
        onClick={() => {
          audio.set({ enabled: !prefs.enabled });
          if (!prefs.enabled) setTimeout(() => audio.play('confirm'), 50);
        }}
      >
        {prefs.enabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
        {` ${prefs.enabled ? 'Sound on · mute' : 'Turn sound on'}`}
      </button>
      {(['effects', 'music', 'ambience'] as const).map((k) => (
        <div key={k} className="stepper-row">
          <span>
            {k === 'effects'
              ? 'Interface & event effects'
              : k === 'music'
                ? 'Original instrumental theme'
                : 'Stadium hum'}
          </span>
          <Stepper
            label={k + ' volume'}
            value={Math.round(prefs[k] * 100)}
            min={0}
            max={100}
            step={10}
            text={Math.round(prefs[k] * 100) + '%'}
            onChange={(v) => audio.set({ [k]: v / 100 })}
          />
        </div>
      ))}
      <button disabled={!prefs.enabled || !prefs.effects} onClick={() => audio.play('signed')}>
        Preview event sound
      </button>
    </section>
  );
}
export function DecisionPreview({
  world,
  action,
  report,
}: {
  world?: E.World;
  action?: E.Action;
  report?: Preview;
}) {
  const p = report || (world && action ? E.previewDecision(world, action) : null);
  if (!p) return null;
  return (
    <section className="decision-preview" aria-label={p.title}>
      <Readout
        items={p.rows.map((r) => ({
          label: r.label,
          value: r.max ? (
            <Change
              from={<Pips value={Number(r.before)} max={r.max} />}
              to={<Pips value={Number(r.after)} max={r.max} />}
            />
          ) : (
            <Change from={r.before} to={r.after} />
          ),
        }))}
      />
      {p.years.length > 0 && (
        <div className="table-wrap dense-table">
          {/* fixed order: season by season projection */}
          <table>
            <thead>
              <tr>
                <th>Season</th>
                <th className="num">If signed</th>
                <th className="num">Budget remaining</th>
              </tr>
            </thead>
            <tbody>
              {p.years.map((y) => (
                <tr key={y.year}>
                  <td>{y.year}</td>
                  <td className="num">{E.money(y.commitment)}</td>
                  <td className={'num' + (y.remaining < 0 ? ' down' : '')}>
                    {E.money(y.remaining)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {p.errors.map((n) => (
        <StatusFlag tone="negative" key={n}>
          {n}
        </StatusFlag>
      ))}
      {p.notes.map((n) => (
        <p className="fine-print" key={n}>
          {n}
        </p>
      ))}
    </section>
  );
}
export function NumericDecision({
  world: w,
  type,
  value,
  label,
  run,
  close,
}: {
  world: E.World;
  type: string;
  value: number;
  label: string;
  run: (a: E.Action) => Promise<void>;
  close: () => void;
}) {
  const [amount, setAmount] = useState(value),
    action = { type, amount },
    p = E.previewDecision(w, action);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!p.canConfirm) return;
        await run(action);
        close();
      }}
    >
      <label>
        {label}
        <input
          aria-label={label}
          type="number"
          min={type === 'ticket' ? 10 : 0}
          max={type === 'ticket' ? 250 : undefined}
          step={type === 'ticket' ? 1 : 1000}
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value))}
          required
        />
      </label>
      <DecisionPreview report={p} />
      <button className="primary" disabled={!p.canConfirm}>
        Confirm change
      </button>
    </form>
  );
}
export function SigningReview({
  world: w,
  resolve,
}: {
  world: E.World;
  resolve: (walkOns: boolean) => Promise<void>;
}) {
  const r = E.signingOutlook(w),
    [walkOns, setWalkOns] = useState(!w.noWalkOns?.includes(w.user));
  return (
    <>
      <Readout>
        <ReadoutRow label="Offers Out" value={String(r.offers)} />
        <ReadoutRow label="Open Spots" value={String(r.spots)} />
        <ReadoutRow label="Player Budget Next Season" value={E.money(r.available)} />
        {r.staff > 0 && <ReadoutRow label="Staff Picks Waiting" value={r.staff} />}
        <ReadoutRow label="Signed Pay" value={E.money(r.signed)} />
      </Readout>
      {r.offers === 0 && r.spots > 0 && (
        <StatusFlag>
          {r.transfer
            ? 'No offers are out, so no transfers join you in this window.'
            : 'No offers are out, so nobody signs with you today.'}
        </StatusFlag>
      )}
      {w.phase === 'final' && (
        <Toggle label="Fill Open Spots With Walk-Ons" checked={walkOns} onChange={setWalkOns} />
      )}
      <div className="action-row">
        <button className="primary" onClick={() => resolve(walkOns)}>
          {r.transfer ? 'Close the Window' : 'Sign the Class'}
        </button>
      </div>
    </>
  );
}
