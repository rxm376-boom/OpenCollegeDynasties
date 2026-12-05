import type { HoopsEvent, HoopsFrame, StretchResult } from '../../../lib/dynasty/live/hoops';
import type { V3 } from '../../../lib/dynasty/live/view-camera';

type Timed = { key: number; tick: number; until: number };
export type ScorePop = Timed & { points: 1 | 2 | 3; school: string; attack: 1 | -1; by: number };
export type DefenseTag = Timed & { label: 'Block' | 'Steal'; school: string; at: V3 };
export type FoulCall = Timed & {
  kind: 'foul' | 'and-one';
  label: string;
  school?: string;
  player?: string;
  award?: string;
};
export type CourtFeedback = { score?: ScorePop; defense?: DefenseTag; foul?: FoulCall };

type Foul = Extract<HoopsEvent, { t: 'foul' }>;
const foulLabels: Record<Foul['kind'], string> = {
  shooting: 'Shooting Foul',
  personal: 'Personal Foul',
  offensive: 'Offensive Foul',
  'loose-ball': 'Loose Ball Foul',
  technical: 'Technical Foul',
  flagrant: 'Flagrant Foul',
  double: 'Double Foul',
};

const SCORE_MS = 1050;
const DEFENSE_MS = 950;
const FOUL_MS = 2100;

export class HoopsFeedback {
  private key = 0;
  private score?: ScorePop;
  private defense?: DefenseTag;
  private foul?: FoulCall;
  private pendingFoul = false;

  constructor(
    private readonly playerName: (id: string) => string | undefined,
    private readonly teams: readonly [string, string],
    private readonly schoolAbbr: (school: string) => string | undefined,
  ) {}

  private timing(tick: number, until: number): Timed {
    return { key: ++this.key, tick, until };
  }

  record(events: readonly HoopsEvent[], frame: HoopsFrame, now: number) {
    if (!events.length) return false;
    let changed = false;
    const freeThrow = events.find((e) => e.t === 'free-throw');
    const foul = events.find((e) => e.t === 'foul');
    for (const e of events) {
      const p = 'by' in e ? frame.players[e.by] : undefined;
      const school = p && this.teams[p.slot < 5 ? 0 : 1];
      if (e.t === 'make' || (e.t === 'free-throw' && e.made)) {
        // Some feeds include a one-point make alongside the free-throw result.
        if (e.t === 'make' && e.points === 1 && freeThrow?.by === e.by) continue;
        if (!school || frame.attack[school] === undefined) continue;
        this.score = {
          ...this.timing(e.tick, now + SCORE_MS),
          points: e.t === 'make' ? e.points : 1,
          school,
          attack: frame.attack[school],
          by: e.by,
        };
        changed = true;
      } else if (e.t === 'no-basket' && this.score?.by === e.by) {
        this.score = undefined;
        changed = true;
      } else if ((e.t === 'block' || e.t === 'steal') && p && school) {
        this.defense = {
          ...this.timing(e.tick, now + DEFENSE_MS),
          label: e.t === 'block' ? 'Block' : 'Steal',
          school,
          at: [p.x, p.y + 2.3, p.z],
        };
        changed = true;
      }
    }

    if (foul) {
      const turnover = events.find((e) => e.t === 'turnover' && e.by === foul.by);
      const kind = turnover?.t === 'turnover' ? turnover.kind : undefined;
      const label =
        kind === 'charge'
          ? 'Charge'
          : kind === 'illegal-screen'
            ? 'Illegal Screen'
            : foulLabels[foul.kind];
      const by = foul.kind === 'double' ? undefined : frame.players[foul.by];
      const name = by && this.playerName(by.id);
      this.foul = {
        ...this.timing(foul.tick, now + FOUL_MS),
        kind: 'foul',
        label,
        school: by && this.teams[by.slot < 5 ? 0 : 1],
        player: by && (name ? `#${by.number} ${name}` : `#${by.number}`),
      };
      this.pendingFoul = true;
      changed = true;
    }
    const andOne = events.find((e) => e.t === 'and-one');
    if (andOne?.t === 'and-one') {
      this.foul = {
        ...this.timing(andOne.tick, now + FOUL_MS),
        kind: 'and-one',
        label: 'And One',
        school: this.teams[andOne.by < 5 ? 0 : 1],
        award: '1 Free Throw',
      };
      this.pendingFoul = true;
      changed = true;
    }
    return changed;
  }

  settle(next: StretchResult['next'], now: number) {
    const foul = this.foul;
    if (!this.pendingFoul || !foul) return false;
    this.pendingFoul = false;
    if (foul.kind === 'and-one') return false;
    const throws = next?.freeThrows;
    const ball = next?.restart.startsWith('inbound-') ? this.schoolAbbr(next.ball) : undefined;
    const award = throws
      ? throws.oneAndOne
        ? 'One and One'
        : throws.count === 1
          ? '1 Free Throw'
          : `${throws.count} Free Throws`
      : ball
        ? `${ball} Ball`
        : undefined;
    if (!award) return false;
    this.foul = { ...foul, award, until: now + FOUL_MS };
    return true;
  }

  rewind(tick: number) {
    if (this.score && this.score.tick >= tick) this.score = undefined;
    if (this.defense && this.defense.tick >= tick) this.defense = undefined;
    if (this.foul && this.foul.tick >= tick) {
      this.foul = undefined;
      this.pendingFoul = false;
    }
  }

  clear() {
    this.score = this.defense = this.foul = undefined;
    this.pendingFoul = false;
  }

  read(now: number): CourtFeedback {
    return {
      score: this.score && now < this.score.until ? this.score : undefined,
      defense: this.defense && now < this.defense.until ? this.defense : undefined,
      foul: this.foul && now < this.foul.until ? this.foul : undefined,
    };
  }
}
