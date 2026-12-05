import type { HoopsEvent, HoopsFrame, StretchSetup } from '../../../lib/dynasty/live/hoops';
import type { Break } from '../../../lib/dynasty/live/hoops-game';
import { gameSound } from '../../../lib/dynasty/sound';
import { sound } from './sound';
import { BroadcastBooth, type BroadcastCue as Cue } from './broadcast-booth';
import { HoopsCommentaryContext, type TrackedShot } from './hoops-commentary-context';

const bankUrl = '/audio/basketball/';
type Catalog = Record<string, string[]>;
const studioTakes: Catalog = { welcome: ['clips/nova/welcome.ogg'] };
const playByPlay = (topic: string, priority = 2, analysis?: string): Cue => ({
  topic,
  priority,
  analysis,
});

function shotResult(made: boolean, points: number | undefined, move: string) {
  if (points === 3) return made ? 'nova.shot.three.make.ordinary' : 'nova.shot.three.miss.ordinary';
  if (move.startsWith('dunk'))
    return made ? 'nova.shot.dunk.make.ordinary' : 'nova.shot.dunk.miss.ordinary';
  if (move.includes('layup')) {
    if (!made) return 'nova.shot.layup.miss.ordinary';
    return move === 'reverse-layup'
      ? 'nova.shot.layup.make.reverse'
      : 'nova.shot.layup.make.ordinary';
  }
  if (made && move === 'hook') return 'nova.shot.special.hook';
  if (made && move === 'floater') return 'nova.shot.special.runner';
  if (made && points === 2) return 'nova.shot.two.make.ordinary';
  return points === 2 ? 'nova.shot.two.miss.ordinary' : undefined;
}

function shotAnalysis(shot: TrackedShot | undefined, made: boolean) {
  if (shot?.cover === undefined) return;
  if (shot.cover >= 0.68) return 'ziggy.shot.hard_contest';
  if (shot.openLook && shot.cover <= 0.2)
    return made ? 'base.ziggy.analysis.shot.open' : 'ziggy.shot.quality_miss';
}

function ruleCall(e: HoopsEvent): Cue | undefined {
  switch (e.t) {
    case 'free-throw':
      return playByPlay(
        e.made ? 'nova.rule.free_throw.result.made' : 'nova.rule.free_throw.result.miss',
      );
    case 'foul':
      switch (e.kind) {
        case 'shooting':
          return playByPlay('nova.rule.shooting.whistle', 3);
        case 'technical':
          return playByPlay('nova.rule.technical.whistle', 4);
        case 'flagrant':
          return playByPlay('base.nova.rule.intentional.flagrant', 4);
        case 'offensive':
          return playByPlay('base.nova.rule.offensive.standard', 2);
        case 'loose-ball':
        case 'personal':
          return playByPlay('base.nova.rule.non_shooting.standard', 2);
      }
      return;
    case 'fouled-out':
      return playByPlay('nova.rule.foul_out.confirmed', 4, 'ziggy.foul.fouled_out');
    case 'violation':
      return playByPlay(
        e.kind === 'lane'
          ? 'base.nova.rule.violation.lane'
          : 'base.nova.rule.violation.free_throw_time',
        3,
      );
    case 'goaltending':
      return playByPlay('nova.rule.goaltend.defense', 4);
    case 'basket-interference':
      return playByPlay('nova.rule.goaltend.interference', 4);
    case 'no-basket':
      return playByPlay('base.nova.rule.goaltend.waved', 4);
    case 'turnover':
      switch (e.kind) {
        case 'travel':
          return playByPlay('nova.rule.violation.travel', 3, 'base.ziggy.analysis.turnover.dead');
        case 'shot-clock':
          return playByPlay('nova.rule.shot_clock.confirmed', 4, 'ziggy.turnover.dead_reset');
        case 'backcourt':
          return playByPlay('nova.rule.backcourt.generic', 3, 'ziggy.turnover.dead_reset');
        case 'charge':
          return playByPlay('nova.rule.offensive.charge', 4, 'ziggy.turnover.charge');
        case 'illegal-screen':
          return playByPlay('nova.rule.offensive.screen', 3, 'ziggy.foul.illegal_screen');
        case 'double-dribble':
          return playByPlay('nova.rule.violation.double', 3, 'base.ziggy.analysis.turnover.dead');
        case 'three-seconds':
          return playByPlay('base.nova.rule.violation.paint', 3);
        case 'closely-guarded':
          return playByPlay('base.nova.rule.close_guard.standard', 3);
        case 'held-ball':
          return playByPlay('nova.pos.held.whistle', 3);
        case 'out':
          return playByPlay('nova.pos.out.ruling', 2);
        default:
          return playByPlay('nova.pos.turnover.generic', 2);
      }
    default:
      return;
  }
}

