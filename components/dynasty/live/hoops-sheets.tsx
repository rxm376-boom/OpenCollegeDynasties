// The live basketball game's timeout, substitutions, pause, halftime, and final.
import type { ReactNode } from 'react';
import { PauseMenu, type AutopilotSetting, type PauseScore } from './pause-menu';
import { useState } from 'react';
import { FOUL_OUT } from '../../../lib/dynasty/live/hoops';
import type * as H from '../../../lib/dynasty/live/hoops';
import type { HoopsGame, SimTo } from '../../../lib/dynasty/live/hoops-game';
import {
  GraphicActions,
  GraphicEyebrow,
  GraphicHeroStat,
  GraphicLine,
  GraphicStage,
  GraphicTitle,
} from '../graphic';
import { Sheet, askConfirm } from '../overlay';
import { Toggle } from '../ui';
import { basketballLineupPlayer, basketballSpots } from './basketball-lineup';
import { BasketballBoxScore } from './hoops-box-score';
import { BasketballTimeout } from './hoops-timeout';
import { PauseLineup, staminaPips } from './lineup-console';
import * as T from '../../../lib/dynasty/hoops/types';

/** Coach a legal timeout with the same lineup board used from Pause. */
export function TimeoutSheet({
  game,
  side,
  title,
  score,
  close,
  changed,
  online,
  left,
}: {
  game: HoopsGame;
  side: string;
  title: string;
  score: PauseScore;
  close: () => void;
  changed: () => void;
  online?: boolean;
  left?: number;
}) {
  return (
    <BasketballTimeout
      game={game}
      side={side}
      title={title}
      score={score}
      close={close}
      changed={changed}
      online={online}
      left={left}
      lineup={<BasketballLineup game={game} side={side} immediate changed={changed} />}
    />
  );
}

/** The same lineup board gives control at a dead ball, including a required foul-out swap. */
export function SubsStrip({
  game,
  side,
  close,
  changed,
}: {
  game: HoopsGame;
  side: string;
  close: () => void;
  changed: () => void;
}) {
  const fouledOut = game.suggested.some((s) => s.team === side && s.why === 'fouled-out');
  return (
    <Sheet
      title="Substitutions"
      close={fouledOut ? () => {} : close}
      actions={
        <button type="button" className="primary" disabled={fouledOut} onClick={close}>
          Resume
        </button>
      }
    >
      <div className="pause-console" data-sport="mbb">
        <BasketballLineup game={game} side={side} immediate changed={changed} />
      </div>
    </Sheet>
  );
}

function BasketballLineup({
  game,
  side,
  frame,
  immediate,
  changed,
}: {
  game: HoopsGame;
  side: string;
  frame?: H.HoopsFrame;
  immediate?: boolean;
  changed?: () => void;
}) {
  const [, redraw] = useState(0);
  const players: readonly H.HoopsPlayerFrame[] = frame?.players ?? [];
  const current =
    frame && frame.tick >= game.tick ? new Map(players.map((p) => [p.id, p])) : undefined;
  const player = (id: string, status?: string) => {
    const live = current?.get(id);
    const fouls = live?.fouls ?? game.fouls[id];
    return basketballLineupPlayer(game.player(id), game.numberOf(id), {
      fouls,
      stamina: staminaPips(live?.energy ?? game.energy[id]),
      status: fouls >= FOUL_OUT ? 'Fouled Out' : status,
    });
  };
  const staff = game.staffSubs(side);
  const bench = game.enterable(side);
  const slots = game.floor[side].map((id, i) => {
    const suggested = staff.find((s) => s.out === id);
    const queued = game.pendingSubs.find((s) => s.school === side && s.out === id);
    const spot = basketballSpots[i];
    return {
      ...spot,
      label: spot.key,
      player: player(id),
      reserves: bench.map(({ id }) => player(id, id === suggested?.in ? 'Staff Pick' : undefined)),
      pending: queued && player(queued.in),
    };
  });
  return (
    <PauseLineup
      sport="mbb"
      school={side}
      slots={slots}
      apply={(slot, p) => {
        const ok = immediate
          ? game.swap(side, slot.player.id, p.id)
          : game.requestSwap(side, slot.player.id, p.id);
        if (!ok) return false;
        redraw((n) => n + 1);
        changed?.();
        return true;
      }}
    />
  );
}

