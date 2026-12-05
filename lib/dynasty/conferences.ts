import * as OFFICE from './office';
import * as LR from './league-rules';
import type { World, Conference } from './engine';
import { newsId } from './engine';
import {
  schoolOf,
  schoolFact,
  conferenceOf,
  power,
  grade,
  region,
  money,
  seeded,
  isHuman,
  runsConference,
} from './engine';
import { borderingStates, campusMiles, isRivalry } from './matchups';
import * as TV from './media';
import baseline from './recruiting-calibration.json';
import { has } from './school-tree';
import { applicants, removeMember, removalBlock } from './commissioner';
import * as REL from './relations';
import * as CV from './conference-votes';
import { isFcsConference, isFcsNow, FBS_RECLASSIFICATION_FEE, FBS_STANDARD } from './divisions';
import * as DM from './det-math';

export type ConferenceStrategy = 'balanced' | 'regional' | 'national' | 'competitive' | 'stability';
export type ConferencePolicy = {
  strategy: ConferenceStrategy;
  target: number;
  entries: number;
  dilution: number;
};
export type MembershipResponse = {
  id: string;
  year: number;
  school: string;
  from: string;
  to: string;
  /** `removal`: the conference removed the school, which moved to `to`. */
  kind: 'invitation' | 'application' | 'removal';
  /** `applied`: waiting on a commissioner's decision. */
  status: 'invited' | 'applied' | 'approved' | 'rejected' | 'declined' | 'accepted' | 'expired';
  reason: string;
  grade: string;
  rank: number;
  created: number;
  resolved?: number;
};
export type MembershipState = { window: number; responses: MembershipResponse[] };
export const STRATEGIES: Record<ConferenceStrategy, string> = {
  balanced: 'Balanced growth',
  regional: 'Regional identity',
  national: 'National reach',
  competitive: 'Competitive strength',
  stability: 'Membership stability',
};
const clamp = (n: number) => Math.max(0, Math.min(100, n));
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / Math.max(1, a.length);
const pending = (r: MembershipResponse) => r.status === 'invited' || r.status === 'approved';
export function defaultConferencePolicy(c: Conference): ConferencePolicy {
  const distances = c.teams.flatMap((a, i) => c.teams.slice(i + 1).map((b) => campusMiles(a, b))),
    spread = mean(distances);
  return {
    strategy:
      c.teams.length >= 20
        ? 'stability'
        : spread > 1150
          ? 'national'
          : spread < 550
            ? 'regional'
            : 'balanced',
    target: Math.min(
      24,
      Math.max(8, Math.ceil(c.teams.length / 2) * 2 + (c.teams.length >= 20 ? 0 : 2)),
    ),
    entries: 2,
    dilution: spread > 1150 ? 0.015 : 0,
  };
}
export function policy(w: World, c: Conference): ConferencePolicy {
  return c.governance || defaultConferencePolicy(c);
}
export function initializeConferences(w: World) {
  for (const c of w.conferences) c.governance ??= policy(w, c);
  w.membership ??= { window: 0, responses: [] };
  return w;
}
// Use the aggregate recruiting baseline already bundled with the game, never prospect identities.
const stateTalent: Record<string, number> = {};
for (const cell of baseline.cells)
  stateTalent[cell.state] = (stateTalent[cell.state] || 0) + cell.count;
/**
 * Rules every move must pass. A commissioner sets their own size and entry ambitions, so only
 * the 24-school ceiling applies to a conference people run.
 */
function structural(w: World, name: string, c: Conference, commissioner = false) {
  const source = conferenceOf(w, name),
    p = policy(w, c),
    s = schoolOf(w, name),
    accepted =
      w.membership?.responses.filter(
        (r) => r.year === w.year && r.to === c.id && r.status === 'accepted',
      ).length || 0;
  if (!source || source.id === c.id) return 'Already a member';
  if (isFcsConference(c) && !isFcsConference(source))
    return 'FBS programs do not move down to the FCS';
  if (!isFcsConference(c) && power(w, name) < FBS_STANDARD)
    return 'FBS conferences expect a C- program or better';
  if (c.teams.length >= 24) return 'The conference has 24 schools, the most allowed';
  if (!commissioner && c.teams.length >= p.target)
    return 'The conference has reached its target size';
  if (!commissioner && accepted >= p.entries) return 'This year’s entry places have been filled';
  if (source.teams.length <= 6) return 'The source conference needs at least six remaining schools';
  if (s.lastMove !== undefined && w.year - s.lastMove < 3)
    return 'A three-year membership commitment is still active';
  return null;
}
export const membershipBlock = (w: World, name: string, c: Conference, commissioner = false) =>
  structural(w, name, c, commissioner);
