'use client';
// The postseason bracket full screen, in the champion's (or the top seed's) colors: it opens on
// its own when a field is set and when a champion is crowned, whoever is in it, and a player
// opens it from Home and from the bracket screens.
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import type * as M from '../../lib/dynasty/moments';
import type { PostseasonBracket } from '../../lib/dynasty/calendar';
import * as PO from '../../lib/dynasty/hoops/postseason';
import { gameSound } from '../../lib/dynasty/sound';
import { BracketBoard } from './bracket-board';
import { footballBoard } from './playoff-board';
import { NcaaBracket, ncaaParts, ncaaStart } from './hoops/common';
import { GraphicActions, GraphicEyebrow, GraphicStage, GraphicTitle } from './graphic';
import { schoolStyle } from './showcase';
import { Tabs } from './tabs';

/** The bracket's name on the graphic. */
export const BRACKET_NAME: Record<PostseasonBracket, string> = {
  fbs: 'National Playoff',
  fcs: 'FCS Playoff',
  mbb: 'National Tournament',
};

/** What the bracket stands at: its year, field, champion, the round being played and the
 * school whose colors the stage takes. */
function standing(w: E.World, which: PostseasonBracket) {
  if (which === 'mbb') {
    const s = w.hoops?.mbb,
      b = s?.post.ncaa,
      names = s ? PO.roundNames(s.post.field) : [],
      live = b?.games.some((g) => g.w) ? b.games.find((g) => g.a && g.b && !g.w) : undefined,
      top = b ? Object.entries(b.seeds).sort((x, y) => x[1] - y[1])[0]?.[0] : undefined;
    return {
      year: s?.year ?? w.year,
      size: b ? Object.keys(b.seeds).length : 0,
      champion: b?.champion ?? null,
      round: live ? names[live.round] : undefined,
      lead: b?.champion ?? top ?? w.user,
    };
  }
  const board = footballBoard(w, which === 'fcs'),
    live = board.games.some((g) => g.winner)
      ? board.games.find((g) => g.a.name && g.b.name && !g.winner)
      : undefined;
  return {
    year: w.year,
    size: board.field.length,
    champion: board.champion ?? null,
    round: live ? board.rounds.find((r) => r.round === live.round)?.name : undefined,
    lead: board.champion ?? board.field[0] ?? w.user,
  };
}

/** The bracket full screen. From a moment it reads Continue; opened by the player it
 * reads Close. */
export function BracketStage({
  world: w,
  which,
  moment,
  done,
  skip,
  last = true,
}: {
  world: E.World;
  which: PostseasonBracket;
  moment?: M.Moment;
  done: () => void;
  skip?: () => void;
  last?: boolean;
}) {
  const st = standing(w, which),
    crowned = moment ? moment.kind === 'champion' : !!st.champion,
    user = w.commissioner ? undefined : w.user,
    s = w.hoops?.mbb,
    [part, setPart] = useState(() =>
      !s?.post.ncaa ? 'final' : crowned ? 'final' : ncaaStart(s, w.user),
    );
  useEffect(() => {
    if (moment) gameSound.play(moment.kind === 'champion' ? 'champion' : 'reveal');
  }, [moment]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [done]);
  const title =
    moment?.title ??
    (st.champion ? `${st.champion} wins it all` : st.round ? st.round : `The field of ${st.size}`);
  const football = which !== 'mbb' ? footballBoard(w, which === 'fcs') : null;
  return (
    <GraphicStage
      kind={'kind-bracket bracket-stage' + (crowned ? ' is-crowned' : '')}
      label={title}
      style={schoolStyle(moment?.school ?? st.lead)}
      tone={crowned ? 'gold' : 'lit'}
    >
      <>
        <GraphicEyebrow>{moment?.eyebrow ?? `${st.year} ${BRACKET_NAME[which]}`}</GraphicEyebrow>
        <GraphicTitle title={title} />
        {football ? (
          <BracketBoard
            rounds={football.rounds}
            games={football.games}
            champion={football.champion}
            championLine={football.championLine}
            sport={football.sport}
            user={user}
            fit
          />
        ) : s?.post.ncaa ? (
          <div className="bracket-stage-hoops">
            <Tabs
              level={3}
              label="Tournament part"
              value={part}
              onChange={setPart}
              items={ncaaParts(s)}
            />
            <NcaaBracket
              s={s}
              user={user ?? ''}
              part={part === 'first' || part === 'final' ? part : Number(part)}
              fit
            />
          </div>
        ) : null}
        <GraphicActions
          secondary={moment && !last && skip && <button onClick={skip}>Skip All</button>}
          primary={
            <button className="primary" onClick={done} autoFocus>
              {`${moment ? 'Continue' : 'Close'} `}
              <ArrowRight size={17} />
            </button>
          }
        />
      </>
    </GraphicStage>
  );
}

let open: ((which: PostseasonBracket | null) => void) | null = null;

/** Opens a bracket full screen; the app's `BracketStageHost` shows it. */
export function openBracketStage(which: PostseasonBracket) {
  open?.(which);
}

/** Shows the bracket `openBracketStage` asks for. */
export function BracketStageHost({ world }: { world: E.World }) {
  const [which, setWhich] = useState<PostseasonBracket | null>(null);
  useEffect(() => {
    open = setWhich;
    return () => {
      if (open === setWhich) open = null;
    };
  }, []);
  if (!which) return null;
  return <BracketStage world={world} which={which} done={() => setWhich(null)} />;
}
