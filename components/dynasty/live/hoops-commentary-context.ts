import {
  HOOP_X,
  type HoopsEvent,
  type HoopsFrame,
  type StretchSetup,
} from '../../../lib/dynasty/live/hoops';
import type { Break } from '../../../lib/dynasty/live/hoops-game';
import { DEFENSES } from '../../../lib/dynasty/live/hoops-plays';
import type { BroadcastCue } from './broadcast-booth';

export type TrackedShot = {
  by: number;
  points: number;
  move: string;
  openLook: boolean;
  cover?: number;
  tick: number;
  clock?: number;
  x?: number;
  z?: number;
  knock?: number;
  dribble?: number;
  steady?: number;
  iron?: boolean;
  line?: number;
  releaseSpeed?: number;
  gameClock?: number;
};

type Pass = Extract<HoopsEvent, { t: 'pass' }> & {
  x: number;
  z: number;
  toZ: number;
  depthAtRelease: number;
  separationAtRelease: number;
  pressured: boolean;
};
const cueFor = (topic: string, priority = 0, analysisVariants?: string[]): BroadcastCue => ({
  topic,
  priority,
  analysisVariants,
  maxDelayMs: 1500,
});
const stats = () => ({
  points: 0,
  made: 0,
  threes: 0,
  attempts: 0,
  assisted: 0,
  boards: 0,
  offensive: 0,
  turnovers: 0,
  freeThrows: 0,
  paint: 0,
  bench: 0,
});
const side = (slot: number) => (slot < 5 ? 0 : 1);
const numberCue = (fact: string, value: number) => `nova.values.${fact}.${value}`;
const gap = (a: number[], team: number) => a[team] - a[1 - team];
const directionAtBall = (f: HoopsFrame, school: string) => f.ball.x * f.attack[school];
const timeouts = new Set(['timeout', 'whistle', 'out', 'foul', 'turnover']);

export class HoopsCommentaryContext {
  private teams = [stats(), stats()];
  private starters?: Set<string>;
  private trackingFullGame = false;
  private firstScore?: number[];
  private highLead = [0, 0];
  private pass?: Pass;
  private lastPass?: Pass;
  private passingRead = -Infinity;
  private clockRead = '';
  private period = 1;
  private points = new Map<string, number>();
  private lastCompletedShot?: TrackedShot;
  private previousLineup = new Set<string>();
  private freeThrows?: StretchSetup['freeThrows'];
  private announcedFreeThrow = false;
  private freeThrowsTaken = 0;
  private fatigueRead = -Infinity;
  private recentTimeout = -Infinity;
  private runSide = -1;
  private runPoints = 0;
  private lastScoreClock = [1200, 1200];
  private lastScorePeriod = [1, 1];
  private lastScoreRun = 0;
  private lastScoreSide = -1;
  private passed = false;
  private lastBoard?: { tick: number; by: number; offensive: boolean };
  private lastFreeThrow?: { tick: number; by: number; made: boolean };
  private takeoff?: Extract<HoopsEvent, { t: 'takeoff' }>;
  private lastScreen?: Extract<HoopsEvent, { t: 'screen' }>;
  private lastTurnover?: { tick: number; team: number };
  private lastRejectedEntry?: { tick: number; team: number };
  private lastLateFreeThrow = [0, 0];
  private stopsSinceLate = [0, 0];
  private lastFrame?: HoopsFrame;

  start(setup: StretchSetup) {
    this.freeThrows = setup.freeThrows;
    this.announcedFreeThrow = false;
    this.freeThrowsTaken = 0;
    this.pass = undefined;
    this.lastPass = undefined;
    this.lastScreen = undefined;
    this.takeoff = undefined;
  }

