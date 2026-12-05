'use client';
// The postseason bracket, drawn like a TV bracket: a column per round with its name and date,
// each game a pair of seeded team bars in the school's colors with the logo and the score, lines
// carrying each winner on to its next game, and the champion's pennant and trophy at the end.
// The football playoff (FBS and FCS), basketball's tournament and conference tournaments share it.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Maximize2 } from 'lucide-react';
import { SchoolLogo } from './school-logo';
import { schoolStyle } from './showcase';
import { contrast, schoolColors } from '../../lib/dynasty/school-colors';
import { MomentDrawing } from './champion-banner';
import { Select, Field } from './ui';
import { askConfirm } from './overlay';
import * as CAL from '../../lib/dynasty/calendar';
import * as FCS from '../../lib/dynasty/fcs';
import type { World, Action } from '../../lib/dynasty/engine';
import './styles/bracket-board.css';

export type BoardSlot = { name: string | null; seed?: number; score?: number };
export type BoardGame = {
  id: string;
  /** Round number in the bracket's own counting; rounds are drawn left to right. */
  round: number;
  a: BoardSlot;
  b: BoardSlot;
  winner?: string | null;
  /** The game the winner moves on to, and which side of it. */
  next?: string;
  slot?: 'a' | 'b';
  /** Opens the game's box score once it's played. */
  open?: () => void;
};
export type BoardRound = { round: number; name: string; date?: string };

/** A team's colors, deepening away from its text so the text only gains contrast (as the
 * calendar's matchup tiles do). */
function teamStyle(name: string | null | undefined): CSSProperties {
  if (!name) return {};
  const { ink } = schoolColors(name),
    lightInk = contrast(ink, '#000000') > contrast(ink, '#ffffff');
  return {
    ...schoolStyle(name),
    '--matchup-deep': lightInk ? 'var(--shade)' : 'var(--logo-disc)',
  } as CSSProperties;
}

/** Where each game sits: its column, and its row counted in games from the top. */
function layout(games: BoardGame[]) {
  const byId = new Map(games.map((g) => [g.id, g])),
    kids = new Map<string, BoardGame[]>();
  for (const g of games)
    if (g.next && byId.has(g.next)) kids.set(g.next, [...(kids.get(g.next) || []), g]);
  for (const list of kids.values())
    list.sort((x, y) => (x.slot === 'b' ? 1 : 0) - (y.slot === 'b' ? 1 : 0));
  const rows = new Map<string, number>();
  let leaf = 0;
  const place = (g: BoardGame): number => {
    const list = kids.get(g.id) || [];
    const row = list.length ? list.map(place).reduce((s, r) => s + r, 0) / list.length : leaf++;
    rows.set(g.id, row);
    return row;
  };
  // fixed order: a bracket reads top to bottom in seed order, so roots keep the order given
  for (const g of games) if (!g.next || !byId.has(g.next)) place(g);
  return { rows, leaves: Math.max(1, leaf), kids };
}

function Team({
  slot,
  won,
  lost,
  own,
  champ,
}: {
  slot: BoardSlot;
  won: boolean;
  lost: boolean;
  own: boolean;
  /** The champion's bar, lit along its whole run. */
  champ: boolean;
}) {
  if (!slot.name)
    return (
      // a place nobody has won yet is an empty bar: no word, no boxes
      <div className="bb-team tbd" aria-label="To be decided">
        <span className="bb-seed" />
        <span className="bb-name" />
        <span className="bb-score" />
      </div>
    );
  return (
    <div
      className={
        'bb-team' +
        (won ? ' won' : '') +
        (lost ? ' lost' : '') +
        (own ? ' own' : '') +
        (champ ? ' champ' : '')
      }
      style={teamStyle(slot.name)}
    >
      <span className="bb-seed">{slot.seed ?? ''}</span>
      <span className="bb-name">
        <span className="bb-logo">
          <SchoolLogo name={slot.name} size={30} />
        </span>
        <b>{slot.name}</b>
      </span>
      <span className="bb-score">{slot.score ?? ''}</span>
    </div>
  );
}

