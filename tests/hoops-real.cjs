// Shared by the basketball tests that hold a game engine to the real game (hoops.test: the ratings
// sim's season; live-hoops-game.test: the live engine's one whole game): the real rates a body of stat lines comes
// to, the way the repo's real data (hoops/data.ts calib, Sports Reference) counts them.
const assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
const T = require(path.resolve(dir, 'hoops/types.js'));

/**
 * The league's rates from every stat line of both sides of `teamGames` team-games (a game is
 * two): a box score's lines, or each player's season. Both sides are in the lines, so the
 * defense's rebounds and twos the blocks are counted against are the league's own.
 */
function rates(lines, teamGames) {
  const t = new Array(T.LINE_LENGTH).fill(0);
  for (const s of lines) for (let i = 0; i < T.LINE_LENGTH; i++) t[i] += s[i];
  const twos = t[T.FGA] - t[T.TPA],
    // the usual possession estimate: shots, trips to the line, turnovers, less the misses the
    // offense got back
    poss =
      t[T.FGA] +
      0.4 * t[T.FTA] -
      1.07 * (t[T.ORB] / (t[T.ORB] + t[T.DRB])) * (t[T.FGA] - t[T.FGM]) +
      t[T.TOV];
  return {
    poss: poss / teamGames,
    ppg: t[T.PTS] / teamGames,
    s3: t[T.TPA] / t[T.FGA],
    p3: t[T.TPM] / t[T.TPA],
    p2: (t[T.FGM] - t[T.TPM]) / twos,
    ftr: t[T.FTA] / t[T.FGA],
    ft: t[T.FTM] / t[T.FTA],
    tov: t[T.TOV] / poss,
    orb: t[T.ORB] / (t[T.ORB] + t[T.DRB]),
    ast: t[T.AST] / t[T.FGM],
    stl: t[T.STL] / poss,
    blk: t[T.BLK] / twos,
    pf: t[T.PF] / teamGames,
  };
}

/** Each named rate within `tol` (a share) of the real game's. */
function nearReal(got, real, keys, tol) {
  for (const k of keys)
    assert.ok(
      Math.abs(got[k] / real[k] - 1) <= tol,
      `${k}: ${got[k].toFixed(4)} against the real ${real[k]}`,
    );
}

module.exports = { rates, nearReal };
