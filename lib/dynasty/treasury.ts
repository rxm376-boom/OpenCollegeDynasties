import * as DM from './det-math';
// The department's long-term money, kept game-simple: loans the athletic director takes out
// (1 to 10 years, whole-number rates), an athletics endowment that pays 4% of its balance into
// the budget every year, and donor campaigns that cover part of a facility project. Every
// payment and payout settles with the season (see engine.ts settleSeason).

export type Loan = {
  id: string;
  /** Amount borrowed, what is still owed, the yearly rate in whole percent. */
  amount: number;
  balance: number;
  rate: number;
  years: number;
  /** Season the money arrived; the first payment settles at that season's end. */
  start: number;
  /** What the loan paid for, shown in the ledger. */
  label: string;
};
export type Treasury = {
  loans: Loan[];
  /** The athletics endowment's balance. */
  endowment: number;
  /** Season of the last special draw from the endowment (one a season). */
  drawn?: number;
  /** The school tree's endowment node has seeded the endowment (once per school). */
  gifted?: boolean;
};
type Holder = { cash: number; treasury?: Treasury };

export const LOAN_MAX_YEARS = 10;
export const LOAN_MIN = 1000000;
/** Yearly rate on an unplanned overdraft; planned loans always cost less. */
export const OVERDRAFT_RATE = 8;
/** Share of the endowment paid into the budget each season, and what it earns, in percent. */
export const ENDOWMENT_PAYOUT = 4;
export const ENDOWMENT_RETURN = 6;
/** A special draw takes up to a quarter of the endowment, once a season. */
export const SPECIAL_DRAW_SHARE = 25;

const millions = (n: number) => Math.round(n / 1000000) * 1000000;

/** Athletics' starting endowment: a small slice of the university's real one. */
export function startingEndowment(universityEndowment: number | null | undefined) {
  return Math.min(60000000, Math.max(1000000, millions((universityEndowment || 0) * 0.01)));
}
export function treasuryOf(s: Holder): Treasury {
  s.treasury ??= { loans: [], endowment: 0 };
  return s.treasury;
}
export const debt = (s: Holder) => (s.treasury?.loans || []).reduce((n, l) => n + l.balance, 0);
/** The most a school can owe at once: one season's income. */
export const loanLimit = (income: number) => Math.max(LOAN_MIN, millions(income));
/** The rate offered: 5% in a Power conference, 7% elsewhere, 1 point more when the school
 * already owes more than half its limit. */
export function loanRate(power: boolean, owed: number, limit: number) {
  return (power ? 5 : 7) + (owed > limit / 2 ? 1 : 0);
}
/** Principal and interest due on a loan in a season `offset` seasons from now. */
export function payment(l: Loan, offset = 0) {
  const principal = Math.ceil(l.amount / l.years);
  let balance = l.balance;
  for (let k = 0; k < offset; k++) balance = Math.max(0, balance - principal);
  const due = Math.min(balance, principal);
  return { principal: due, interest: Math.round((balance * l.rate) / 100) };
}
export function paymentsDue(s: Holder, offset = 0) {
  return (s.treasury?.loans || []).reduce((n, l) => {
    const p = payment(l, offset);
    return n + p.principal + p.interest;
  }, 0);
}
/** The endowment's payout this season, or `offset` seasons from now. */
export function payout(s: Holder, offset = 0) {
  const balance =
    (s.treasury?.endowment || 0) * DM.pow(1 + (ENDOWMENT_RETURN - ENDOWMENT_PAYOUT) / 100, offset);
  return Math.round((balance * ENDOWMENT_PAYOUT) / 100);
}
export function borrow(
  s: Holder,
  input: {
    amount: number;
    years: number;
    year: number;
    label: string;
    limit: number;
    power: boolean;
  },
) {
  const amount = millions(input.amount),
    years = input.years,
    owed = debt(s);
  if (!Number.isInteger(years) || years < 1 || years > LOAN_MAX_YEARS)
    throw Error(`Loans run 1 to ${LOAN_MAX_YEARS} years.`);
  if (!(amount >= LOAN_MIN)) throw Error('Borrow at least $1M.');
  if (owed + amount > input.limit)
    throw Error(
      `Your school can owe up to one season's income, about $${Math.round(input.limit / 1000000)}M.`,
    );
  const t = treasuryOf(s),
    loan: Loan = {
      id: input.year + '-' + (t.loans.length + 1) + '-' + amount,
      amount,
      balance: amount,
      rate: loanRate(input.power, owed, input.limit),
      years,
      start: input.year,
      label: input.label,
    };
  t.loans.push(loan);
  return loan;
}
export function repay(s: Holder, id: string) {
  const t = treasuryOf(s),
    loan = t.loans.find((l) => l.id === id);
  if (!loan) throw Error('Choose one of your loans.');
  if (s.cash < loan.balance) throw Error('Not enough school funds to pay this loan off.');
  t.loans = t.loans.filter((l) => l !== loan);
  return loan.balance;
}
export function specialDraw(s: Holder, amount: number, year: number) {
  const t = treasuryOf(s),
    most = Math.floor((t.endowment * SPECIAL_DRAW_SHARE) / 100);
  if (t.drawn === year) throw Error('The endowment allows one special draw a season.');
  const n = millions(amount);
  if (!(n >= LOAN_MIN) || n > most)
    throw Error(`Draw $1M up to a quarter of the endowment (${Math.round(most / 1000000)}M).`);
  t.endowment -= n;
  t.drawn = year;
  return n;
}
/** After the season's books: loans pay down and the endowment earns its return. */
export function settle(s: Holder) {
  const t = s.treasury;
  if (!t) return;
  for (const l of t.loans) l.balance = Math.max(0, l.balance - payment(l).principal);
  t.loans = t.loans.filter((l) => l.balance > 0);
  t.endowment = Math.round(t.endowment * (1 + (ENDOWMENT_RETURN - ENDOWMENT_PAYOUT) / 100));
}
/** Share of a facility project boosters will cover in a donor campaign, in whole percent:
 * 20% plus a point for every 2.5 points of fan support, up to 60%. */
export function campaignShare(fanSupport: number) {
  return Math.max(20, Math.min(60, 20 + Math.round(Math.max(0, fanSupport) / 2.5)));
}
