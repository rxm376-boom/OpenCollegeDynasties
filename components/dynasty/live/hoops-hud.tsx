// What the live basketball screen draws over the court: the scorebug, the shot meter over the
// shooter, the inbound count, the teammates' pass buttons and the markers for anyone off the
// edge, the call menu, and the caption under a crew shot. Everything reads engine frames; none
// of it decides anything.
import type * as H from '../../../lib/dynasty/live/hoops';
import { MENU_NAMES, teammateLabels, type Menu } from '../../../lib/dynasty/live/hoops-input';
import {
  glyph,
  keyName,
  type Device,
  type KeyMap,
  type Slot,
} from '../../../lib/dynasty/live/pad-input';
import { Pips } from '../ui';
import { LivePlayCall } from './live-play-call';
import type { DefenseTag, FoulCall, ScorePop } from './hoops-feedback';

type ScreenPoint = { x: number; y: number };
export type FeedbackOnCourt = {
  score?: ScorePop & { screen?: ScreenPoint };
  defense?: DefenseTag & { screen: ScreenPoint };
  foul?: FoulCall;
};

export type TeamBug = { school: string; abbr: string; color: string };

const CONTROL_GUIDE = [
  ['west', 'Shoot', 'Steal'],
  ['south', 'Pass', 'Switch'],
  ['north', 'Lob', 'Jump'],
  ['rt', 'Sprint', 'Sprint'],
] as const;

/** The controls for this side of the ball, labeled for the device in use. */
export function CourtControlGuide({
  offense,
  device,
  keys,
  teammates,
}: {
  offense: boolean;
  device: Device;
  keys: KeyMap;
  teammates: boolean;
}) {
  const move =
    device === 'keyboard'
      ? [keys.moveUp, keys.moveLeft, keys.moveDown, keys.moveRight]
          .map(([code]) => keyName(code ?? ''))
          .join(' ')
      : 'Left Stick';
  const labels = teammates ? teammateLabels(device, keys).filter(Boolean) : [];
  return (
    <dl
      className="court-control-guide"
      aria-label={offense ? 'Offense controls' : 'Defense controls'}
    >
      <div>
        <dt>Move</dt>
        <dd>
          <kbd>{move}</kbd>
        </dd>
      </div>
      {CONTROL_GUIDE.map(([slot, attack, defense]) => (
        <div key={slot}>
          <dt>{offense ? attack : defense}</dt>
          <dd>
            <kbd>{glyph(device, slot, keys)}</kbd>
          </dd>
        </div>
      ))}
      {!!labels.length && (
        <div>
          <dt>{offense ? 'Pass to teammate' : 'Switch defender'}</dt>
          <dd>
            <kbd>
              {device !== 'keyboard' && `${glyph(device, 'lb', keys)} + `}
              {labels.join(' / ')}
            </kbd>
          </dd>
        </div>
      )}
    </dl>
  );
}

/** The game clock: minutes and seconds, tenths in the last minute. */
export function clockText(s: number) {
  if (s < 60) return `${Math.max(0, Math.floor(s * 10) / 10).toFixed(1)}`;
  const m = Math.floor(s / 60),
    sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}
export function periodText(p: number) {
  return p === 1 ? '1st' : p === 2 ? '2nd' : p === 3 ? 'OT' : `${p - 2}OT`;
}

/** The scorebug: both schools, the score, the half, the clock and the shot clock (hidden once
 *  the game clock is shorter), timeouts left, the bonus and the possession arrow. */
export function Scorebug({
  frame,
  teams,
  timeouts,
  arrow,
  scorePop,
}: {
  frame: H.HoopsFrame;
  teams: [TeamBug, TeamBug];
  timeouts: Record<string, number>;
  arrow: string;
  scorePop?: ScorePop;
}) {
  const shot = frame.shotClock < frame.clock;
  return (
    <div className="live-scoreboard" role="status" aria-live="off" aria-label="Score">
      {[teams[1], teams[0]].map((t, i) => {
        const flash = scorePop?.school === t.school ? scorePop : undefined;
        const fouls = frame.teamFouls[t.school] ?? 0,
          other = teams[i].school,
          // the bonus is the other team's fouls
          bonus =
            (frame.teamFouls[other] ?? 0) >= 10
              ? 'Bonus+'
              : (frame.teamFouls[other] ?? 0) >= 7
                ? 'Bonus'
                : '';
        return (
          <div
            key={t.school}
            className={'live-score-team' + (frame.possession === t.school ? ' has-ball' : '')}
            data-scored={flash ? '' : undefined}
            style={{ '--team': t.color } as React.CSSProperties}
          >
            <b>{t.abbr}</b>
            <strong
              key={flash ? `score-${flash.key}` : 'score'}
              className={'live-score-number' + (flash ? ' court-score-flash' : '')}
            >
              {frame.score[t.school] ?? 0}
            </strong>
            {flash && (
              <i key={`sweep-${flash.key}`} className="court-score-sweep" aria-hidden="true" />
            )}
            <span className="live-score-to">{`TO ${timeouts[t.school] ?? 0}`}</span>
            {bonus && <span className="live-score-bonus">{bonus}</span>}
            {arrow === t.school && (
              <span className="live-score-arrow" role="img" aria-label="Possession Arrow">
                {i === 0 ? '◂' : '▸'}
              </span>
            )}
            <span className="sr-only">{`${fouls} team fouls`}</span>
          </div>
        );
      })}
      <div className="live-score-clock">
        <span>{periodText(frame.period)}</span>
        <strong>{clockText(frame.clock)}</strong>
      </div>
      {shot && (
        <span
          className={'live-score-count' + (frame.shotClock <= 5 ? ' is-late' : '')}
          role="timer"
          aria-label="Shot Clock"
        >
          {Math.ceil(frame.shotClock)}
        </span>
      )}
    </div>
  );
}

