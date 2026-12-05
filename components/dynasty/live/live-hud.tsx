'use client';
// What sits over the live field (docs/LIVE_GAME.md, controls and camera). During a live play only
// the receiver icons when a throw is on, the edge markers and the score bug; before the snap the
// play clock too; on a kick the meter. Between plays the broadcast's pieces: a player card, the
// drive summary and the titles of the game's big shots. Each is drawn for a dark field in the
// display face and reads over grass and sky alike.
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SchoolLogo } from '../school-logo';
import { schoolStyle } from '../showcase';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import type { KickMeter as Meter } from '../../../lib/dynasty/live/football';
import { LEAD_REACH } from '../../../lib/dynasty/live/football-controls';
import { clockText } from '../../../lib/dynasty/live/football-director';

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : '4th');
export const periodText = (q: number) => (q <= 4 ? `${ordinal(q)}` : `OT${q > 5 ? q - 4 : ''}`);

/** The score bug: both schools with their scores, the period, the clock, the down and the
 *  timeouts each side has left. */
export function ScoreBug({
  home,
  away,
  homeScore,
  awayScore,
  quarter,
  clock,
  down,
  possession,
  timeouts,
  playClock,
  scored,
}: {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  quarter: number;
  clock: number;
  /** "3rd & 4", "1st & Goal", or empty on a kick. */
  down: string;
  possession: string;
  timeouts: Record<string, number>;
  playClock?: number | null;
  scored?: { key: number; school: string };
}) {
  const side = (name: string, score: number) => {
    const flash = scored?.school === name ? scored : undefined;
    return (
      <div
        className={'live-score-team live-score-football' + (possession === name ? ' has-ball' : '')}
        data-scored={flash ? '' : undefined}
        style={schoolStyle(name)}
      >
        <SchoolLogo name={name} size={22} />
        <b>{schoolAbbr(name)}</b>
        <strong
          key={flash ? `score-${flash.key}` : 'score'}
          className={'live-score-number' + (flash ? ' court-score-flash' : '')}
        >
          {score}
        </strong>
        {flash && <i key={`sweep-${flash.key}`} className="court-score-sweep" aria-hidden="true" />}
        <span className="live-score-to">{`TO ${timeouts[name] ?? 0}`}</span>
      </div>
    );
  };
  return (
    <div className="live-scoreboard" role="status" aria-live="off" aria-label="Score">
      {side(away, awayScore)}
      {side(home, homeScore)}
      <div className="live-score-clock">
        <span>{periodText(quarter)}</span>
        {quarter <= 4 && <strong>{clockText(clock)}</strong>}
      </div>
      {down && <span className="live-score-down">{down}</span>}
      {playClock != null && (
        <span
          className={'live-score-count' + (playClock <= 5 ? ' is-late' : '')}
          role="timer"
          aria-label="Play Clock"
        >
          {Math.max(0, Math.ceil(playClock))}
        </span>
      )}
    </div>
  );
}

export type Icon = {
  /** The button that throws to him (1 to 5). */
  n: number;
  /** Where his icon stands, in pixels, and whether it was pulled in to the frame's edge. */
  x: number;
  y: number;
  edge: boolean;
  /** What the device calls the button: a key, a pad button, or nothing on touch. */
  label: string;
};

/** Each receiver's button over his head; a man off screen gets his at the frame's edge. A click
 *  or a tap throws to him like his key: tap a bullet, hold for touch, tap twice for a lob. On a
 *  phone each icon is a 44pt button and shows no key. */
