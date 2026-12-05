'use client';
// Pieces every basketball screen uses: school marks, box scores, brackets and stat tables.
import type { LiveGame as HLiveGame } from '../../../lib/dynasty/hoops/live';
import { Facts } from '../ui';
import { createContext, Fragment, useContext, type ReactNode } from 'react';
import { SchoolCell, ResultCell, useSort } from '../dense-table';
import { SchoolLogo, SchoolName } from '../school-logo';
import * as E from '../../../lib/dynasty/engine';
import type {
  Bracket,
  HBox,
  HGame,
  HPlayer,
  HSport,
  HSportState,
} from '../../../lib/dynasty/hoops/types';
import * as T from '../../../lib/dynasty/hoops/types';
import * as V from '../../../lib/dynasty/hoops/view';
import * as PO from '../../../lib/dynasty/hoops/postseason';
import * as SCH from '../../../lib/dynasty/hoops/schedule';
import * as CAL from '../../../lib/dynasty/calendar';
import { BracketBoard, type BoardGame } from '../bracket-board';
import type { PlayerAppearance } from '../../../lib/dynasty/player-appearance';
import { PlayerPortrait } from '../portrait';
import { Grade } from '../app-parts';
import '../styles/hoops.css';

/** Opens a school's card, the same one football's tables open. */
export const OpenSchool = createContext<((name: string) => void) | null>(null);
/** A school in a table that opens its card when clicked, like football's. */
export function SchoolLink({ name, children }: { name: string; children: ReactNode }) {
  const open = useContext(OpenSchool);
  return open ? (
    <button className="name-link" onClick={() => open(name)}>
      {children}
    </button>
  ) : (
    <>{children}</>
  );
}

/** A basketball rating as the shared letter-grade badge, read on football's scale. */
export function AbilityGrade({ n, large, label }: { n: number; large?: boolean; label?: string }) {
  const letter = V.abilityGrade(n);
  return <Grade letter={letter} large={large} title={(label || 'Grade') + ' ' + letter} />;
}

export type HoopsProps = {
  world: E.World;
  sport: HSport;
  run: (a: E.Action) => Promise<void>;
  busy: boolean;
  readOnly: boolean;
  setModal: (m: { title: string; body: React.ReactNode | (() => React.ReactNode) } | null) => void;
  /** Plays a game against another league member, online against them. */
  playOnline?: (live: HLiveGame) => void;
};

export function TeamName({
  s,
  name,
  seed,
  own,
  size = 22,
}: {
  s: HSportState;
  name: string;
  seed?: number;
  own?: boolean;
  size?: number;
}) {
  const rank = s.polls.length
    ? s.polls[s.polls.length - 1].teams.findIndex((e) => e.t === name) + 1
    : 0;
  return (
    <span className={'hoops-team' + (own ? ' own' : '')}>
      <SchoolLogo name={name} size={size} />
      {seed ? (
        <small className="hoops-seed">{seed}</small>
      ) : rank ? (
        <small className="hoops-seed">{rank}</small>
      ) : null}
      <span>{name}</span>
    </span>
  );
}

