import * as T from '../../../lib/dynasty/hoops/types';
import type { HoopsFrame } from '../../../lib/dynasty/live/hoops';
import type { HoopsGame } from '../../../lib/dynasty/live/hoops-game';
import { basketballPortrait } from './basketball-lineup';
import type { BoxScoreData, StatValue } from './box-score-data';
import { GameBoxScore } from './game-box-score';

const minutes = (seconds: number): StatValue => {
  const total = Math.round(seconds);
  return {
    text: `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`,
    sort: seconds,
  };
};

const shooting = (made: number, attempts: number): StatValue => ({
  text: `${made}–${attempts}`,
  sort: made * 1000 + attempts,
});

const percentage = (made: number, attempts: number): StatValue => {
  if (!attempts) return { text: '—', sort: -1 };
  const ratio = (made / attempts) * 100;
  return { text: `${ratio.toFixed(1)}%`, sort: ratio };
};

const lineScore = (line: number[]) => ({
  pts: line[T.PTS],
  reb: line[T.ORB] + line[T.DRB],
  orb: line[T.ORB],
  drb: line[T.DRB],
  ast: line[T.AST],
  stl: line[T.STL],
  blk: line[T.BLK],
  tov: line[T.TOV],
  pf: line[T.PF],
  fg: shooting(line[T.FGM], line[T.FGA]),
  fgp: percentage(line[T.FGM], line[T.FGA]),
  three: shooting(line[T.TPM], line[T.TPA]),
  threep: percentage(line[T.TPM], line[T.TPA]),
  ft: shooting(line[T.FTM], line[T.FTA]),
  ftp: percentage(line[T.FTM], line[T.FTA]),
});

const MIN = { key: 'min', label: 'MIN', title: 'Minutes Played' };
const PTS = { key: 'pts', label: 'PTS', title: 'Points' };
const REB = { key: 'reb', label: 'REB', title: 'Rebounds' };
const PF = { key: 'pf', label: 'PF', title: 'Personal Fouls' };

export function basketballScoringLeader({ away, home }: ReturnType<HoopsGame['boxScore']>) {
  const [first, second] = [...away.rows, ...home.rows].sort(
    (a, b) => b.line[T.PTS] - a.line[T.PTS],
  );
  if (!first || first.line[T.PTS] <= 0 || first.line[T.PTS] === second?.line[T.PTS]) return;
  const { player, line } = first;
  return {
    label: 'Scoring Leader',
    name: player.name,
    school: player.school,
    figures: [
      { label: 'Points', value: String(line[T.PTS]) },
      { label: 'Rebounds', value: String(line[T.ORB] + line[T.DRB]) },
      { label: 'Assists', value: String(line[T.AST]) },
    ],
  };
}

export function BasketballBoxScore({ game, frame }: { game: HoopsGame; frame?: HoopsFrame }) {
  const { away, home } = game.boxScore(frame);
  const periodCount = Math.max(2, home.byPeriod.length);
  const periods = Array.from({ length: periodCount }, (_, i) =>
    i < 2 ? `${i + 1}H` : `${i - 1}OT`,
  );
  const rows: BoxScoreData['categories'][number]['rows'] = [away, home].flatMap((team) =>
    [...team.rows]
      .sort((a, b) => Number(b.starts) - Number(a.starts))
      .map(({ player, number, secondsPlayed, line }) => ({
        id: player.id,
        name: player.name,
        school: team.school,
        number,
        position: player.pos,
        overall: player.ovr,
        portrait: basketballPortrait(player, number),
        values: { ...lineScore(line), min: minutes(secondsPlayed) },
      })),
  );
  const left = lineScore(away.total);
  const right = lineScore(home.total);
  const compare = (label: string, key: keyof typeof left) => ({
    label,
    away: left[key],
    home: right[key],
  });
  const teamScore = ({ school, score, byPeriod }: typeof away) => ({
    school,
    score,
    byPeriod: periods.map((_, i) => byPeriod[i] ?? null),
  });
  const data: BoxScoreData = {
    teams: [teamScore(away), teamScore(home)],
    periods,
    comparison: [
      compare('Field Goals', 'fg'),
      compare('Field Goal %', 'fgp'),
      compare('Three-Pointers', 'three'),
      compare('Free Throws', 'ft'),
      compare('Rebounds', 'reb'),
      compare('Offensive Rebounds', 'orb'),
      compare('Assists', 'ast'),
      compare('Steals', 'stl'),
      compare('Blocks', 'blk'),
      compare('Turnovers', 'tov'),
      compare('Personal Fouls', 'pf'),
    ],
    categories: [
      {
        id: 'overview',
        label: 'Overview',
        columns: [
          MIN,
          PTS,
          REB,
          { key: 'ast', label: 'AST', title: 'Assists' },
          { key: 'tov', label: 'TO', title: 'Turnovers', wide: true },
          PF,
        ],
        rows,
      },
      {
        id: 'shooting',
        label: 'Shooting',
        columns: [
          PTS,
          { key: 'fg', label: 'FG', title: 'Field Goals' },
          { key: 'fgp', label: 'FG%', title: 'Field Goal Percentage', wide: true },
          { key: 'three', label: '3PT', title: 'Three-Pointers' },
          { key: 'threep', label: '3PT%', title: 'Three-Point Percentage', wide: true },
          { key: 'ft', label: 'FT', title: 'Free Throws' },
          { key: 'ftp', label: 'FT%', title: 'Free Throw Percentage', wide: true },
        ],
        rows,
      },
      {
        id: 'defense',
        label: 'Defense',
        columns: [
          REB,
          { key: 'orb', label: 'OREB', title: 'Offensive Rebounds', wide: true },
          { key: 'drb', label: 'DREB', title: 'Defensive Rebounds', wide: true },
          { key: 'stl', label: 'STL', title: 'Steals' },
          { key: 'blk', label: 'BLK', title: 'Blocks' },
          PF,
        ],
        rows,
      },
    ],
  };
  return <GameBoxScore data={data} />;
}