const settling = ['ziggy.clock.half_setup'];
const lateClock = ['ziggy.clock.low_active'];
const closeFinish = ['ziggy.score.possessions_close', ...settling];
const deadBall = ['ziggy.breaks.dead_ball_talk'];
const atTheLine = ['ziggy.free_throw.routine'];

function roomTopics(frame: HoopsFrame | null, atBreak: boolean) {
  if (!frame || atBreak) return;
  const { phase, ball, shotClock } = frame;
  if (ball.state === 'shot' || ball.state === 'rim' || ball.state === 'loose') return;
  if (phase === 'free-throw') return ball.holder >= 0 ? atTheLine : undefined;
  if (phase === 'whistle' || (phase === 'set' && frame.inbound)) return deadBall;
  if (phase !== 'live' || ball.controller < 0 || shotClock < 3) return;
  if (shotClock <= 8) return lateClock;
  if (shotClock > 23) return;
  if (frame.period >= 2 && frame.clock <= 75) {
    const [home = 0, away = 0] = Object.values(frame.score);
    if (Math.abs(home - away) <= 6) return closeFinish;
  }
  return settling;
}

/** A client-side arena mix and two-person booth sharing the live sound preference. */
export class HoopsBroadcastAudio {
  private readonly booth = new BroadcastBooth(bankUrl, studioTakes);
  private readonly crowdSize: number;
  private shot?: TrackedShot;
  private readonly context = new HoopsCommentaryContext();
  private active = false;
  private enabled = true;
  private lastRoar = -Infinity;

  constructor(crowd: number) {
    this.crowdSize = Math.max(0.2, Math.min(1, crowd));
    document.addEventListener('visibilitychange', this.visibility);
  }

  start(setup: StretchSetup) {
    this.context.start(setup);
  }

  rewind() {
    this.context.rewind();
    this.shot = undefined;
  }

  private visibility = () => {
    if (document.hidden) this.update(null, false);
  };

  update(frame: HoopsFrame | null, active: boolean, atBreak = false, enabled = this.enabled) {
    if (!enabled) {
      if (this.enabled) {
        this.enabled = this.active = false;
        this.shot = undefined;
        this.booth.update(false);
        sound.standsOff();
      }
      return;
    }
    this.enabled = true;
    this.active = active && !document.hidden;
    this.booth.update(this.active, roomTopics(frame, atBreak));
    if (frame && this.active) {
      const cue = this.context.update(frame, atBreak);
      if (cue) this.booth.offer(cue);
    }
    const crowd = frame?.phase === 'live' ? 0.58 : frame?.phase === 'free-throw' ? 0.22 : 0.36;
    sound.stands(
      this.active ? this.crowdSize * (atBreak ? 0.23 : crowd) : 0,
      this.booth.speaking ? 0.46 : 0.78,
    );
  }

  open() {
    this.booth.offer({
      topic: 'welcome',
      priority: 3,
      followUp: playByPlay(
        'base.nova.broadcast.handoff.gameplan',
        3,
        'base.ziggy.broadcast.handoff.gameplan',
      ),
    });
  }

  replay(open: boolean, current: () => boolean) {
    const topic = open ? 'nova.broadcast.replay.opening' : 'nova.broadcast.replay.resume';
    this.booth.offer({
      ...playByPlay(topic, 3),
      maxDelayMs: open ? 2600 : 1700,
      current,
    });
  }

  gameBreak(b: Break) {
    const analysisVariants = this.context.atBreak(b);
    if (b.kind === 'half')
      this.booth.offer({
        ...playByPlay('nova.broadcast.halftime.break', 4, 'ziggy.breaks.halftime_look'),
        analysisVariants,
      });
    else if (b.kind === 'overtime' && b.period === 3)
      this.booth.offer(playByPlay('nova.clock.overtime.first', 4));
    else if (b.kind === 'final')
      this.booth.offer({ ...playByPlay('nova.score.final.decided', 5), analysisVariants });
    else if (b.kind === 'media')
      this.booth.offer(
        playByPlay('nova.rule.media_timeout.confirmed', 3, 'ziggy.breaks.media_reset'),
      );
  }