export function strategicFit(w: World, name: string, c: Conference) {
  const f = schoolFact(name),
    members = c.teams,
    own = TV.audience(w, name),
    knownMarkets = new Set(members.map((n) => TV.audience(w, n).marketId)),
    states = new Set(members.map((n) => schoolFact(n).state)),
    distances = members.map((n) => campusMiles(name, n)),
    distance = mean(distances),
    near = Math.min(...distances, 3000),
    rivals = members.filter((n) => isRivalry(w, name, n)),
    same = states.has(f.state),
    border = [...states].some((s) => borderingStates(s, f.state)),
    avg = mean(members.map((n) => power(w, n))),
    talent = stateTalent[f.state] || 1,
    talentMax = Math.max(1, ...Object.values(stateTalent)),
    recruiting = clamp(
      35 + (DM.log1p(talent) / DM.log1p(talentMax)) * 45 + (same ? 0 : border ? 10 : 15),
    ),
    geo = clamp(100 - distance / 23 + (same ? 12 : border ? 7 : 0)),
    competition = clamp(70 + (power(w, name) - avg) * 2),
    market = clamp(
      (knownMarkets.has(own.marketId) ? 25 : 65) +
        DM.log10(Math.max(10000, own.population) / 100000) * 12,
    ),
    reach = clamp(
      35 +
        DM.log10(Math.max(20000, TV.schoolDraw(w, name)) / 100000) * 28 +
        own.nationalAppeal * 0.2,
    ),
    rivalry = clamp(45 + rivals.length * 22),
    profile = policy(w, c),
    weights = (
      {
        balanced: [0.22, 0.22, 0.16, 0.16, 0.12, 0.12],
        regional: [0.38, 0.16, 0.08, 0.08, 0.14, 0.16],
        national: [0.08, 0.15, 0.25, 0.3, 0.12, 0.1],
        competitive: [0.12, 0.42, 0.1, 0.14, 0.12, 0.1],
        stability: [0.35, 0.2, 0.1, 0.1, 0.1, 0.15],
      } as const
    )[profile.strategy],
    values = [geo, competition, market, reach, recruiting, rivalry],
    score =
      values.reduce((n, v, i) => n + v * weights[i], 0) + (has(w, name, 'league-office') ? 8 : 0),
    rows = [
      {
        label: 'Geographic fit',
        score: geo,
        detail: same
          ? 'Shares a member state'
          : border
            ? 'Borders the conference footprint'
            : near < 500
              ? 'Near an existing member'
              : 'Extends the travel footprint',
      },
      {
        label: 'Competitive fit',
        score: competition,
        detail: power(w, name) >= avg ? 'At or above member average' : 'Below member average',
      },
      {
        label: 'TV market fit',
        score: market,
        detail: knownMarkets.has(own.marketId)
          ? 'Overlaps an existing market'
          : 'Adds ' + own.market,
      },
      {
        label: 'Audience reach',
        score: reach,
        detail: 'Fan support, national appeal and alumni reach',
      },
      {
        label: 'Recruiting footprint',
        score: recruiting,
        detail:
          f.state +
          (states.has(f.state) ? ' is already in the footprint' : ' adds a new recruiting state'),
      },
      {
        label: 'Rivalry fit',
        score: rivalry,
        detail: rivals.length
          ? 'Connects ' + rivals.slice(0, 3).join(', ')
          : 'No existing member rivalry',
      },
    ];
  return {
    name,
    score,
    grade: grade(score),
    rows,
    averagePower: avg,
    distance,
    strategy: profile.strategy,
    rivals,
  };
}
/** The strategic fit an office wants in a new member. */
export const FIT_BAR = 58;
export function membershipAssessment(w: World, name: string, c: Conference) {
  const fit = strategicFit(w, name, c),
    p = policy(w, c),
    block = structural(w, name, c),
    preview = TV.joinPreview(w, name, c),
    current = conferenceOf(w, name)!,
    old = TV.contractPayouts(w, c),
    incumbents = preview.to.rows.filter((r) => c.teams.includes(r.name) && r.name !== name),
    worst = Math.max(
      0,
      ...incumbents.map((r) => (old[r.name] > 0 ? -r.change / old[r.name] : r.change < 0 ? 1 : 0)),
    ),
    // Pro-rata media terms cover a promoted FCS school's share; incumbents accept the little
    // dilution left from performance and audience shares.
    financial = worst <= p.dilution + (isFcsNow(w, name) && !isFcsConference(c) ? 0.03 : 0) + 1e-8,
    competitive = power(w, name) >= fit.averagePower - (c.tier === 'power' ? 15 : 20),
    strategic = fit.score >= FIT_BAR,
    exceptional = fit.score >= 80 && preview.memberGain >= 1000000,
    active =
      c.teams.length < p.target &&
      (p.strategy === 'stability'
        ? c.teams.length < p.target
        : c.teams.length < p.target - 1 || !c.tv || c.tv.end <= w.year + 1 || exceptional);
  const blockers = [
      ...(block ? [block] : []),
      ...(!financial
        ? [
            'Projected member dilution exceeds the conference’s ' +
              Math.round(p.dilution * 100) +
              '% limit',
          ]
        : []),
      ...(!competitive ? ['Program strength is below the conference’s competitive threshold'] : []),
      ...(!strategic ? ['Strategic fit is below the conference’s membership threshold'] : []),
    ],
    positive = fit.rows
      .slice()
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((r) => r.label + ': ' + r.detail),
    reason = blockers[0] || positive.join('. '),
    eligible = !blockers.length,
    affordable = schoolOf(w, name).cash >= preview.exitFee;
  return {
    ...fit,
    preview,
    eligible,
    active,
    affordable,
    blockers,
    reason,
    positive,
    worstDilution: worst,
    source: current.id,
  };
}
const agendas = new WeakMap<World, Map<string, ReturnType<typeof makeAgenda>>>();
export function clearConferenceCache(w: World) {
  agendas.delete(w);
}
function makeAgenda(w: World, c: Conference) {
  const avgDraw = mean(c.teams.map((n) => TV.schoolDraw(w, n))),
    fits = w.schools
      .filter((s) => !structural(w, s.name, c))
      .filter((s) => {
        const source = conferenceOf(w, s.name)!,
          before = TV.contractPayouts(w, source)[s.name] || 0,
          ratio = TV.schoolDraw(w, s.name) / Math.max(1, avgDraw),
          extra =
            c.tv!.expansion === 'value'
              ? ((c.tv!.annual * ratio) / Math.max(1, c.teams.length)) * c.tv!.expansionFactor
              : 0,
          rough =
            ((c.tv!.annual + extra) / (c.teams.length + 1)) *
            (1 + ((Math.min(3, ratio) - 1) * c.tv!.weights.audience) / 100);
        return (
          rough >= before * 0.65 ||
          mean(c.teams.map((n) => power(w, n))) - mean(source.teams.map((n) => power(w, n))) > 12
        );
      })
      .map((s) => strategicFit(w, s.name, c))
      .sort((a, b) => b.score - a.score || DM.byText(a.name, b.name)),
    // Non-Power FBS conferences also scout the best-fitting FCS programs, which rarely crack
    // the top of a list led by FBS schools.
    scouted =
      c.tier !== 'non-power'
        ? []
        : fits.filter((f) => isFcsNow(w, f.name) && !fits.slice(0, 8).includes(f)).slice(0, 4),
    shortlist = [...fits.slice(0, 8), ...scouted],
    ranked = shortlist
      .map((s) => membershipAssessment(w, s.name, c))
      .filter((a) => a.eligible && schoolUtility(w, a.name, c, a).eligible)
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.preview.memberGain - a.preview.memberGain ||
          DM.byText(a.name, b.name),
      );
  return ranked.map((a, i) => ({ ...a, rank: i + 1 }));
}