  update(f: HoopsFrame, atBreak: boolean) {
    this.lastFrame = f;
    const scores = Object.values(f.score);
    if (!this.firstScore) {
      this.firstScore = scores;
      this.trackingFullGame = f.period === 1 && f.clock === 1200 && scores.every((n) => n === 0);
      if (this.trackingFullGame) this.starters = new Set(f.players.map((p) => p.id));
    }
    const beganPeriod = f.period !== this.period;
    this.period = f.period;
    this.highLead[0] = Math.max(this.highLead[0], scores[0] - scores[1]);
    this.highLead[1] = Math.max(this.highLead[1], scores[1] - scores[0]);

    if (!this.previousLineup.size) this.previousLineup = new Set(f.players.map((p) => p.id));
    else if (
      (f.phase === 'set' || f.phase === 'whistle') &&
      f.players.some((p) => !this.previousLineup.has(p.id))
    ) {
      this.previousLineup = new Set(f.players.map((p) => p.id));
      return cueFor(
        'nova.rule.substitution.committed',
        1,
        f.tick - this.recentTimeout < 300 ? ['ziggy.breaks.sub_timeout'] : [],
      );
    }
    if (
      f.phase === 'free-throw' &&
      this.freeThrows &&
      !this.announcedFreeThrow &&
      f.ball.holder >= 0
    ) {
      const ft = this.freeThrows;
      this.announcedFreeThrow = true;
      const team = side(f.ball.holder),
        lead = gap(scores, team);
      const color = ['ziggy.free_throw.routine'];
      if (ft.oneAndOne) color.push('ziggy.free_throw.one_and_one');
      if (!ft.oneAndOne && !ft.then && ft.count === 1) color.push('ziggy.free_throw.last_live');
      if (ft.count === 2 && lead === -2) color.push('ziggy.free_throw.need_both');
      if (lead === -1) color.push('ziggy.free_throw.one_ties');
      if (lead === 3 && f.period >= 2 && f.clock < 45) color.push('ziggy.free_throw.late_extend');
      return cueFor(
        !ft.oneAndOne && ft.count === 1
          ? 'nova.rule.free_throw.setup.last'
          : 'nova.rule.free_throw.setup.first',
        1,
        color,
      );
    }
    if (beganPeriod && f.period === 2) return cueFor('nova.clock.period_start.second', 2);
    if (atBreak) return;
    if (this.pass && f.tick - this.pass.tick > 90) this.pass = undefined;
    if (this.pass && f.ball.state === 'held' && f.ball.holder === this.pass.to) {
      const action = this.pass;
      this.pass = undefined;
      const color = this.completedPass(action, f);
      const skip = Math.abs(action.z - action.toZ) >= 9 && action.z * action.toZ < 0;
      if (!color.length && !skip && !action.throwIn && f.tick - this.passingRead < 480) return;
      this.passingRead = f.tick;
      return cueFor(
        action.throwIn
          ? 'nova.play.inbound.completed'
          : skip
            ? 'nova.play.pass.skip'
            : 'nova.play.pass.completed',
        0,
        color,
      );
    }
    if (f.phase !== 'live' || !f.control) return;
    const key = `${f.period}:${Math.floor(f.clock / 16)}`;
    if (this.clockRead === key) return;
    if (
      this.trackingFullGame &&
      f.period >= 2 &&
      f.tick - this.fatigueRead >= 3000 &&
      f.players.some((p, i) => this.starters?.has(p.id) && f.players[i].energy < 0.31)
    ) {
      this.fatigueRead = f.tick;
      return { ...cueFor('ziggy.personnel.tired_core'), color: true };
    }
    const team = Object.keys(f.score).indexOf(f.control);
    if (team < 0) return;
    const lead = gap(scores, team);
    const variants = [];
    const short = f.shotClock > 0 && f.shotClock <= 10 && f.clock > f.shotClock;
    if (
      f.period === 1 &&
      f.clock >= 31 &&
      f.clock <= 47 &&
      f.shotClock >= 22 &&
      directionAtBall(f, f.control) > 2
    )
      variants.push('ziggy.clock.two_for_one');
    if (short) variants.push('ziggy.clock.low_active');
    const finalClock = f.clock > 0 && f.clock <= 60;
    const finalHold = finalClock && f.clock <= 22 && f.shotClock >= f.clock;
    if (finalHold) variants.push('ziggy.clock.last_hold');
    if (f.period === 1 && f.clock > 30 && f.clock <= 60) variants.push('ziggy.clock.half_setup');
    if (f.period >= 2 && f.clock < 80 && lead > 0 && lead <= 8 && f.shotClock > 10)
      variants.push('ziggy.clock.protect_lead');
    if (f.period >= 2 && f.clock > 24 && f.clock < 75 && lead < 0 && lead >= -8)
      variants.push('ziggy.clock.trail_quick');
    if (!variants.length && !finalClock) return;
    this.clockRead = key;
    return {
      ...cueFor(
        short
          ? numberCue('visible_shot_clock', Math.ceil(f.shotClock))
          : numberCue('end_of_period', Math.ceil(f.clock)),
        0,
        variants,
      ),
      variants: short ? ['nova.clock.possession.low'] : undefined,
      maxDelayMs: 650,
    };
  }

