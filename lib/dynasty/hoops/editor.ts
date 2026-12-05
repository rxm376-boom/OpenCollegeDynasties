// The basketball editor: the commissioner tool for any player or high school prospect, like
// football's player editor. Identity, height, the ratings (the overall follows from them),
// potential and development trait; prospects also carry stars and the composite rating, players
// their class year. Edits are off in online leagues and posted in the news.
import type { World, Action } from '../engine';
import { newsId } from '../engine';
import type { HSport } from './types';
import { rankHoopsClass } from './recruiting';
import { sportState } from './index';
import { applyHoopsPatch, type HoopsPatch } from './player-patch';
export { applyHoopsPatch, type HoopsPatch } from './player-patch';

export function hoopsEditorAction(w: World, a: Action) {
  if (a.type !== 'hoopsEditPlayer' && a.type !== 'hoopsEditRecruit') return false;
  if (w.league) throw Error('Player edits are off in online leagues.');
  const sport = a.sport as HSport,
    s = sport === 'mbb' && sportState(w, sport);
  if (!s) throw Error('This dynasty doesn’t play that sport.');
  const patch = (a.patch || {}) as HoopsPatch;
  let detail: string;
  if (a.type === 'hoopsEditPlayer') {
    const i = s.players.findIndex((p) => p.id === a.id);
    if (i < 0) throw Error('Player not found.');
    const after = applyHoopsPatch(
      s.players[i],
      patch,
      patch.number === undefined
        ? undefined
        : s.players.filter((pl) => pl.school === s.players[i].school),
    );
    s.players[i] = after;
    detail = `${after.name} (${after.school}) updated in the player editor.`;
  } else {
    const i = s.recruits.findIndex((p) => p.id === a.id);
    if (i < 0) throw Error('Recruit not found.');
    if (s.recruits[i].player) throw Error('Edit a transfer from the player card.');
    const after = applyHoopsPatch(s.recruits[i], patch);
    s.recruits[i] = after;
    rankHoopsClass(s.recruits);
    detail = `${after.name} (${after.pos}, ${after.intl || after.state}) updated in the recruit editor.`;
  }
  w.news.unshift({
    id: newsId(w, 'hoops-editor'),
    year: w.year,
    title: 'Commissioner edit',
    detail,
  });
  w.news = w.news.slice(0, 70);
  return true;
}
