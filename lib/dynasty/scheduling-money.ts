import { logLedger, schoolOf, type World } from './engine';
import { gateRevenue, isRivalry } from './matchups';
import { hasSport, type Sport } from './calendar';
import { basketballGameGate, schoolState } from './hoops/program';

import type { ScheduleLeg } from './scheduling-invitations';

export function scheduleGameEstimate(w: World, sport: Sport, leg: ScheduleLeg) {
  const { home, away, neutral, guarantee } = leg;
  let attendance: number, gate: number;
  if (sport === 'football') {
    const g = w.season.games.find(
      (g) =>
        leg.year === w.year &&
        !!g.scheduleInviteId &&
        g.home === home &&
        g.away === away &&
        !!g.neutral === neutral,
    );
    const receipt = gateRevenue(
      w,
      g ?? { id: 'projection', home, away, neutral, week: 1, kind: 'nonconference', winner: null },
      !g,
    );
    attendance = receipt.attendance;
    gate = receipt.tickets + receipt.extras;
  } else {
    const s = w.hoops!.mbb!;
    const g =
      s.year === leg.year
        ? s.games.find(
            (g) => !!g.scheduleInviteId && g.h === home && g.a === away && !!g.n === neutral,
          )
        : undefined;
    const receipt = basketballGameGate(
      w.hoops!,
      s,
      home,
      away,
      neutral,
      isRivalry(w, home, away),
      g?.att,
    );
    attendance = receipt.attendance;
    gate = g?.gate ?? receipt.gate;
  }
  const visitorGate = neutral ? Math.floor(gate / 2) : 0;
  return {
    attendance,
    gate,
    hostNet: gate - visitorGate - guarantee,
    visitorNet: visitorGate + guarantee,
  };
}

type Account = { cash: number; ledger: { year: number; label: string; amount: number }[] };
function account(w: World, sport: Sport, school: string): Account | undefined {
  const shared = schoolOf(w, school);
  if (sport === 'football' || (shared && hasSport(w, 'football'))) return shared;
  if (!w.hoops?.mbb?.programs[school]) return undefined;
  return schoolState(w.hoops, school, false) as Account;
}

/** Debit and credit the two actual department accounts in the same game-result action. */
export function settleScheduleGuarantee(
  w: World,
  sport: Sport,
  year: number,
  home: string,
  away: string,
  neutral: boolean,
  final: boolean,
  inviteId?: string,
) {
  if (!final || !inviteId) return;
  const invite = w.scheduleInvites?.find(
    (i) => i.id === inviteId && i.status === 'accepted' && i.sport === sport,
  );
  const leg = invite?.legs.find(
    (l) =>
      l.year === year &&
      l.home === home &&
      l.away === away &&
      l.neutral === neutral &&
      !l.voidReason,
  );
  if (!leg || leg.paid || !leg.guarantee) return;
  const payer = account(w, sport, home),
    recipient = account(w, sport, away);
  if (!payer || !recipient) throw Error('The scheduled game is missing a school account.');
  const label = sport === 'mbb' ? 'Basketball game guarantee' : 'Football game guarantee';
  logLedger(payer, year, label + ' to ' + away, -leg.guarantee);
  logLedger(recipient, year, label + ' from ' + home, leg.guarantee);
  leg.paid = true;
}

export function settleSeasonGuarantees(w: World, sport: Sport) {
  if (
    !w.scheduleInvites?.some(
      (i) =>
        i.sport === sport &&
        i.status === 'accepted' &&
        i.legs.some((l) => !l.paid && l.guarantee && !l.voidReason),
    )
  )
    return;
  if (sport === 'football') {
    for (const g of w.season.games)
      if (g.winner && g.scheduleInviteId)
        settleScheduleGuarantee(
          w,
          sport,
          w.year,
          g.home,
          g.away,
          !!g.neutral,
          true,
          g.scheduleInviteId,
        );
  } else {
    const s = w.hoops?.mbb;
    if (s)
      for (const g of s.games)
        if (g.hs !== undefined && g.as !== undefined && g.scheduleInviteId)
          settleScheduleGuarantee(w, sport, s.year, g.h, g.a, !!g.n, true, g.scheduleInviteId);
  }
}

export function schedulePayments(w: World, name: string, year: number, sport: Sport) {
  let paid = 0,
    received = 0,
    postedPaid = 0,
    postedReceived = 0;
  for (const invite of w.scheduleInvites ?? []) {
    if (invite.sport !== sport || invite.status !== 'accepted') continue;
    for (const leg of invite.legs) {
      if (leg.year !== year || leg.voidReason || !leg.guarantee) continue;
      if (leg.home === name) {
        paid += leg.guarantee;
        if (leg.paid) postedPaid += leg.guarantee;
      }
      if (leg.away === name) {
        received += leg.guarantee;
        if (leg.paid) postedReceived += leg.guarantee;
      }
    }
  }
  return { paid, received, postedPaid, postedReceived, postedNet: postedReceived - postedPaid };
}