  private completedPass(p: Pass, f: HoopsFrame) {
    const result: string[] = [];
    const target = f.players[p.to];
    const direction = f.attack[f.control];
    const opponents = f.players.filter((d) => side(d.slot) !== side(p.to));
    const nearest = Math.min(...opponents.map((d) => Math.hypot(d.x - target.x, d.z - target.z)));
    const held = f.tick - p.tick;
    const opponent = Object.keys(f.score)[1 - side(p.to)];
    const defense = DEFENSES[f.calls[opponent]?.defense];
    const rim = direction * HOOP_X;
    const rimDistance = Math.abs(target.x - rim);
    const corner = Math.abs(target.z) >= 6.4 && rimDistance <= 3.8;
    const highPost = rimDistance >= 3 && rimDistance <= 5.4 && Math.abs(target.z) <= 1.8;
    const first = this.lastPass;
    const cross = Math.abs(p.z - target.z) >= 8 && p.z * target.z < 0;
    if (!p.throwIn && held < 66) {
      if (cross && p.pressured && nearest > 1.6)
        result.push('ziggy.ball.skip_reception', 'ziggy.ball.reverse_under_pressure');
      if (
        corner &&
        first?.to === p.from &&
        p.tick - first.tick <= 100 &&
        nearest > Math.max(1.7, first.separationAtRelease + 0.55)
      )
        result.push('ziggy.ball.extra_corner');
      if (defense?.kind === 'zone' && corner && nearest >= 2 && cross)
        result.push('ziggy.scheme.corner_zone');
      if (
        highPost &&
        target.x * direction > p.x * direction + 2 &&
        nearest < 2.4 &&
        opponents.filter((d) => Math.hypot(d.x - target.x, d.z - target.z) < 3).length >= 2
      ) {
        result.push('ziggy.ball.high_post');
        if (defense?.kind === 'zone') result.push('ziggy.scheme.high_post_zone');
      }
      if (
        defense?.kind === 'press' &&
        p.x * direction < 0 &&
        p.pressured &&
        target.x * direction > 1 &&
        (target.x - p.x) * direction > 6 &&
        nearest >= 1.8
      ) {
        if (Math.abs(target.z) <= 2.6) result.push('ziggy.scheme.relief_middle');
        if (opponents.filter((d) => d.x * direction < target.x * direction - 1).length >= 3)
          result.push('ziggy.scheme.throw_over');
      }
      if (
        p.why?.path === 'drive-picked' &&
        Math.abs(p.z) >= 5 &&
        Math.abs(target.z) >= 4.5 &&
        Math.abs(target.x - rim) <= 2.8
      )
        result.push('ziggy.ball.baseline_receiver');
      if (
        this.lastRejectedEntry?.team === side(p.to) &&
        p.tick - this.lastRejectedEntry.tick <= 130 &&
        rimDistance <= 3.5 &&
        Math.abs(target.z) <= 2.6 &&
        p.depthAtRelease > 4.5
      )
        result.push('ziggy.ball.post_reentry');
      const screen = this.lastScreen;
      if (
        screen &&
        screen.by !== p.from &&
        screen.by !== p.to &&
        p.tick - screen.tick <= 85 &&
        screen.on === p.near?.d &&
        nearest >= 1.8
      )
        result.push('ziggy.screen.off_screen_window');
      if (
        this.lastTurnover?.team === 1 - side(p.to) &&
        p.tick - this.lastTurnover.tick < 220 &&
        p.x * direction < 0 &&
        target.x * direction > 4 &&
        opponents.filter((d) => d.x * direction > target.x * direction).length <= 1
      )
        result.push('ziggy.turnover.live_cost');
      if (
        target.move === 'cut' &&
        target.vx * direction > 2.1 &&
        p.depthAtRelease > 4 &&
        rimDistance < 4 &&
        nearest >= 1.4 &&
        opponents.some(
          (d) => d.x * direction < target.x * direction - 1 && Math.abs(d.z - target.z) < 2,
        )
      )
        result.push('ziggy.offball.backdoor');
      const rimX = direction * HOOP_X;
      if (
        Math.abs(p.x - rimX) < 3.1 &&
        Math.abs(p.z) < 2.45 &&
        (Math.abs(target.z) > 4 || Math.abs(target.x - rimX) > 5.6) &&
        p.pressured &&
        nearest > 1.6
      )
        result.push('ziggy.ball.paint_kick');
      if (
        this.lastPass &&
        p.from === this.lastPass.to &&
        p.tick - this.lastPass.tick <= 150 &&
        this.lastPass.z * target.z < 0 &&
        Math.abs(this.lastPass.z - target.z) >= 8 &&
        nearest > 1.6
      )
        result.push('ziggy.ball.early_swing');
      if (
        this.lastBoard &&
        !this.lastBoard.offensive &&
        this.lastBoard.by === p.from &&
        p.tick - this.lastBoard.tick < 96 &&
        (target.x - p.x) * direction >= 4
      )
        result.push('ziggy.glass.outlet_start');
      if (
        direction &&
        p.x * direction < 1 &&
        (target.x - p.x) * direction > 7 &&
        opponents.filter((d) => (d.x - target.x) * direction > 1).length <= 1
      )
        result.push('ziggy.transition.lead_pass');
    }
    p.separationAtRelease = nearest;
    this.lastPass = p;
    return result;
  }