/** Scoring, rulings and defensive plays each have a distinct shape on the live court. */
export function CourtPlayFeedback({
  feedback,
  teams,
}: {
  feedback?: FeedbackOnCourt;
  teams: readonly TeamBug[];
}) {
  const { score, defense, foul } = feedback ?? {};
  const accent = (school?: string) =>
    ({ '--team': teams.find((team) => team.school === school)?.color }) as React.CSSProperties;
  return (
    <>
      {score?.screen && (
        <div
          key={score.key}
          className="court-points-pop"
          data-points={score.points}
          style={{ ...accent(score.school), left: score.screen.x, top: score.screen.y }}
          aria-hidden="true"
        >
          <span className="court-points-face">
            <span>+</span>
            {score.points}
          </span>
        </div>
      )}
      {defense && (
        <div
          key={defense.key}
          className="court-defense-tag"
          data-play={defense.label.toLowerCase()}
          style={{ ...accent(defense.school), left: defense.screen.x, top: defense.screen.y }}
          aria-hidden="true"
        >
          {defense.label}
        </div>
      )}
      <LivePlayCall
        call={foul && { ...foul, title: foul.label, detail: foul.player }}
        accent={foul && accent(foul.school)}
      />
    </>
  );
}

const GRADE_TEXT: Record<H.Release, string> = {
  perfect: 'Perfect',
  good: 'Good',
  early: 'Early',
  late: 'Late',
  'very-early': 'Very Early',
  'very-late': 'Very Late',
};

/**
 * The shot meter over the shooter: it fills as he rises, the window he has to let go in is
 * marked on it (wider for a better, more open shooter), and once he lets go it shows how the
 * release was timed. The one meter in the game: it times a person's release, it never shows
 * data.
 */
export function ShotMeter({
  timing,
  tick,
  at,
}: {
  timing: H.Meter;
  tick: number;
  /** Where it stands on the screen, in CSS pixels. */
  at: { x: number; y: number };
}) {
  const span = timing.ideal + timing.good + 8 - timing.start,
    pos = (t: number) => Math.max(0, Math.min(1, (t - timing.start) / span)),
    now = timing.at >= 0 ? timing.at : tick;
  return (
    <div
      className={'shot-meter' + (timing.grade ? ' is-' + timing.grade : '')}
      style={
        {
          '--meter-x': `${at.x}px`,
          '--meter-y': `${at.y}px`,
          '--release-fill': pos(now),
          '--release-good-from': pos(timing.ideal - timing.good),
          '--release-good-to': pos(timing.ideal + timing.good),
          '--release-best-from': pos(timing.ideal - timing.perfect - 0.5),
          '--release-best-to': pos(timing.ideal + timing.perfect + 0.5),
        } as React.CSSProperties
      }
      aria-hidden={!timing.grade}
    >
      <span className="shot-meter-window" />
      <span className="shot-meter-best" />
      <span className="shot-meter-fill" />
      <span className="shot-meter-cursor" />
      {timing.grade && <b className="shot-meter-grade">{GRADE_TEXT[timing.grade]}</b>}
    </div>
  );
}

/** The referee's five-second count by the inbounder: five pips. */
export function InboundCount({ seconds, at }: { seconds: number; at: { x: number; y: number } }) {
  return (
    <div className="court-count" style={{ left: at.x, top: at.y }}>
      <Pips value={Math.min(5, Math.max(0, Math.floor(seconds)))} max={5} />
    </div>
  );
}

/** A direct pass or defender selection button, anchored to the player or edge of the view. */
export function PlayerMarker({
  number,
  label,
  at,
  edge,
  offense,
  onPick,
}: {
  number: number;
  label: string;
  at: { x: number; y: number };
  edge: boolean;
  offense: boolean;
  onPick?: () => void;
}) {
  return (
    <button
      type="button"
      className={'court-marker' + (edge ? ' at-edge' : '')}
      style={{ left: at.x, top: at.y }}
      onClick={onPick}
      aria-label={`${offense ? 'Pass to' : 'Switch to'} #${number}${label ? ` (${label})` : ''}`}
    >
      <span aria-hidden="true">{label || number}</span>
    </button>
  );
}

const PICK: Slot[] = ['south', 'east', 'west', 'north', 'rb'];

/** A call menu: the options on the face buttons (or keys, or taps). */
export function CallMenu({
  menu,
  device,
  keys,
  onPick,
}: {
  menu: Menu;
  device: Device;
  keys: KeyMap;
  onPick: (i: number) => void;
}) {
  const start = menu.page * PICK.length,
    shown = menu.options.slice(start, start + PICK.length);
  return (
    <div className="court-menu" role="menu" aria-label={MENU_NAMES[menu.kind]}>
      <b className="court-menu-title">{MENU_NAMES[menu.kind]}</b>
      {shown.map((o, i) => (
        <button
          key={o.call}
          type="button"
          role="menuitem"
          className="court-menu-item"
          onClick={() => onPick(start + i)}
        >
          {device !== 'touch' && <kbd>{glyph(device, PICK[i], keys)}</kbd>}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The words under a crew shot: a starter's name, the call, the break. */
export function ShowCaption({ text }: { text: string }) {
  return (
    <div className="court-caption" role="status">
      {text}
    </div>
  );
}