export function ReceiverIcons({
  icons,
  touch,
  local,
  onDown,
  onUp,
  onLead,
}: {
  icons: Icon[];
  touch: boolean;
  /** A pointer's spot in the stage's own box (the live field is turned on an upright phone). */
  local: (e: React.PointerEvent) => [number, number];
  onDown: (n: number, e: React.PointerEvent) => void;
  onUp: (n: number, e: React.PointerEvent) => void;
  /** A drag off the icon being held: how far, as screen x right and y up in CSS pixels. */
  onLead: (dx: number, dy: number) => void;
}) {
  // where the held icon was pressed, so a drag off it leads the throw that way
  const from = useRef<{ n: number; id: number; x: number; y: number } | null>(null);
  // the lead being dragged, drawn as a mark off the icon
  const [lead, setLead] = useState<{ n: number; dx: number; dy: number } | null>(null);
  return (
    <div className="receiver-icons">
      {icons.map((i) => (
        <button
          key={i.n}
          type="button"
          className={'receiver-icon' + (i.edge ? ' at-edge' : '') + (touch ? ' is-touch' : '')}
          style={{ left: i.x, top: i.y } as CSSProperties}
          aria-label={`Throw to receiver ${i.n}`}
          onPointerDown={(e) => {
            const [x, y] = local(e);
            from.current = { n: i.n, id: e.pointerId, x, y };
            e.currentTarget.setPointerCapture?.(e.pointerId);
            onDown(i.n, e);
          }}
          onPointerMove={(e) => {
            const f = from.current;
            if (!f || f.n !== i.n || f.id !== e.pointerId) return;
            const [x, y] = local(e),
              dx = x - f.x,
              dy = y - f.y,
              l = Math.hypot(dx, dy),
              k = l > LEAD_REACH ? LEAD_REACH / l : 1;
            setLead({ n: i.n, dx: dx * k, dy: dy * k });
            onLead(dx, -dy);
          }}
          onPointerUp={(e) => {
            from.current = null;
            setLead(null);
            onUp(i.n, e);
          }}
          onPointerCancel={(e) => {
            from.current = null;
            setLead(null);
            onUp(i.n, e);
          }}
        >
          {touch ? i.n : i.label}
          {lead?.n === i.n && Math.hypot(lead.dx, lead.dy) >= LEAD_REACH * 0.25 && (
            <i
              className="receiver-lead"
              aria-hidden
              style={{ '--lead-x': `${lead.dx}px`, '--lead-y': `${lead.dy}px` } as CSSProperties}
            />
          )}
        </button>
      ))}
    </div>
  );
}

export type Marker = {
  x: number;
  y: number;
  /** Which way it points, radians on the screen (0 right, up is negative). */
  angle: number;
  tone: 'mine' | 'threat' | 'near' | 'subject';
  /** It flashes (the quarterback the moment he throws). */
  flash?: boolean;
};

/** Arrows at the frame's edge pointing at what the frame can't hold. */
export function EdgeMarkers({ markers }: { markers: Marker[] }) {
  return (
    <div className="edge-markers" aria-hidden>
      {markers.map((m, i) => (
        <i
          key={i}
          className={'edge-marker is-' + m.tone + (m.flash ? ' is-flash' : '')}
          style={{ left: m.x, top: m.y, '--turn': `${m.angle}rad` } as CSSProperties}
        />
      ))}
    </div>
  );
}

/**
 * The kick gauge, a curved arc beside the ball at the bottom middle, in the kicking team's
 * colors. The arc fills from the bottom as the kick builds; a mark on it is the power this kick
 * needs. Under it the needle swings back across the band: gold in the middle, white either side,
 * red past them. Under pressure it trembles and the needle runs faster. On the strike it flashes
 * the grade.
 */