  rewind() {
    this.trackingFullGame = false;
    this.pass = this.lastPass = undefined;
    this.takeoff = this.lastScreen = undefined;
    this.lastTurnover = this.lastRejectedEntry = undefined;
  }

  event(
    e: HoopsEvent,
    f: HoopsFrame,
    shot?: TrackedShot,
    call?: BroadcastCue,
  ): BroadcastCue | undefined {
    const scores = Object.values(f.score);
    const slot = 'by' in e ? e.by : -1;
    const team = side(Math.max(0, slot));
    const p = f.players[slot];
    const stats = this.teams[team];
    const late = f.period > 1 && f.clock <= 120;
    const close = Math.abs(scores[0] - scores[1]) <= 3;
    const color = [];
    const variants = [];
    switch (e.t) {
      case 'takeoff':
        this.takeoff = e;
        return;
      case 'pass-uncaught': {
        const target = e.to !== undefined ? f.players[e.to] : undefined;
        const school = Object.keys(f.score)[team];
        if (
          target &&
          Math.abs(target.x - f.attack[school] * HOOP_X) <= 3.5 &&
          Math.abs(target.z) < 2.5
        )
          this.lastRejectedEntry = { tick: e.tick, team };
        if (e.move?.includes('lob') && target) return cueFor('nova.shot.lob.miss.uncaught', 2);
        return;
      }
      case 'tip':
        return cueFor('nova.pos.tip.opening', 2);
      case 'pass': {
        const player = f.players[e.from],
          target = f.players[e.to];
        if (player && target && !e.picked) {
          this.pass = {
            ...e,
            x: player.x,
            z: player.z,
            toZ: target.z,
            depthAtRelease: Math.abs(player.x - Object.values(f.attack)[side(e.from)] * HOOP_X),
            separationAtRelease: 0,
            pressured: f.players.some(
              (d) =>
                side(d.slot) !== side(e.from) && Math.hypot(d.x - player.x, d.z - player.z) <= 1.3,
            ),
          };
        }
        return;
      }
      case 'screen':
        this.lastScreen = e;
        return cueFor('nova.play.screen.set', 0);
      case 'beat': {
        if (!p) return;
        const direction = Object.values(f.attack)[team];
        const baseline = Math.abs(p.z) > 5 && p.x * direction > 6;
        if (baseline) return cueFor('nova.play.drive.baseline');
        if (Math.abs(p.z) < 2.4)
          return cueFor('nova.play.drive.middle', 0, ['ziggy.matchup.quick_first_step']);
        return;
      }
      case 'call':
        if (e.call.startsWith('set:')) return cueFor('nova.play.callset.set');
        return;
      case 'shot':
        stats.attempts++;
        this.passed =
          !!this.lastPass && this.lastPass.to === e.by && e.tick - this.lastPass.tick < 70;
        if (shot) {
          this.lastCompletedShot = shot;
          if (this.takeoff?.by === e.by && e.tick - this.takeoff.tick < 45) {
            shot.line = this.takeoff.line;
            shot.releaseSpeed = this.takeoff.v;
          }
          if (shot.gameClock !== undefined && shot.gameClock <= 1 && f.period >= 1)
            return cueFor('nova.clock.buzzer.release', 2);
          if (shot.points === 3) {
            const corner =
              shot.z !== undefined && Math.abs(shot.z) > 6.4 && Math.abs(shot.x ?? 0) >= 10;
            const deep = shot.line !== undefined && shot.line >= 1.2;
            return cueFor(
              corner
                ? 'nova.shot.three.attempt.corner'
                : deep
                  ? 'nova.shot.three.attempt.deep'
                  : 'nova.shot.three.attempt.ordinary',
            );
          }
          if (shot.move === 'fadeaway') return cueFor('nova.shot.two.attempt.fadeaway');
          if (shot.move.includes('tip-in')) return cueFor('nova.shot.tip.attempt.live');
          if (shot.move === 'reverse-layup') return cueFor('nova.shot.layup.attempt.reverse');
          if (shot.move.includes('layup')) return cueFor('nova.shot.layup.attempt.ordinary');
          if (shot.move === 'jumper') return cueFor('nova.shot.two.attempt.ordinary');
        }
        return;
      case 'make':
      case 'miss': {
        if (shot?.clock !== undefined && shot.clock <= 2.5) color.push('ziggy.shot.rushed_clock');
        if (shot?.gameClock !== undefined && shot.gameClock <= 1 && f.clock <= 0.15)
          variants.push(e.t === 'make' ? 'nova.clock.buzzer.made' : 'nova.clock.buzzer.missed');
        if (shot?.move.includes('tip-in')) {
          variants.push(
            e.t === 'make'
              ? 'nova.shot.tip.make.second_chance'
              : 'nova.shot.tip.miss.second_chance',
          );
          if (e.t === 'make' && this.lastBoard?.by === e.by && e.tick - this.lastBoard.tick <= 85)
            color.push('ziggy.rim.second_jump');
        }
        if (
          shot?.move === 'jumper' &&
          (shot.releaseSpeed ?? 0) >= 1.1 &&
          (shot.steady ?? 0) >= 0.83 &&
          shot.dribble &&
          e.t === 'make'
        )
          variants.push('nova.shot.two.make.pull_up');
        if (shot?.openLook && this.passed && (shot.cover ?? 1) < 0.25)
          color.push('ziggy.shot.open_catch', 'ziggy.shot.catch_to_release');
        if (shot?.move === 'floater' && (shot.cover ?? 1) < 0.4)
          color.push('ziggy.rim.soft_floater');
        if (shot?.dribble && (shot.steady ?? 0) > 0.8 && shot.move === 'jumper')
          color.push('ziggy.shot.dribble_balance');
        if (e.t !== 'make') {
          if (shot && shot.move.includes('layup') && (shot.cover ?? 0) >= 0.65)
            color.push('ziggy.rim.rim_protection');
          if (shot?.iron && shot.points === 3) variants.push('nova.shot.three.miss.iron');
          if (shot?.iron && shot.move === 'jumper') variants.push('nova.shot.two.miss.rim');
          break;
        }
        stats.points += e.points;
        if (p && this.trackingFullGame)
          this.points.set(p.id, (this.points.get(p.id) ?? 0) + e.points);
        if (shot?.knock && shot.knock > 0.25 && shot.move.includes('layup'))
          color.push('ziggy.rim.contact_balance');
        if (shot?.move === 'reverse-layup' && (shot.cover ?? 0) >= 0.38)
          color.push('ziggy.rim.reverse');
        if (shot && (shot.cover ?? 0) >= 0.68 && shot.move === 'jumper')
          variants.push('nova.shot.special.hard_contest');
        if (e.assist >= 0 && e.points > 1) variants.push('nova.shot.assist.credited');
        if (this.starters && p && !this.starters.has(p.id)) stats.bench += e.points;
        if (shot && p) {
          const facing = Object.values(f.attack)[team];
          if (
            e.points === 2 &&
            Math.abs((shot.x ?? p.x) - facing * HOOP_X) <= 3.1 &&
            Math.abs(p.z) < 2.45
          )
            stats.paint += 2;
        }
        if (e.points >= 2) {
          stats.made++;
          if (e.points === 3) stats.threes++;
          if (e.assist >= 0) stats.assisted++;
        }
        const margin = gap(scores, team),
          previously = margin - e.points;
        if (!margin && previously < 0)
          variants.push('nova.score.context.tie', numberCue('tied_score', scores[team]));
        if (margin > 0) variants.push(numberCue('current_margin', margin));
        if (e.points === 3 && Math.abs(shot?.z ?? 0) > 6.4 && Math.abs(shot?.x ?? 0) >= 10)
          variants.push('nova.shot.three.make.corner');
        if (e.points === 3 && late && previously < 0 && margin === 0)
          variants.push('nova.shot.three.make.late_tie');
        if (e.points === 3 && late && previously < 0 && margin > 0)
          variants.push('nova.shot.three.make.late_lead');
        if (e.points === 2 && late && margin === 0 && shot?.move === 'jumper')
          variants.push('nova.shot.two.make.tied_late');
        if (margin > 0 && previously < 0) variants.push('nova.score.context.lead');
        if (margin > 0 && previously < 0 && this.highLead[1 - team] >= 8)
          color.push('ziggy.score.lead_flip');
        if (margin > 0 && this.highLead[1 - team] >= 12 && previously <= 0)
          variants.push('nova.score.comeback.full');
        if (previously < -3 && margin < 0 && this.highLead[1 - team] + margin >= 6)
          color.push('ziggy.score.shrinking');
        if (late && close && scores[0] + scores[1] > 20)
          color.push('ziggy.score.possessions_close');
        const sameHalf = this.lastScorePeriod[team] === f.period;
        if (sameHalf && this.lastScoreClock[team] - f.clock >= 240 && stats.attempts >= 8)
          color.push('ziggy.score.drought');
        this.lastScoreClock[team] = f.clock;
        this.lastScorePeriod[team] = f.period;
        this.runPoints = this.runSide === team ? this.runPoints + e.points : e.points;
        this.runSide = team;
        if (this.runPoints >= 8 && this.runPoints % 3 <= 1) {
          color.push('ziggy.score.unanswered');
          variants.push('nova.score.run.unanswered', numberCue('unanswered', this.runPoints));
          if (margin > 8 && previously > 0) color.push('ziggy.score.pulling_away');
          if (f.period === 1 && margin <= 8) color.push('ziggy.score.early_swing');
          if (
            p &&
            this.starters &&
            !this.starters.has(p.id) &&
            f.players.filter((x) => side(x.slot) === team && !this.starters!.has(x.id)).length >= 3
          )
            color.push('ziggy.score.bench_run');
        }
        if (p && this.trackingFullGame && (this.points.get(p.id) ?? 0) >= 10)
          variants.push(numberCue('scoring_total', this.points.get(p.id)!));
        this.lastScoreRun = this.runPoints;
        this.lastScoreSide = team;
        break;
      }
      case 'rebound':
        stats.boards++;
        if (e.offensive) stats.offensive++;
        if (
          this.lastFreeThrow &&
          !this.lastFreeThrow.made &&
          e.tick - this.lastFreeThrow.tick < 150
        ) {
          if (e.move === 'box-out') color.push('ziggy.glass.free_throw_box');
          variants.push(
            e.offensive ? 'nova.pos.ft_rebound.offense' : 'nova.pos.ft_rebound.defense',
          );
        }
        if (!e.offensive && e.move === 'box-out') color.push('ziggy.glass.defensive_inside');
        if (
          !e.offensive &&
          e.from !== undefined &&
          e.from >= 4.5 &&
          this.lastCompletedShot?.points === 3 &&
          e.tick - this.lastCompletedShot.tick < 220
        )
          color.push('ziggy.glass.long_board');
        if (e.offensive && stats.offensive >= 4) color.push('ziggy.glass.second_chance_pattern');
        if ((e.near?.[1] ?? 0) >= 2) color.push('ziggy.glass.scramble_secure');
        if (e.offensive && e.boxed && e.rounds?.some((round) => round[2] === 1))
          color.push('ziggy.glass.lost_box');
        if (
          e.offensive &&
          e.at &&
          this.lastCompletedShot?.z !== undefined &&
          Math.abs(e.at[1]) >= 0.9 &&
          Math.abs(this.lastCompletedShot.z) >= 2 &&
          e.at[1] * this.lastCompletedShot.z < 0 &&
          Math.hypot(...(e.vel ?? [0, 0])) > 1
        )
          color.push('ziggy.glass.offensive_weakside');
        if (!e.offensive && late && close) this.stopsSinceLate[team]++;
        this.lastBoard = { tick: e.tick, by: e.by, offensive: e.offensive };
        break;
      case 'free-throw': {
        if (e.made) {
          stats.freeThrows++;
          stats.points++;
          if (late && close && gap(scores, team) > 0) this.lastLateFreeThrow[team]++;
          if (p && this.starters && !this.starters.has(p.id)) stats.bench++;
          if (p && this.trackingFullGame) this.points.set(p.id, (this.points.get(p.id) ?? 0) + 1);
          this.runPoints = this.runSide === team ? this.runPoints + 1 : 1;
          this.runSide = team;
          this.lastScoreClock[team] = f.clock;
          this.lastScorePeriod[team] = f.period;
        }
        this.freeThrowsTaken++;
        if (this.freeThrows?.oneAndOne && this.freeThrowsTaken === 1 && !e.made)
          color.push('ziggy.free_throw.front_end_miss');
        if (
          this.freeThrows?.count === 2 &&
          this.freeThrowsTaken === 2 &&
          this.lastFreeThrow?.by === e.by &&
          e.tick - this.lastFreeThrow.tick < 400
        )
          color.push('ziggy.free_throw.trip_complete');
        else color.push('ziggy.free_throw.routine');
        if (late && gap(scores, team) === (e.made ? 0 : -1))
          color.push('ziggy.free_throw.one_ties');
        this.lastFreeThrow = { tick: e.tick, by: e.by, made: e.made };
        break;
      }
      case 'foul':
        if (p && e.kind !== 'technical' && e.kind !== 'flagrant')
          variants.push(numberCue('team_fouls', Object.values(f.teamFouls)[team]));
        if (
          f.players.filter((p, i) => side(p.slot) === team && f.players[i].fouls >= 3).length >= 2
        )
          color.push('ziggy.numbers.foul_distribution');
        if (e.kind === 'loose-ball' && this.lastBoard && e.tick - this.lastBoard.tick < 100)
          color.push('ziggy.foul.loose_ball');
        if (p && p.fouls === 4 && late && close) color.push('ziggy.foul.late_trouble');
        if (p && p.fouls === 3 && f.period === 1 && f.clock > 240)
          color.push('ziggy.foul.early_trouble');
        if (e.kind === 'shooting' && e.how === 'reach' && shot && e.tick > shot.tick)
          color.push('ziggy.foul.late_reach');
        break;
      case 'turnover':
        stats.turnovers++;
        if (e.kind === 'lost-ball') color.push('ziggy.turnover.bad_handle');
        if (e.kind === 'bad-pass') variants.push('nova.pos.turnover.bad_pass');
        break;
      case 'steal':
        this.lastTurnover = { tick: e.tick, team: 1 - team };
        if (late && close) this.stopsSinceLate[team]++;
        if (e.touch && (this.pass || this.lastPass)) {
          const attempted = this.pass ?? this.lastPass!;
          if (e.tick - attempted.tick < 75) {
            variants.push('nova.pos.interception.pass');
            if (attempted.z * attempted.toZ < 0 && Math.abs(attempted.z - attempted.toZ) >= 9)
              color.push('ziggy.turnover.skip_pick');
          }
        }
        break;
      case 'out':
        if (
          e.by >= 0 &&
          e.ball !== Object.keys(f.score)[team] &&
          e.got?.move.includes('catch') &&
          e.line !== undefined &&
          e.line <= 0 &&
          e.bumped !== undefined
        )
          color.push('ziggy.turnover.squeezed_out');
        if (
          e.by >= 0 &&
          e.ball === Object.keys(f.score)[1 - team] &&
          this.lastFrame?.control === e.ball
        )
          variants.push('nova.pos.out.retained');
        if (
          e.by >= 0 &&
          e.ball === Object.keys(f.score)[1 - team] &&
          e.how === 'feet' &&
          e.bumped !== undefined
        )
          color.push('ziggy.turnover.squeezed_out');
        break;
      case 'timeout': {
        this.recentTimeout = e.tick;
        const calling = Object.keys(f.score).indexOf(e.team);
        if (calling >= 0 && this.lastScoreSide !== calling && this.lastScoreRun >= 8)
          color.push('ziggy.breaks.stop_run');
        if (late && close && f.clock > 2) color.push('ziggy.breaks.late_draw');
        break;
      }
    }
    if (timeouts.has(e.t) || e.t === 'steal') this.pass = undefined;
    if (!call) return;
    if ((e.t === 'make' || e.t === 'rebound' || e.t === 'timeout') && this.trackingFullGame)
      color.push(...this.statAngles());
    return { ...call, variants, analysisVariants: color };
  }