  events(events: readonly HoopsEvent[], frame: HoopsFrame) {
    if (!this.enabled || !events.length) return;
    let selected: Cue | undefined;
    let roar = 0;
    let whistle = false;
    const scorePlay = events.some((e) => e.t === 'make' || e.t === 'and-one');
    const freeThrow = events.some((e) => e.t === 'free-throw');
    for (const e of events) {
      if (e.t === 'shot') {
        const shooter = frame.players[e.by];
        const move = e.move ?? shooter?.move ?? '';
        this.shot = {
          by: e.by,
          points: e.points,
          move,
          openLook:
            !!shooter &&
            (move === 'jumper' || move === 'three') &&
            (e.nearest?.[1] ?? 0) >= 1.15 &&
            Math.hypot(shooter.vx, shooter.vz) < 0.75,
          tick: e.tick,
          clock: e.clock ?? frame.shotClock,
          x: e.relAt?.[0] ?? e.at?.[0] ?? shooter?.x,
          z: e.relAt?.[1] ?? e.at?.[1] ?? shooter?.z,
          line: e.relLine ?? e.line ?? undefined,
          releaseSpeed: e.rel?.[0] ?? undefined,
          gameClock: frame.clock,
        };
        const setup = this.context.event(e, frame, this.shot);
        if (setup && !this.booth.speaking) this.booth.offer(setup);
        continue;
      }
      if (e.t === 'contest' && this.shot?.by === e.by) {
        this.shot.cover = e.cover;
        this.shot.knock = e.went?.knock;
        this.shot.dribble = e.went?.dribble;
        this.shot.steady = e.went?.steady;
        continue;
      }
      const shot =
        'by' in e && this.shot?.by === e.by && e.tick - this.shot.tick < 240
          ? this.shot
          : undefined;
      let cue = ruleCall(e);
      switch (e.t) {
        case 'make':
        case 'miss': {
          if (freeThrow && e.t === 'make' && e.points === 1) break;
          const topic = shotResult(
            e.t === 'make',
            e.t === 'make' ? e.points : shot?.points,
            shot?.move ?? '',
          );
          cue = topic
            ? playByPlay(topic, e.t === 'make' ? 4 : 1, shotAnalysis(shot, e.t === 'make'))
            : undefined;
          if (e.t === 'make') {
            const home = e.by < 5;
            const [homeScore = 0, awayScore = 0] = Object.values(frame.score);
            const close =
              frame.period >= 2 && frame.clock < 120 && Math.abs(homeScore - awayScore) <= 4;
            roar = Math.max(roar, home ? (close ? 0.94 : e.points === 3 ? 0.75 : 0.48) : 0.16);
          }
          this.shot = undefined;
          break;
        }
        case 'iron':
          if (this.shot) this.shot.iron = true;
          break;
        case 'airball':
          cue = playByPlay('nova.shot.airball.ordinary', 2);
          this.shot = undefined;
          break;
        case 'dunk':
          cue = playByPlay('nova.shot.dunk.make.ordinary', 5);
          roar = Math.max(roar, e.by < 5 ? 0.99 : 0.25);
          break;
        case 'alley-oop':
          cue = playByPlay('nova.shot.lob.make.ordinary', 6);
          break;
        case 'and-one':
          cue = playByPlay('nova.rule.and_one.scored', 7, 'ziggy.foul.and_one');
          break;
        case 'block':
          cue = playByPlay('nova.pos.block.credited', 4, 'ziggy.shot.hard_contest');
          roar = Math.max(roar, e.by < 5 ? 0.67 : 0.16);
          break;
        case 'steal':
          cue = playByPlay('nova.pos.steal.secured', 4, 'ziggy.turnover.live_cost');
          roar = Math.max(roar, e.by < 5 ? 0.55 : 0.16);
          break;
        case 'rebound':
          cue = playByPlay(
            e.offensive ? 'nova.pos.off_rebound.secured' : 'nova.pos.def_rebound.secured',
            2,
            e.offensive
              ? 'base.ziggy.analysis.rebound.extra'
              : e.move === 'box-out'
                ? 'base.ziggy.analysis.rebound.box'
                : undefined,
          );
          break;
        case 'out':
          cue = playByPlay('nova.pos.out.ruling', 2);
          break;
        case 'held-ball':
          cue = playByPlay('nova.pos.held.whistle', 3);
          break;
        case 'timeout':
          cue = playByPlay('nova.rule.timeout.confirmed', 4, 'ziggy.breaks.dead_ball_talk');
          break;
        case 'whistle':
          whistle = true;
          break;
      }
      cue = this.context.event(e, frame, shot, cue);
      if (scorePlay && (e.t === 'foul' || e.t === 'fouled-out')) continue;
      if (cue && (!selected || cue.priority > selected.priority)) selected = cue;
    }
    const prefs = gameSound.getSnapshot();
    if (!this.active || !prefs.enabled || !prefs.effects) return;
    const now = performance.now();
    if (whistle) sound.whistle();
    if (roar && now - this.lastRoar > 2700) {
      this.lastRoar = now;
      sound.crowd(roar * this.crowdSize, 0.43);
    }
    if (selected) this.booth.offer(selected);
  }

  dispose() {
    document.removeEventListener('visibilitychange', this.visibility);
    this.booth.dispose();
    sound.standsOff();
  }
}