const BOX_COLUMNS: [string, (s: number[]) => string][] = [
  ['MIN', (s) => String(s[T.MIN])],
  ['PTS', (s) => String(s[T.PTS])],
  ['FG', (s) => `${s[T.FGM]}-${s[T.FGA]}`],
  ['3PT', (s) => `${s[T.TPM]}-${s[T.TPA]}`],
  ['FT', (s) => `${s[T.FTM]}-${s[T.FTA]}`],
  ['REB', (s) => String(s[T.ORB] + s[T.DRB])],
  ['AST', (s) => String(s[T.AST])],
  ['STL', (s) => String(s[T.STL])],
  ['BLK', (s) => String(s[T.BLK])],
  ['TO', (s) => String(s[T.TOV])],
  ['PF', (s) => String(s[T.PF])],
];
function BoxTeam({ name, lines, team }: { name: string; lines: HBox['home']; team: number[] }) {
  // the team row also counts what no one man is credited with (a shot clock turnover)
  const total = [...team];
  for (const l of lines) for (let i = 0; i < T.LINE_LENGTH; i++) total[i] += l.s[i];
  // a made-attempted column ("5-10") sorts by makes
  const box = useSort(
    lines.filter((l) => l.s[T.GP] || l.s[T.MIN]),
    {
      name: (l) => l.name,
      ...Object.fromEntries(
        BOX_COLUMNS.map(([k, f]) => [k, (l: HBox['home'][number]) => parseFloat(f(l.s)) || 0]),
      ),
    },
  );
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {box.head(<SchoolName name={name} />, 'name')}
            {BOX_COLUMNS.map(([k]) => (
              <Fragment key={k}>{box.head(k, k, 'num')}</Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {box.rows.map((l) => (
            <tr key={l.id}>
              <td>
                {`${l.name} `}
                <small>{`${l.pos}${l.starter ? ' · starter' : ''}`}</small>
              </td>
              {BOX_COLUMNS.map(([k, f]) => (
                <td key={k} className="num">
                  {f(l.s)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Team</th>
            {BOX_COLUMNS.map(([k, f]) => (
              <td key={k} className="num">
                {k === 'MIN' ? '' : f(total)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
export function BoxScore({ s, g }: { s: HSportState; g: HGame }) {
  const box = V.boxOf(s, g);
  const periods = box?.periods,
    labels = periods
      ? periods[0].map((_, i) => {
          return i < 2 ? (i ? '2nd' : '1st') : i === 2 ? 'OT' : `${i - 1}OT`;
        })
      : [];
  return (
    <div className="hoops-box">
      <p className="fine-print">
        <Facts items={[V.KIND_LABEL[g.k], g.ev, g.n ? 'Neutral site' : 'At ' + g.h]} />
      </p>
      {periods && (
        <div className="table-wrap dense-table">
          {/* fixed order: two teams by period */}
          <table>
            <thead>
              <tr>
                <th>Team</th>
                {labels.map((l) => (
                  <th key={l}>{l}</th>
                ))}
                <th>Final</th>
              </tr>
            </thead>
            <tbody>
              {[
                [g.a, periods[1], g.as],
                [g.h, periods[0], g.hs],
              ].map(([t, p, f]) => (
                <tr key={t as string}>
                  <td>
                    <TeamName s={s} name={t as string} />
                  </td>
                  {(p as number[]).map((x, i) => (
                    <td key={i} className="num">
                      {x}
                    </td>
                  ))}
                  <td className="num">
                    <b>{f as number}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {box ? (
        <>
          <p>{box.recap}</p>
          <BoxTeam name={g.a} lines={box.away} team={box.team[1]} />
          <BoxTeam name={g.h} lines={box.home} team={box.team[0]} />
        </>
      ) : null}
    </div>
  );
}

/** A bracket, one column per round. */
/** A bracket's games for the board: seeds, scores and box scores. */
function board(s: HSportState, b: Bracket, open?: (g: HGame) => void): BoardGame[] {
  const slot = (t: string | null, score?: number) => ({
    name: t,
    seed: t ? b.seeds[t] : undefined,
    score: t ? score : undefined,
  });
  // A bye is not a game: the seed already waits in its next game, as on the football board.
  return b.games
    .filter((g) => !PO.isBye(g))
    .map((g) => ({
      id: g.id,
      round: g.round,
      a: slot(g.a, g.sa),
      b: slot(g.b, g.sb),
      winner: g.w,
      next: g.next,
      slot: g.slot,
      ...(g.g !== undefined && open ? { open: () => open(s.games[g.g!]) } : {}),
    }));
}
/** A conference tournament on the bracket board. */
export function BracketView({
  s,
  b,
  user,
  open,
}: {
  s: HSportState;
  b: Bracket;
  user: string;
  open?: (g: HGame) => void;
}) {
  const list = V.rounds(b),
    last = list.length - 1,
    rounds = list.map((r, k) => ({
      round: r[0].round,
      name:
        k === last
          ? 'Final'
          : k === last - 1
            ? 'Semifinals'
            : k === last - 2
              ? 'Quarterfinals'
              : 'Round ' + (k + 1),
    }));
  return <BracketBoard rounds={rounds} games={board(s, b, open)} user={user} />;
}

/** The date a tournament round tips off, from the calendar. */
const roundDate = (s: HSportState, round: number) =>
  CAL.shortDate(
    CAL.entryDate({ at: CAL.abs(s.year, SCH.roundWeek(round)), day: SCH.roundDay(round) }),
  );

/** The national tournament: a region at a time, the Opening Round, then the National Semifinals. */
export function NcaaBracket({
  s,
  user,
  open,
  part,
  expand,
  fit,
}: {
  s: HSportState;
  user: string;
  open?: (g: HGame) => void;
  /** Opens the tournament full screen. */
  expand?: () => void;
  /** Full screen: scaled to fit, never scrolled. */
  fit?: boolean;
  /** A region (0 to 3), 'first' for the Opening Round or 'final' for the National Semifinals. */
  part: number | 'first' | 'final';
}) {
  const b = s.post.ncaa!,
    names = PO.roundNames(s.post.field),
    byId = new Map(b.games.map((x) => [x.id, x])),
    games = board(s, b, open).filter((g) => {
      const x = byId.get(g.id)!;
      return part === 'final'
        ? x.round >= 5
        : part === 'first'
          ? x.round === 0
          : x.round >= 1 && x.round <= 4 && x.region === part;
    }),
    rounds = [...new Set(games.map((g) => g.round))].map((r) => ({
      round: r,
      name: names[r],
      date: roundDate(s, r),
    }));
  return (
    <BracketBoard
      rounds={rounds}
      games={games}
      user={user}
      expand={expand}
      fit={fit}
      {...(part === 'final'
        ? {
            champion: b.champion,
            championLine: s.year + ' National Champions',
            sport: 'hoops' as const,
          }
        : {})}
    />
  );
}
/** The tournament's parts, in the order a player follows them: the regions, then the National Semifinals. */
export function ncaaParts(s: HSportState): [string, string][] {
  const b = s.post.ncaa;
  return [
    ...(b?.games.some((g) => g.round === 0)
      ? [['first', PO.ROUND_NAMES[0]] as [string, string]]
      : []),
    ...PO.REGION_NAMES.map((n, i) => [String(i), n] as [string, string]),
    ['final', 'Finals'],
  ];
}
/** The part to open first: the National Semifinals once it's set, else the player's region. */
export function ncaaStart(s: HSportState, user: string): string {
  const b = s.post.ncaa;
  if (!b) return 'final';
  if (b.games.some((g) => g.round === 5 && (g.a || g.b))) return 'final';
  const own = b.games.find((g) => g.round >= 1 && g.round <= 4 && (g.a === user || g.b === user));
  return own?.region !== undefined ? String(own.region) : '0';
}

/** Per-game season averages for a list of players. */
export function StatsTable({ players, own }: { players: HPlayer[]; own?: string }) {
  const ratio = (made: number, tried: number) => (tried ? made / tried : -1),
    { rows, head } = useSort(
      players.filter((p) => p.st[T.GP] > 0),
      {
        name: (p) => p.name,
        gp: (p) => p.st[T.GP],
        min: (p) => V.perGame(p, T.MIN),
        pts: (p) => V.perGame(p, T.PTS),
        reb: (p) => V.perGame(p, T.ORB) + V.perGame(p, T.DRB),
        ast: (p) => V.perGame(p, T.AST),
        stl: (p) => V.perGame(p, T.STL),
        blk: (p) => V.perGame(p, T.BLK),
        fg: (p) => ratio(p.st[T.FGM], p.st[T.FGA]),
        tp: (p) => ratio(p.st[T.TPM], p.st[T.TPA]),
        ft: (p) => ratio(p.st[T.FTM], p.st[T.FTA]),
      },
    );
  if (!rows.length) return <div className="empty-state">No games played yet this season.</div>;
  // a team's own table needs no highlight; a list across schools marks yours
  const mixed = players.some((p) => p.school !== own);
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {head('Player', 'name')}
            {head('GP', 'gp', 'num col-wide')}
            {head('MIN', 'min', 'num col-wide')}
            {head('PTS', 'pts', 'num')}
            {head('REB', 'reb', 'num')}
            {head('AST', 'ast', 'num')}
            {head('STL', 'stl', 'num col-wide')}
            {head('BLK', 'blk', 'num col-wide')}
            {head('FG%', 'fg', 'num col-wide')}
            {head('3P%', 'tp', 'num col-wide')}
            {head('FT%', 'ft', 'num col-wide')}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className={mixed && p.school === own ? 'own-row' : ''}>
              <td>
                {`${p.name} `}
                <small>
                  {`${p.pos} · ${V.classLabel(p)}`}
                  {!own && (
                    <>
                      {' · '}
                      <SchoolCell name={p.school} />
                    </>
                  )}
                </small>
              </td>
              <td className="num col-wide">{p.st[T.GP]}</td>
              <td className="num col-wide">{V.fmt1(V.perGame(p, T.MIN))}</td>
              <td className="num">{V.fmt1(V.perGame(p, T.PTS))}</td>
              <td className="num">{V.fmt1(V.perGame(p, T.ORB) + V.perGame(p, T.DRB))}</td>
              <td className="num">{V.fmt1(V.perGame(p, T.AST))}</td>
              <td className="num col-wide">{V.fmt1(V.perGame(p, T.STL))}</td>
              <td className="num col-wide">{V.fmt1(V.perGame(p, T.BLK))}</td>
              <td className="num col-wide">{V.pct(p.st[T.FGM], p.st[T.FGA])}</td>
              <td className="num col-wide">{V.pct(p.st[T.TPM], p.st[T.TPA])}</td>
              <td className="num col-wide">{V.pct(p.st[T.FTM], p.st[T.FTA])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A schedule list for one team, with results and box score buttons. */
export function ScheduleList({
  s,
  team,
  open,
}: {
  s: HSportState;
  team: string;
  open: (g: HGame) => void;
}) {
  const games = V.teamGames(s, team),
    // the conference tournament game ahead once the bracket is set
    next = V.nextTourneyGame(s, team);
  if (!games.length)
    return <div className="empty-state">The schedule comes out before the season.</div>;
  return (
    <div className="table-wrap dense-table">
      {/* fixed order: a schedule by date */}
      <table>
        <thead>
          <tr>
            <th className="num">Wk</th>
            <th className="col-wide">Day</th>
            <th>Opponent</th>
            <th className="col-wide">Game</th>
            <th>Result</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {games.map(({ g, i }) => {
            const r = V.result(g, team),
              opp = V.opponent(g, team);
            return (
              <tr key={i}>
                <td className="num">{SCH.seasonWeek(g.wk)}</td>
                <td className="col-wide">{V.DAYS[g.d]}</td>
                <td>
                  {V.where(g, team) === 'at' ? '@ ' : ''}
                  <TeamName s={s} name={opp} size={20} />
                </td>
                <td className="col-wide">
                  {g.ev || V.KIND_LABEL[g.k]}
                  {g.att ? <small>{`${g.att.toLocaleString()} fans`}</small> : null}
                </td>
                <td>{r ? <ResultCell win={r.won} score={r.text.slice(2)} /> : '—'}</td>
                <td className="row-actions">
                  {r && (
                    <button className="small" onClick={() => open(g)}>
                      Box Score
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {next && (
            <tr>
              <td className="num">{SCH.seasonWeek(next.wk)}</td>
              <td className="col-wide">{V.DAYS[next.d]}</td>
              <td>
                {next.where === 'at' ? '@ ' : ''}
                {next.opp ? <TeamName s={s} name={next.opp} size={20} /> : 'TBD'}
              </td>
              <td className="col-wide">{next.label}</td>
              <td>—</td>
              <td className="row-actions" />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** A fictional basketball portrait in the school's colors. */
export function HoopsPortrait({
  p,
  school,
  number,
  size = 36,
  cutout,
}: {
  p: {
    id: string;
    name: string;
    appearance?: PlayerAppearance;
    player?: { id: string; appearance?: PlayerAppearance };
  };
  school?: string | null;
  number?: number;
  size?: number;
  cutout?: boolean;
}) {
  return (
    <PlayerPortrait
      subject={{
        id: p.player?.id ?? p.id,
        name: p.name,
        appearance: p.player?.appearance ?? p.appearance,
      }}
      sport="basketball"
      school={school}
      number={number}
      size={size}
      className="hoops-portrait"
      cutout={cutout}
    />
  );
}