export function conferenceAgenda(w: World, c: Conference) {
  let cache = agendas.get(w);
  if (!cache) {
    cache = new Map();
    agendas.set(w, cache);
  }
  if (!cache.has(c.id)) cache.set(c.id, makeAgenda(w, c));
  return cache.get(c.id)!;
}
export function applicationAssessment(w: World, name: string, c: Conference) {
  const a = membershipAssessment(w, name, c),
    agenda = conferenceAgenda(w, c),
    rank =
      1 +
      agenda.filter(
        (x) =>
          x.name !== name &&
          (x.score > a.score || (x.score === a.score && DM.byText(x.name, name) < 0)),
      ).length,
    places = Math.min(policy(w, c).entries, Math.max(0, policy(w, c).target - c.teams.length)),
    // The commissioner's view of the athletic director who applies: an ally gets a place if
    // the school qualifies, a rival is turned away.
    trust = isHuman(w, name) ? REL.standing(w, name, REL.confKey(c.id)) : 0,
    competitive = rank <= Math.max(1, places + 1) || trust >= 50,
    rival = trust <= -50;
  return {
    ...a,
    rank,
    approved: a.eligible && competitive && !rival,
    reason: !a.eligible
      ? a.reason
      : rival
        ? 'The ' + c.name + ' commissioner doesn’t trust your school right now'
        : !competitive
          ? 'Other available candidates fit the conference’s priorities more closely'
          : a.reason,
  };
}
function addNews(w: World, title: string, detail: string) {
  w.news.unshift({
    id: newsId(w, 'membership'),
    year: w.year,
    title,
    detail,
  });
  w.news = w.news.slice(0, 70);
}
function response(
  w: World,
  name: string,
  c: Conference,
  kind: MembershipResponse['kind'],
  status: MembershipResponse['status'],
  a: ReturnType<typeof applicationAssessment>,
): MembershipResponse {
  return {
    id: 'membership-' + w.year + '-' + name + '-' + c.id,
    year: w.year,
    school: name,
    from: conferenceOf(w, name)!.id,
    to: c.id,
    kind,
    status,
    reason: a.reason,
    grade: a.grade,
    rank: a.rank,
    created: w.revision,
  };
}
export function openMembershipWindow(w: World) {
  initializeConferences(w);
  if (w.phase !== 'review' || w.membership!.window === w.year) return;
  w.membership!.window = w.year;
  clearConferenceCache(w);
  for (const c of w.conferences) {
    if (runsConference(w, c)) {
      for (const name of applicants(w, c)) {
        const fit = strategicFit(w, name, c);
        w.membership!.responses.push({
          id: 'membership-' + w.year + '-' + name + '-' + c.id,
          year: w.year,
          school: name,
          from: conferenceOf(w, name)!.id,
          to: c.id,
          kind: 'application',
          status: 'applied',
          reason: 'Applied for membership. Approve or decline before the season starts.',
          grade: fit.grade,
          rank: 1,
          created: w.revision,
        });
      }
      continue;
    }
    // A computer-run FBS conference removes a member that has fallen below the FBS standard and
    // costs the others money: it takes an equal TV share but brings under 60% of an average
    // member's audience. A big brand just below the standard stays (it pays its way) unless it
    // falls far below it. Same terms a
    // commissioner gets: a buyout, one removal a year, the biggest drag first.
    if (!isFcsConference(c)) {
      const metrics = c.tv ? TV.payoutMetrics(w, c, c.teams) : [],
        views = metrics.reduce((t, m) => t + m.audience, 0),
        draw = (n: string) =>
          views ? (metrics[c.teams.indexOf(n)].audience / views) * c.teams.length : 0,
        weakest = c.teams
          .filter(
            (n) =>
              power(w, n) < FBS_STANDARD &&
              (draw(n) < 0.6 || power(w, n) < FBS_STANDARD - 10) &&
              !removalBlock(w, c, n),
          )
          .sort((a, b) => draw(a) - draw(b) || power(w, a) - power(w, b) || DM.byText(a, b))[0];
      // A conference with a school a person plays puts the removal to its members.
      if (weakest && CV.votesOn(w, c)) CV.bring(w, c, { kind: 'remove', school: weakest });
      else if (weakest) {
        const { home } = removeMember(w, c, weakest);
        addNews(
          w,
          c.name + ' removes ' + weakest,
          weakest + ' fell below the FBS standard and moves to the ' + home.name + '.',
        );
        clearConferenceCache(w);
      }
    }
    // A deal that runs out at the rollover goes to the members: the office's pick of the offers.
    if (CV.votesOn(w, c) && c.tv && c.tv.end <= w.year + 1) {
      const pick = TV.cpuPick(w, c);
      const { score: _, ...deal } = pick;
      CV.bring(w, c, { kind: 'tv', deal });
    }
    // With realignment off, computer-run conferences keep their members and invite no one.
    if (!LR.ruleOn(w.settings, 'realignment')) continue;
    const candidates = conferenceAgenda(w, c),
      places = Math.min(policy(w, c).entries, Math.max(0, policy(w, c).target - c.teams.length));
    for (const a of candidates.filter((a) => a.active).slice(0, places)) {
      if (
        w.membership!.responses.some(
          (r) => r.year === w.year && r.school === a.name && r.to === c.id,
        )
      )
        continue;
      // A commissioner doesn't invite a school whose athletic director it counts as a rival.
      if (isHuman(w, a.name) && REL.standing(w, a.name, REL.confKey(c.id)) <= -50) continue;
      // An FCS program moves up only when it pays the members: it has to add to their TV
      // shares, which few FCS draws do, so moving up stays rare.
      if (isFcsNow(w, a.name) && !(a.preview.memberGain > 0)) continue;
      // The agenda judged each school alone; members weigh it beside every school already
      // invited this window (joinPreview), so it has to qualify with them too.
      if (!membershipAssessment(w, a.name, c).eligible) continue;
      // Its members vote on inviting a computer-run school; a person is invited straight away
      // and answers before the window closes.
      if (CV.votesOn(w, c) && !isHuman(w, a.name)) {
        CV.bring(w, c, { kind: 'invite', school: a.name });
        continue;
      }
      const app = { ...a, approved: true };
      w.membership!.responses.push(response(w, a.name, c, 'invitation', 'invited', app));
      if (isHuman(w, a.name))
        addNews(
          w,
          c.name + ' invites ' + a.name,
          'Review the membership offer before the next season. ' + a.positive.join('. '),
        );
    }
  }
  w.membership!.responses = w.membership!.responses.slice(-600);
}
export function requestMembership(w: World, id: string) {
  if (w.phase !== 'review') throw Error('Applications open during offseason review.');
  openMembershipWindow(w);
  const c = w.conferences.find((c) => c.id === id);
  if (!c || c.teams.includes(w.user)) throw Error('Choose another conference.');
  if (w.membership!.responses.some((r) => r.year === w.year && r.school === w.user && r.to === id))
    throw Error('This conference has already responded this offseason.');
  const a = applicationAssessment(w, w.user, c),
    r = response(w, w.user, c, 'application', a.approved ? 'approved' : 'rejected', a);
  w.membership!.responses.push(r);
  w.membership!.responses = w.membership!.responses.slice(-600);
  addNews(
    w,
    c.name + (a.approved ? ' approves your application' : ' declines your application'),
    a.reason,
  );
  return r;
}
export function liveResponse(w: World, id: string) {
  const r = w.membership?.responses.find((r) => r.id === id);
  if (!r || r.year !== w.year || r.school !== w.user || !pending(r) || w.phase !== 'review')
    throw Error('This membership offer is no longer open.');
  return r;
}
export function acceptMembership(w: World, id: string) {
  const r = liveResponse(w, id),
    c = w.conferences.find((c) => c.id === r.to);
  if (!c || conferenceOf(w, w.user)?.id !== r.from)
    throw Error('Conference membership changed. Review current offers.');
  const a = membershipAssessment(w, w.user, c);
  if (!a.eligible) throw Error(a.reason);
  if (!a.affordable) throw Error('School funds do not cover the exit fee.');
  completeMove(w, r, c);
}
export function declineMembership(w: World, id: string) {
  const r = liveResponse(w, id);
  r.status = 'declined';
  r.reason = 'School declined the membership offer';
  r.resolved = w.revision;
}
function completeMove(w: World, r: MembershipResponse, c: Conference) {
  const s = schoolOf(w, r.school),
    // the same projection the offer quoted (membershipAssessment), so the record matches it
    p = TV.joinPreview(w, r.school, c),
    promoted = isFcsNow(w, r.school) && !isFcsConference(c);
  s.cash -= p.exitFee;
  s.ledger.unshift({ year: w.year, label: 'Conference exit settlement', amount: -p.exitFee });
  // Moving up costs the NCAA's FBS reclassification fee. The school competes as an FBS
  // program, bowls and playoff included, from its first season in the new conference.
  if (promoted) {
    s.cash -= FBS_RECLASSIFICATION_FEE;
    s.ledger.unshift({
      year: w.year,
      label: 'FBS reclassification fee',
      amount: -FBS_RECLASSIFICATION_FEE,
    });
  }
  s.ledger = s.ledger.slice(0, 60);
  REL.onMove(w, r.school, r.from, c.id);
  TV.applyMembership(w, r.school, c);
  OFFICE.onJoin(w, c, r.school, p.to.rows);
  s.lastMove = w.year;
  r.status = 'accepted';
  r.resolved = w.revision;
  r.reason =
    'Membership accepted. Projected annual TV ' +
    money(p.after) +
    '; exit settlement ' +
    money(p.exitFee);
  for (const other of w.membership!.responses)
    if (other.id !== r.id && other.school === r.school && other.year === w.year && pending(other)) {
      other.status = 'expired';
      other.reason = 'School accepted another conference';
      other.resolved = w.revision;
    }
  clearConferenceCache(w);
  addNews(
    w,
    promoted ? r.school + ' moves up to the FBS in the ' + c.name : r.school + ' joins ' + c.name,
    r.reason +
      (promoted
        ? '. It plays an FBS schedule next season with a 105-player roster and is eligible for bowls and the playoff right away.'
        : '. New membership applies to the next schedule.'),
  );
}
function schoolUtility(
  w: World,
  name: string,
  c: Conference,
  a: ReturnType<typeof membershipAssessment>,
  commissioner = false,
) {
  const s = schoolOf(w, name),
    current = conferenceOf(w, name)!,
    style = s.program?.style || 'builder',
    gain = a.preview.gain * MOVE_SEASONS - a.preview.exitFee,
    competitive = a.averagePower - mean(current.teams.map((n) => power(w, n))),
    home = schoolFact(name).state,
    regionShare = (cc: Conference) =>
      mean(cc.teams.map((n) => (region(schoolFact(n).state) === region(home) ? 1 : 0))),
    regional = regionShare(c) - regionShare(current),
    oldAvg = mean(current.teams.filter((n) => n !== name).map((n) => campusMiles(name, n))),
    travelCost = Math.max(0, a.distance - oldAvg) * 180 * 5,
    opportunity =
      competitive * (style === 'contender' ? 150000 : style === 'builder' ? 100000 : 25000) +
      regional * (style === 'value' ? 1500000 : 750000),
    utility = gain + opportunity - travelCost + OFFICE.loyalty(w, name, current, c),
    open = (commissioner ? !structural(w, name, c, true) : a.eligible) && a.affordable;
  return { utility, gain, travelCost, opportunity, open, eligible: open && utility > MOVE_BAR };
}
/** Why a membership offer, application or invitation can't happen outside the window. */
export const WINDOW_CLOSED = 'Membership offers open in the offseason review.';
/** WINDOW_CLOSED while the membership window is shut, otherwise null. */
export const windowBlock = (w: World) => (w.phase === 'review' ? null : WINDOW_CLOSED);
/** What a move has to be worth to a school, in dollars, before it takes an offer. */
export const MOVE_BAR = 1000000;
/** Seasons of TV money a school weighs a move over; a revenue guarantee runs as long. */
export const MOVE_SEASONS = 5;
/**
 * The revenue guarantee, a season, that keeps a member from taking its best open offer: what the
 * move is worth to it past MOVE_BAR (with the guarantee already offered added back), spread over
 * the MOVE_SEASONS seasons it weighs and rounded up to $100,000. Zero when no offer tempts it.
 */