export function KickMeter({
  kick,
  preview,
  school,
}: {
  kick: Meter;
  /** A swipe or a stick pull still being made: the power it would give. */
  preview: number | null;
  school: string;
}) {
  // the arc sweeps from low on the left (power 0) up over the top (the kicker's full leg)
  const R = 66,
    cx = 90,
    cy = 80,
    at = (p: number) => {
      const a = Math.PI * (1.25 - 0.75 * p);
      return [cx + R * Math.cos(a), cy - R * Math.sin(a)] as const;
    },
    arc = (p: number) => {
      const steps = Math.max(2, Math.round(p * 40));
      let d = '';
      for (let i = 0; i <= steps; i++) {
        const [x, y] = at((p * i) / steps);
        d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      }
      return d;
    };
  const power = preview ?? kick.power,
    [mx, my] = at(kick.mark),
    // the band across the bottom: the needle's 0 to 1 laid across 140 px
    band = (v: number) => 20 + v * 140,
    good = [band(0.5 - kick.band), band(0.5 + kick.band)],
    perfect = [band(0.5 - kick.perfect), band(0.5 + kick.perfect)];
  return (
    <div
      className={
        'kick-gauge' + (kick.pressure ? ' is-pressure' : '') + (kick.grade ? ' is-struck' : '')
      }
      style={schoolStyle(school)}
      role="img"
      aria-label={kick.grade ? `Kick: ${kick.grade}` : 'Kick'}
    >
      <svg viewBox="0 0 180 150" aria-hidden>
        <path className="gauge-arc" d={arc(1)} />
        <path className="gauge-fill" d={arc(Math.max(0.001, Math.min(1, power)))} />
        <line
          className="gauge-mark"
          x1={mx}
          y1={my}
          x2={cx + (mx - cx) * 1.22}
          y2={cy + (my - cy) * 1.22}
        />
        <rect className="gauge-band-red" x={20} y={128} width={140} height={12} rx={3} />
        <rect
          className="gauge-band-good"
          x={good[0]}
          y={128}
          width={good[1] - good[0]}
          height={12}
        />
        <rect
          className="gauge-band-perfect"
          x={perfect[0]}
          y={128}
          width={perfect[1] - perfect[0]}
          height={12}
        />
        {kick.stage !== 'aim' && kick.stage !== 'power' && (
          <line
            className="gauge-needle"
            x1={band(kick.needle)}
            y1={122}
            x2={band(kick.needle)}
            y2={146}
          />
        )}
      </svg>
      {kick.grade && <b className={'gauge-grade is-' + kick.grade}>{kick.grade}</b>}
    </div>
  );
}

/** A player card over the hold on him after a big play: number, name, position, his game. */
export function PlayerCard({
  school,
  name,
  number,
  position,
  line,
}: {
  school: string;
  name: string;
  number: number;
  position: string;
  line: { label: string; value: string }[];
}) {
  return (
    <div className="live-card" style={schoolStyle(school)}>
      <SchoolLogo name={school} size={44} />
      <b className="live-card-number">{number}</b>
      <div className="live-card-name">
        <b>{name}</b>
        <small>{position}</small>
      </div>
      <div className="live-card-line">
        {line.map((l) => (
          <span key={l.label}>
            <small>{l.label}</small>
            <b>{l.value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/** The drive that just ended, over the next shot. */
export function DriveSummary({
  team,
  plays,
  yards,
  seconds,
}: {
  team: string;
  plays: number;
  yards: number;
  seconds: number;
}) {
  return (
    <div className="live-card drive-card" style={schoolStyle(team)}>
      <SchoolLogo name={team} size={40} />
      <div className="live-card-name">
        <b>Drive</b>
      </div>
      <div className="live-card-line">
        <span>
          <small>Plays</small>
          <b>{plays}</b>
        </span>
        <span>
          <small>Yards</small>
          <b>{yards}</b>
        </span>
        <span>
          <small>Time</small>
          <b>{clockText(seconds)}</b>
        </span>
      </div>
    </div>
  );
}

/** A broadcast title over a shot: the matchup over the stadium, a quarter ending. */
export function ShotTitle({ eyebrow, children }: { eyebrow: string; children: ReactNode }) {
  return (
    <div className="shot-title">
      <small>{eyebrow}</small>
      <div>{children}</div>
    </div>
  );
}

/** Online: the other person the screen waits on, with their school's mark, and the seconds until
 *  their staff decides for them when that is counting down. */
export function WaitOn({ school, seconds }: { school: string; seconds?: number }) {
  return (
    <div className="live-wait-on" role="status">
      <SchoolLogo name={school} size={40} />
      <b>{`Waiting on ${school}`}</b>
      {!!seconds && <span>{`Their Staff Takes Over in ${seconds}`}</span>}
    </div>
  );
}