export function PauseSheet({
  game,
  side,
  frame,
  score,
  idleHelp,
  autoSubs,
  autopilot,
  graphics,
  setIdleHelp,
  setAutoSubs,
  camera,
  controls,
  close,
  firstHalf,
  sim,
  quit,
  online,
  leave,
}: {
  game: HoopsGame;
  side: string;
  score: PauseScore;
  frame?: H.HoopsFrame;
  idleHelp: boolean;
  autoSubs: boolean;
  autopilot?: AutopilotSetting;
  graphics: ReactNode;
  setIdleHelp: (on: boolean) => void;
  setAutoSubs: (on: boolean) => void;
  camera: ReactNode;
  controls: ReactNode;
  close: () => void;
  /** Still the first half: the staffs can play on to halftime. */
  firstHalf?: boolean;
  /** The staffs play the rest of the half or the game (a real game; Quick Game has none). */
  sim?: (until: SimTo) => void;
  /** Leaves the game unplayed: it starts over the next time. */
  quit?: () => void;
  /** Online: the game plays on under the menu, and the help and subs settings are choices for
   *  a stop (they change the game on both devices). */
  online?: boolean;
  /** Online: this person leaves, their staff playing the rest. */
  leave?: () => void;
}) {
  const simTo = async (until: SimTo) => {
    const half = until === 'half';
    if (
      await askConfirm({
        title: half ? 'Sim to Halftime' : 'Sim to End',
        message: half
          ? 'Both staffs play the rest of the half.'
          : 'Both staffs play the rest of the game.',
        confirm: half ? 'Sim to Halftime' : 'Sim to End',
        danger: true,
      })
    )
      sim?.(until);
  };
  return (
    <PauseMenu
      sport="mbb"
      score={score}
      online={online}
      close={close}
      quit={leave ?? quit}
      camera={camera}
      controls={controls}
      autopilot={autopilot}
      graphics={graphics}
      lineup={!online && <BasketballLineup game={game} side={side} frame={frame} />}
      stats={<BasketballBoxScore game={game} frame={frame} />}
      coaching={
        !online && (
          <>
            <Toggle label="Staff Subs" checked={autoSubs} onChange={setAutoSubs} />
            <Toggle label="Idle Help" checked={idleHelp} onChange={setIdleHelp} />
          </>
        )
      }
      gameActions={
        sim && (
          <div className="pause-game-actions">
            {firstHalf && <button onClick={() => void simTo('half')}>Sim to Halftime</button>}
            <button onClick={() => void simTo('end')}>Sim to End</button>
          </div>
        )
      }
    />
  );
}

/** The score and the person's team's numbers at halftime or before overtime. */
export function BreakMoment({
  kind,
  game,
  side,
  names,
  onContinue,
}: {
  kind: 'half' | 'overtime';
  game: HoopsGame;
  side: string;
  names: Record<string, string>;
  onContinue: () => void;
}) {
  const other = game.other(side),
    sum = (school: string, slot: number) =>
      game.team(school).roster.reduce((n, r) => n + (game.box[r.player.id]?.[slot] ?? 0), 0),
    pct = (m: number, a: number) => (a ? `${Math.round((m / a) * 100)}%` : '—');
  const eyebrow = kind === 'half' ? 'Halftime' : 'End of Regulation';
  return (
    <GraphicStage kind="court-break" label={eyebrow}>
      <GraphicEyebrow>{eyebrow}</GraphicEyebrow>
      <GraphicTitle title={`${names[side]} vs ${names[other]}`} />
      <GraphicHeroStat value={`${game.score[side]}–${game.score[other]}`} />
      <GraphicLine
        items={[
          { value: pct(sum(side, T.FGM), sum(side, T.FGA)), label: 'from the field' },
          { value: `${sum(side, T.TPM)}–${sum(side, T.TPA)}`, label: 'threes' },
          { value: sum(side, T.ORB) + sum(side, T.DRB), label: 'rebounds' },
          { value: sum(side, T.TOV), label: 'turnovers' },
        ]}
      />
      <GraphicActions
        primary={
          <button type="button" className="primary" onClick={onContinue}>
            Continue
          </button>
        }
      />
    </GraphicStage>
  );
}