export function stayPrice(w: World, name: string) {
  const current = conferenceOf(w, name)!,
    promised = OFFICE.offeredGuarantee(w, current, name) * MOVE_SEASONS,
    worth = w
      .membership!.responses.filter(
        (r) =>
          r.year === w.year &&
          r.school === name &&
          r.from === current.id &&
          ['invited', 'approved'].includes(r.status),
      )
      .flatMap((r) => {
        const c = w.conferences.find((c) => c.id === r.to);
        const v = c && schoolMoveValue(w, name, c);
        return v?.open ? [v.utility + promised - MOVE_BAR] : [];
      });
  const top = Math.max(0, ...worth) / MOVE_SEASONS;
  return Math.ceil(top / 100000) * 100000;
}
/**
 * What a school gains by moving. A commissioner's conference has already said yes, so only the
 * school's own view (and the hard membership rules) count.
 */
export function schoolMoveValue(
  w: World,
  name: string,
  c: Conference,
  commissioner = runsConference(w, c),
) {
  return schoolUtility(w, name, c, membershipAssessment(w, name, c), commissioner);
}
/** A commissioner's invitation to `name`, graded on the conference's strategic fit. */
export function issueInvitation(w: World, name: string, c: Conference) {
  const fit = strategicFit(w, name, c),
    positive = fit.rows
      .slice()
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((r) => r.label + ': ' + r.detail),
    r: MembershipResponse = {
      id: 'membership-' + w.year + '-' + name + '-' + c.id,
      year: w.year,
      school: name,
      from: conferenceOf(w, name)!.id,
      to: c.id,
      kind: 'invitation',
      status: 'invited',
      reason: positive.join('. ').slice(0, 600) || 'Invited by the commissioner',
      grade: fit.grade,
      rank: 1,
      created: w.revision,
    };
  w.membership!.responses.push(r);
  w.membership!.responses = w.membership!.responses.slice(-600);
  clearConferenceCache(w);
  return r;
}