  private statAngles() {
    const a = this.teams[0],
      b = this.teams[1];
    const result = [];
    if (Math.abs(a.boards - b.boards) >= 5) result.push('ziggy.numbers.rebound_margin');
    if (Math.abs(a.turnovers - b.turnovers) >= 4) result.push('ziggy.numbers.turnover_margin');
    if (Math.abs(a.paint - b.paint) >= 10) result.push('ziggy.numbers.paint_edge');
    if (this.teams.some((s) => s.threes >= 5 && s.threes * 3 >= s.points * 0.42))
      result.push('ziggy.numbers.three_volume');
    if (this.teams.some((s) => s.assisted >= 8 && s.assisted >= s.made * 0.68))
      result.push('ziggy.numbers.assist_pattern');
    if (this.teams.some((s) => s.bench >= 10 && s.bench >= s.points * 0.24))
      result.push('ziggy.numbers.bench_points');
    if (this.teams.some((s) => s.freeThrows >= 8 && s.freeThrows >= s.points * 0.25))
      result.push('ziggy.numbers.line_share');
    return result;
  }

  atBreak(b: Break) {
    const scores = Object.values(this.lastFrame?.score ?? {});
    const topics = [];
    if (b.kind === 'half') {
      if (Math.abs(scores[0] - scores[1]) <= 4 && scores.every((n) => n >= 18))
        topics.push('ziggy.recap.close_half');
      const leader = scores[0] > scores[1] ? 0 : 1;
      if (
        this.trackingFullGame &&
        gap(scores, leader) >= 10 &&
        this.teams[leader].turnovers + 3 <= this.teams[1 - leader].turnovers
      )
        topics.push('ziggy.recap.controlled_half');
      if (
        this.trackingFullGame &&
        gap(scores, leader) >= 6 &&
        this.teams[leader].paint - this.teams[1 - leader].paint >= 12
      )
        topics.push('ziggy.recap.interior_half');
      if (this.trackingFullGame) topics.push(...this.statAngles());
    } else if (b.kind === 'final') {
      if (this.period > 2 && scores[0] !== scores[1]) topics.push('ziggy.recap.finish_ot');
      const winner = scores[0] > scores[1] ? 0 : 1;
      if (scores[0] !== scores[1] && this.highLead[1 - winner] >= 10)
        topics.push('ziggy.recap.finish_comeback');
      if (this.trackingFullGame) {
        const team = this.teams[winner],
          other = this.teams[1 - winner];
        if (team.offensive >= other.offensive + 3 && team.turnovers <= other.turnovers - 3)
          topics.push('ziggy.recap.finish_possessions');
        if (
          this.stopsSinceLate[winner] >= 3 &&
          this.stopsSinceLate[winner] > this.stopsSinceLate[1 - winner]
        )
          topics.push('ziggy.recap.finish_stops');
        if (this.lastLateFreeThrow[winner] >= 3 && gap(scores, winner) <= 8)
          topics.push('ziggy.recap.finish_line');
        topics.push(...this.statAngles());
      }
    }
    return topics;
  }
}