function Game({ g, user, champion }: { g: BoardGame; user?: string; champion?: string | null }) {
  const body = (['a', 'b'] as const).map((side) => (
    <Team
      key={side}
      slot={g[side]}
      won={!!g.winner && g.winner === g[side].name}
      lost={!!g.winner && !!g[side].name && g.winner !== g[side].name}
      own={!!user && g[side].name === user}
      champ={!!champion && g[side].name === champion}
    />
  ));
  return g.open ? (
    <button className="bracket-game" aria-label="Box score" onClick={g.open}>
      {body}
    </button>
  ) : (
    <div className="bracket-game">{body}</div>
  );
}

/** The smallest a bracket on a page is drawn to show it whole: any smaller and it scrolls. */
const PAGE_SHRINK = 0.8;

export function BracketBoard({
  rounds,
  games,
  champion,
  championLine,
  sport,
  user,
  expand,
  fit = false,
}: {
  rounds: BoardRound[];
  games: BoardGame[];
  champion?: string | null;
  /** The pennant's line under the champion's name ("2026 National Champions"). */
  championLine?: string;
  /** The trophy the bracket plays for; left out for a bracket with no trophy of its own. */
  sport?: 'football' | 'fcs' | 'hoops';
  user?: string;
  /** Opens the bracket full screen. */
  expand?: () => void;
  /** Full screen: the whole bracket scaled to fit its board, never scrolled or cut off. */
  fit?: boolean;
}) {
  const order = [...new Set(games.map((g) => g.round))].sort((a, b) => a - b),
    col = new Map(order.map((r, i) => [r, i])),
    { rows, leaves, kids } = layout(games),
    shown = rounds.filter((r) => col.has(r.round)),
    last = games.find((g) => !g.next || !games.some((x) => x.id === g.next)),
    // the round still being played, so a bracket wider than the screen opens on it
    live = order.find((r) => games.some((g) => g.round === r && !g.winner && g.a.name && g.b.name)),
    scroller = useRef<HTMLDivElement>(null),
    // which edges hide more bracket, so they fade like a strip of tabs
    [edges, setEdges] = useState({ start: false, end: false }),
    // reads the board it is handed (the scroll event's, or the effect's), never the ref, so the
    // ref stays the effect's alone to scroll
    measure = (el: HTMLElement) =>
      setEdges({
        start: el.scrollLeft > 2,
        end: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
      }),
    focus = live === undefined ? order.length : col.get(live)!,
    content = useRef<HTMLDivElement>(null),
    [scale, setScale] = useState(1),
    // full screen: what each column gains so the bracket fills the board's width too
    [wider, setWider] = useState(0);
  // Full screen: scale the whole bracket, pennant and all, to the board's size.
  useLayoutEffect(() => {
    const el = scroller.current,
      box = content.current;
    if (!fit || !el || !box) return;
    let z = 1,
      extra = 0;
    const columns = order.length;
    const apply = () => {
      const r = box.getBoundingClientRect(),
        h = r.height / z,
        // the bracket's width with its columns as designed
        w = r.width / z - columns * extra;
      if (!w || !h) return;
      // a small field grows to fill the screen, up to half again its size
      const tall = Math.min(1.5, el.clientHeight / h),
        // a bracket held by the board's height has width to spare: its columns take it, up to
        // twice their width, so names read in full and the board is filled edge to edge
        gain = Math.max(0, Math.min(256, Math.floor((el.clientWidth / tall - w) / columns))),
        next = Math.min(tall, el.clientWidth / (w + columns * gain));
      if (Math.abs(gain - extra) > 1) {
        extra = gain;
        setWider(gain);
      }
      // never larger than fits, so nothing is cut at either edge
      if (next < z || next - z > 0.005) {
        z = next;
        setScale(next);
      }
    };
    apply();
    // the board and the bracket both: logos and names that land after the first measure widen it
    const watch = new ResizeObserver(apply);
    watch.observe(el);
    watch.observe(box);
    return () => watch.disconnect();
  }, [fit, games.length, order.length]);
  // On a page: a bracket only a little wider than its board is drawn whole, a step smaller, so
  // its champion is never cut off at the edge; one far wider keeps its size and scrolls.
  useLayoutEffect(() => {
    const el = scroller.current,
      box = content.current;
    if (fit || !el || !box) return;
    let z = 1;
    const apply = () => {
      const w = box.getBoundingClientRect().width / z;
      if (!w) return;
      const whole = Math.min(1, el.clientWidth / w),
        next = whole >= PAGE_SHRINK ? whole : 1;
      if (Math.abs(next - z) > 0.005) {
        z = next;
        setScale(next);
      }
    };
    apply();
    const watch = new ResizeObserver(apply);
    watch.observe(el);
    watch.observe(box);
    return () => watch.disconnect();
  }, [fit, games.length, order.length]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || fit) return;
    // the round before the live one stays in view, so its results lead into the live games; a
    // finished bracket ends on its champion. Held while the board settles (a full screen opens
    // with an animation), until the player scrolls it.
    const apply = () => {
      // the board always starts on a whole round, its name in full at the left edge: a round
      // the board can't scroll all the way to gives way to the last one it can
      const end = el.scrollWidth - el.clientWidth,
        heads = [...el.querySelectorAll<HTMLElement>('.bb-round-head')].map((h) => h.offsetLeft),
        at = (x: number) => (x <= end ? x : (heads.filter((h) => h <= end).at(-1) ?? 0));
      // a finished bracket ends on its champion; a live one opens on the round before it
      el.scrollLeft = at(
        focus >= order.length ? Math.max(0, end) : (heads[Math.max(0, focus - 1)] ?? 0),
      );
    };
    apply();
    measure(el);
    const watch = new ResizeObserver(() => {
      apply();
      measure(el);
    });
    watch.observe(el);
    for (const child of el.children) watch.observe(child);
    const stop = () => watch.disconnect();
    el.addEventListener('pointerdown', stop, { once: true });
    el.addEventListener('wheel', stop, { once: true });
    el.addEventListener('touchstart', stop, { once: true });
    return stop;
  }, [focus, order.length, fit]);
  return (
    <div
      className={
        'bracket-board' +
        (fit ? ' fit' : '') +
        (!fit && edges.start ? ' fade-start' : '') +
        (!fit && edges.end ? ' fade-end' : '')
      }
      data-sport={sport}
      style={fit && wider ? ({ '--bb-wider': wider + 'px' } as CSSProperties) : undefined}
    >
      {expand && (
        <button
          type="button"
          className="icon-button bb-expand"
          aria-label="Full screen"
          onClick={expand}
        >
          <Maximize2 size={20} />
        </button>
      )}
      <div className="bb-scroll" ref={scroller} onScroll={(e) => measure(e.currentTarget)}>
        <div
          className="bb-content"
          ref={content}
          style={fit || scale !== 1 ? ({ zoom: scale } as CSSProperties) : undefined}
        >
          <div className="bb-field" style={{ '--w': order.length, '--h': leaves } as CSSProperties}>
            {shown.map((r) => (
              <div
                key={r.round}
                className="bb-round-head"
                style={{ '--x': col.get(r.round) } as CSSProperties}
              >
                <b>{r.name}</b>
                {r.date && <span>{r.date}</span>}
              </div>
            ))}
            {games.map((g) =>
              (kids.get(g.id) || []).map((k) => {
                const r1 = rows.get(k.id)!,
                  r2 = rows.get(g.id)!,
                  down = r2 > r1 || (r2 === r1 && k.slot === 'b');
                return (
                  <span
                    key={k.id}
                    className={
                      'bb-link' +
                      (down ? ' down' : ' up') +
                      (k.slot === 'b' ? ' to-b' : ' to-a') +
                      (k.winner ? ' done' : '')
                    }
                    style={{ '--x': col.get(k.round), '--y1': r1, '--y2': r2 } as CSSProperties}
                  />
                );
              }),
            )}
            {games.map((g) => (
              <div
                key={g.id}
                className="bb-game"
                style={{ '--x': col.get(g.round), '--y': rows.get(g.id) } as CSSProperties}
              >
                <Game g={g} user={user} champion={champion} />
              </div>
            ))}
          </div>
          {sport && last && (
            <aside className={'bb-champion' + (champion ? '' : ' open')}>
              <div className="bb-pennant" style={teamStyle(champion)}>
                {champion ? (
                  <>
                    <span className="bb-pennant-logo">
                      <SchoolLogo name={champion} size={64} />
                    </span>
                    <b>{champion}</b>
                    {championLine && <span>{championLine}</span>}
                  </>
                ) : (
                  <b>Champion</b>
                )}
              </div>
              <MomentDrawing
                art={
                  sport === 'hoops'
                    ? 'trophy-hoops'
                    : sport === 'fcs'
                      ? 'trophy-fcs'
                      : 'trophy-football'
                }
              />
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

// ---- Sim to a round -------------------------------------------------------------------------

const WARNED = 'cfb-postseason-sim-warned';
/**
 * Sims a bracket to a round: the calendar plays on to that round's date, so every game of every
 * sport before it plays too. The first time a player does it with more than one sport, the game
 * says so before it runs.
 */
export async function simBracketTo(
  w: World,
  run: (a: Action) => Promise<void>,
  bracket: CAL.PostseasonBracket,
  round: number | 'champion',
  label: string,
) {
  let warned = true;
  try {
    warned = localStorage.getItem(WARNED) === '1';
  } catch {}
  if (CAL.sportsOf(w).length > 1 && !warned) {
    if (
      !(await askConfirm({
        title: 'Sim to ' + label + '?',
        message: 'Every game on the calendar before then plays too, in both sports.',
        confirm: 'Sim',
      }))
    )
      return;
    try {
      localStorage.setItem(WARNED, '1');
    } catch {}
  }
  await run({ type: 'simulateTo', bracket, round });
}

/** The rounds of a bracket still to reach, and Champion Crowned, as Sim To targets. */
export function simTargets(w: World, bracket: CAL.PostseasonBracket, rounds: BoardRound[]) {
  return [
    ...rounds
      .filter((r) => !CAL.bracketReached(w, bracket, r.round))
      .map((r) => [String(r.round), r.name] as [string, string]),
    ['champion', 'Champion Crowned'] as [string, string],
  ];
}

/** Sim to a round of a bracket, picked from a list; `simBracketTo` runs it. */
export function SimToRound({
  world: w,
  bracket,
  rounds,
  busy,
  run,
  children,
}: {
  world: World;
  bracket: CAL.PostseasonBracket;
  rounds: BoardRound[];
  busy: boolean;
  run: (a: Action) => Promise<void>;
  /** The bracket's other actions (the player's game to play), after Sim. */
  children?: ReactNode;
}) {
  const targets = simTargets(w, bracket, rounds);
  if (CAL.bracketReached(w, bracket, Infinity)) return null;
  return (
    <form
      className="field-row bb-sim"
      onSubmit={async (e) => {
        e.preventDefault();
        const to = String(new FormData(e.currentTarget).get('to')),
          label = targets.find(([k]) => k === to)?.[1] ?? '';
        await simBracketTo(w, run, bracket, to === 'champion' ? to : Number(to), label);
      }}
    >
      <Field label="Sim To">
        <Select name="to" defaultValue={targets[0][0]}>
          {targets.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <button type="submit" disabled={busy}>
        Sim
      </button>
      {children}
    </form>
  );
}

/** The football playoff's date for each round, from the calendar. */
export function footballRoundDate(w: World, round: number, fcs = false) {
  const week = fcs ? CAL.footballWeek(FCS.roundWeek(w, round)) : CAL.playoffRoundWeek(w, round);
  return CAL.shortDate(CAL.weekDay(w.year, week));
}