export function closeMembershipWindow(w: World) {
  openMembershipWindow(w);
  if (w.phase !== 'review') return;
  // Members' votes come first: an invitation they approve goes out before schools choose.
  CV.settleFootball(w);
  const offers = w.membership!.responses.filter(
      (r) => r.year === w.year && !isHuman(w, r.school) && pending(r),
    ),
    schools = [...new Set(offers.map((r) => r.school))].sort(
      (a, b) =>
        seeded(w.seed + ':conference:' + w.year + ':' + a)() -
          seeded(w.seed + ':conference:' + w.year + ':' + b)() || DM.byText(a, b),
    );
  for (const name of schools) {
    const options = offers
        .filter((r) => r.school === name && pending(r))
        .flatMap((r) => {
          const c = w.conferences.find((c) => c.id === r.to);
          if (!c || conferenceOf(w, name)?.id !== r.from) return [];
          const value = schoolMoveValue(w, name, c);
          return value.eligible ? [{ r, c, value }] : [];
        })
        .sort((a, b) => b.value.utility - a.value.utility || DM.byText(a.c.id, b.c.id)),
      best = options[0];
    if (best) completeMove(w, best.r, best.c);
    for (const r of offers.filter((r) => r.school === name && pending(r))) {
      r.status = 'declined';
      r.reason = 'School preferred its current financial, competitive and geographic position';
      r.resolved = w.revision;
    }
  }
  for (const r of w.membership!.responses)
    if (r.year === w.year && (pending(r) || r.status === 'applied')) {
      r.status = 'expired';
      r.reason = 'Offseason membership window closed';
      r.resolved = w.revision;
    }
  OFFICE.settleRetention(w);
}
/** An invitation the members voted to send, on the terms the office would offer. */
export function inviteByVote(w: World, name: string, c: Conference) {
  const a = { ...applicationAssessment(w, name, c), approved: true };
  w.membership!.responses.push(response(w, name, c, 'invitation', 'invited', a));
}
/** A removal the members voted for. */
export function removeByVote(w: World, c: Conference, school: string) {
  const blocked = removalBlock(w, c, school);
  if (blocked) throw Error(blocked.toLowerCase());
  const { home } = removeMember(w, c, school);
  clearConferenceCache(w);
  return home;
}
export function updateConferencePolicy(w: World, id: string, value: ConferencePolicy) {
  const c = w.conferences.find((c) => c.id === id);
  if (
    !c ||
    !value ||
    !Object.keys(STRATEGIES).includes(value.strategy) ||
    !Number.isInteger(value.target) ||
    value.target < Math.min(24, Math.max(6, c.teams.length)) ||
    value.target > 24 ||
    !Number.isInteger(value.entries) ||
    value.entries < 1 ||
    value.entries > 4 ||
    !Number.isFinite(value.dilution) ||
    value.dilution < 0 ||
    value.dilution > 0.1
  )
    throw Error('Choose a valid strategy, target size, entry limit and dilution tolerance.');
  c.governance = {
    strategy: value.strategy,
    target: value.target,
    entries: value.entries,
    dilution: value.dilution,
  };
  clearConferenceCache(w);
}
export function invalidateMembershipOffers(w: World, reason: string) {
  if (!w.membership) return;
  for (const r of w.membership.responses)
    if (pending(r) || r.status === 'applied') {
      r.status = 'expired';
      r.reason = reason;
      r.resolved = w.revision;
    }
  clearConferenceCache(w);
}
