'use client';
// A real basketball game from the schedule, played live over the whole screen: both teams as the
// world has them, on the home school's own floor (or the event's neutral one). When it ends the
// record goes to the world, which plays it again and keeps the result (lib/dynasty/hoops/live.ts);
// a game quit part way keeps nothing and is played fresh the next time.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type * as E from '../../../lib/dynasty/engine';
import * as HL from '../../../lib/dynasty/hoops/live';
import type { HSport } from '../../../lib/dynasty/hoops/types';
import { HoopsGame } from '../../../lib/dynasty/live/hoops-game';
import type * as H from '../../../lib/dynasty/live/hoops';
import { Tape } from '../../../lib/dynasty/live/hoops-record';
import { LiveLink } from '../../../lib/dynasty/live/live-link';
import HoopsWorker from '../../../lib/dynasty/live/hoops-worker?worker';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import { schoolColors } from '../../../lib/dynasty/school-colors';
import { brandOf, campusSpec, neutralCampus } from '../campus/from-world';
import type { CampusSpec } from '../campus/spec';
import { luminance, type Brand } from '../campus/textures';
import { HoopsLiveGame } from './hoops-live-game';
import type { TeamBug } from './hoops-hud';
import { askConfirm } from '../overlay';
import '../styles/live-game.css';

/** The game on the floor: the runner, the person's tape, and the live worker it plays on. */
type Play = {
  game: HoopsGame;
  tape: Tape;
  link: LiveLink<H.HoopsFrame, H.HoopsEvent, H.StretchResult>;
};

/** The home team wears white; the visitors their darker color. */
const HOME_JERSEY = '#f2f1ec';

type MatchResult =
  | { run: (a: E.Action) => Promise<void>; onResult?: never }
  | { run?: never; onResult: (score: Record<string, number>) => void };

export default function HoopsMatch({
  world,
  sport,
  live,
  run,
  onResult,
  initialLoading,
  close,
}: {
  initialLoading?: ReactNode;
  world: E.World;
  sport: HSport;
  live: HL.LiveGame;
  close: () => void;
} & MatchResult) {
  // the game is built once from the world as it stood when the game opened
  const opts = useMemo(() => HL.liveOptions(world, live), []); // eslint-disable-line react-hooks/exhaustive-deps
  const side = opts.people[0];
  const [play, setPlay] = useState<Play | null>(null);
  const [floor, setFloor] = useState<{ spec: CampusSpec; brand: Brand } | null>(null);
  /** The final on its way to the world: sending it, then sent and waiting on the new world. */
  const [saving, setSaving] = useState<'sending' | 'sent' | null>(null);
  // the final reads the game as it is now
  const playRef = useRef(play);
  useEffect(() => {
    playRef.current = play;
  }, [play]);
  const sending = useRef(false);

  /** The final is submitted once at a time. */
  const finish = async () => {
    const p = playRef.current;
    if (!p || sending.current) return;
    sending.current = true;
    if (!run) {
      onResult(p.game.score);
      close();
      return;
    }
    setSaving('sending');
    await run({ type: 'hoopsLive', sport, key: live.key, record: p.tape.record(p.game) });
    setSaving('sent');
  };
  // the world answers: the game is in it (done), or it isn't and the person can try again
  useEffect(() => {
    if (saving !== 'sent') return;
    if (!HL.playable(world, sport, live.key)) {
      close();
      return;
    }
    let alive = true;
    void askConfirm({
      title: 'The Final Didn’t Save',
      message: 'Try again now, or the game starts over the next time you play it.',
      confirm: 'Try Again',
    }).then((again) => {
      if (!alive) return;
      sending.current = false;
      setSaving(null);
      if (again) void finish();
      else close();
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saving, world]);

  useEffect(() => {
    let alive = true;
    const spec = live.neutral
      ? neutralCampus(live.ev || 'Neutral Site')
      : campusSpec(world, live.home);
    void brandOf(spec).then((brand) => alive && setFloor({ spec, brand }));
    // the game is built after the wait is on screen; its stretches play on the live worker
    const link = new LiveLink<H.HoopsFrame, H.HoopsEvent, H.StretchResult>(new HoopsWorker());
    const t = setTimeout(() => {
      const next = { game: new HoopsGame(opts), tape: new Tape(side), link };
      if (!alive) return;
      playRef.current = next;
      setPlay(next);
    }, 30);
    return () => {
      alive = false;
      clearTimeout(t);
      link.dispose();
    };
    // the game opens once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bug = (school: string): TeamBug => {
    const c = schoolColors(school);
    return { school, abbr: schoolAbbr(school), color: c.primary };
  };
  const away = schoolColors(live.away);
  const jersey =
    luminance(away.primary) <= luminance(away.secondary) ? away.primary : away.secondary;

  return (
    <div className="court-stage">
      {(!play || !floor) && initialLoading ? (
        initialLoading
      ) : !play || !floor || saving ? (
        <div className="court-wait" role="status">
          <span className="spinner" aria-hidden="true" />
          {saving ? 'Saving the Final' : 'Heading to the Arena'}
        </div>
      ) : (
        <HoopsLiveGame
          game={play.game}
          tape={play.tape}
          link={play.link}
          side={side}
          spec={floor.spec}
          brand={floor.brand}
          teams={[bug(live.home), bug(live.away)]}
          jerseys={[HOME_JERSEY, jersey]}
          names={{ [live.home]: live.home, [live.away]: live.away }}
          introLabel={run ? live.ev : 'Quick Play'}
          initialLoading={initialLoading}
          onQuit={close}
          onFinal={() => void finish()}
        />
      )}
    </div>
  );
}
