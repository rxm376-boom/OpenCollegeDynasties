// League rules: the choices a league makes before its dynasty starts and changes later by a
// committee vote (all but the `noVote` ones). Each rule is one setting with a few options. The rules page, setup, the review
// and the committee all read this list, so a rule is added once and shows up everywhere.
import type { Settings } from './management';

export type RuleKey =
  | 'playoffSize'
  | 'fcsPlayoffSize'
  | 'hoopsFieldSize'
  | 'bidRule'
  | 'hoopsAutoBids'
  | 'transferLimit'
  | 'hoopsTransferLimit'
  | 'transferRule'
  | 'hoopsTransferRule'
  | 'realignment'
  | 'revenueCap';
/** Who a rule covers: football, basketball, or both sports at once. */
export type RuleSport = 'football' | 'mbb' | 'both';
export type RuleValue = number | string;
export type Rule = {
  key: RuleKey;
  sport: RuleSport;
  /** How the rule reads in a proposal or news line. */
  name: string;
  options: readonly RuleValue[];
  default: RuleValue;
  label: (v: RuleValue) => string;
  /** Football rules voted on by one division only. */
  division?: 'fbs' | 'fcs';
  /** Set at setup and in the commissioner's settings only, never before the committee. */
  noVote?: true;
};

const teams = (v: RuleValue) => v + ' teams';
const onOff = (v: RuleValue) => (v === 'on' ? 'On' : 'Off');
const millions = (v: RuleValue) => '$' + Number(v) / 1e6 + 'M';
const limit = (v: RuleValue) => (Number(v) ? v + ' a year' : 'No limit');
const career = (v: RuleValue) => (v === 'once' ? 'One per career' : 'Every year');

export const RULES: Record<RuleKey, Rule> = {
  playoffSize: {
    key: 'playoffSize',
    sport: 'football',
    name: 'FBS playoff size',
    options: [4, 8, 12, 16, 24],
    default: 24,
    label: teams,
    division: 'fbs',
  },
  fcsPlayoffSize: {
    key: 'fcsPlayoffSize',
    sport: 'football',
    name: 'FCS playoff size',
    options: [12, 16, 24],
    default: 24,
    label: teams,
    division: 'fcs',
  },
  hoopsFieldSize: {
    key: 'hoopsFieldSize',
    sport: 'mbb',
    name: 'Basketball tournament size',
    options: [64, 68, 72, 76],
    default: 68,
    label: (v) => v + ' teams' + (Number(v) > 64 ? ', ' + (Number(v) - 64) + ' play-ins' : ''),
  },
  bidRule: {
    key: 'bidRule',
    sport: 'football',
    name: 'FBS playoff qualification',
    options: ['at-large', 'power-plus-one', 'all-champions'],
    default: 'at-large',
    label: (v) =>
      v === 'power-plus-one'
        ? 'Power champions + 1'
        : v === 'all-champions'
          ? 'Every champion'
          : 'At-large',
    division: 'fbs',
  },
  hoopsAutoBids: {
    key: 'hoopsAutoBids',
    sport: 'mbb',
    name: 'Basketball automatic bids',
    options: ['seven', 'all'],
    default: 'seven',
    label: (v) => (v === 'all' ? 'Every champion' : 'Champions, 7+ teams'),
  },
  transferLimit: {
    key: 'transferLimit',
    sport: 'football',
    name: 'Football transfer limit',
    options: [0, 10, 20, 30],
    default: 0,
    label: limit,
  },
  hoopsTransferLimit: {
    key: 'hoopsTransferLimit',
    sport: 'mbb',
    name: 'Basketball transfer limit',
    options: [0, 3, 5, 7],
    default: 0,
    label: limit,
  },
  transferRule: {
    key: 'transferRule',
    sport: 'football',
    name: 'Football transfers per career',
    options: ['open', 'once'],
    default: 'open',
    label: career,
  },
  hoopsTransferRule: {
    key: 'hoopsTransferRule',
    sport: 'mbb',
    name: 'Basketball transfers per career',
    options: ['open', 'once'],
    default: 'open',
    label: career,
  },
  realignment: {
    key: 'realignment',
    sport: 'both',
    name: 'Realignment by computer conferences',
    options: ['on', 'off'],
    default: 'on',
    label: onOff,
    noVote: true,
  },
  revenueCap: {
    key: 'revenueCap',
    sport: 'both',
    name: 'Revenue sharing cap',
    options: [15000000, 20500000, 25000000, 30000000],
    default: 20500000,
    label: millions,
  },
};
export const RULE_KEYS = Object.keys(RULES) as RuleKey[];
/** The rules the national committee votes on. */
export const VOTE_KEYS = RULE_KEYS.filter((k) => !RULES[k].noVote);

/** The rules page: one row per rule, a football side beside a basketball side, or one rule that
 * covers both sports. */
export type RuleRow = {
  group: string;
  label: string;
  football?: RuleKey | RuleKey[];
  mbb?: RuleKey;
  both?: RuleKey;
};
export const ROWS: RuleRow[] = [
  {
    group: 'Postseason',
    label: 'Field Size',
    football: ['playoffSize', 'fcsPlayoffSize'],
    mbb: 'hoopsFieldSize',
  },
  { group: 'Postseason', label: 'Who Qualifies', football: 'bidRule', mbb: 'hoopsAutoBids' },
  {
    group: 'Transfers',
    label: 'School Transfer Limit',
    football: 'transferLimit',
    mbb: 'hoopsTransferLimit',
  },
  {
    group: 'Transfers',
    label: 'Player Transfers',
    football: 'transferRule',
    mbb: 'hoopsTransferRule',
  },
  { group: 'Conferences and Money', label: 'Realignment', both: 'realignment' },
  { group: 'Conferences and Money', label: 'Revenue Sharing Cap', both: 'revenueCap' },
];
/** Where each football rule sits in a row, for its own label: FBS and FCS playoff sizes share one. */
export const FIELD_LABEL: Partial<Record<RuleKey, string>> = {
  playoffSize: 'FBS',
  fcsPlayoffSize: 'FCS',
};

type Stored = Partial<Record<RuleKey, RuleValue>>;
/** A rule's value in a league's settings. */
export function ruleValue(s: Settings | undefined, key: RuleKey): RuleValue {
  const v = (s as Stored | undefined)?.[key];
  return v === undefined ? RULES[key].default : v;
}
/** Reads a value from a form or an action: numbers for number rules. */
export function parseValue(key: RuleKey, v: unknown): RuleValue {
  return typeof RULES[key].default === 'number' ? Number(v) : String(v);
}
export const validValue = (key: RuleKey, v: unknown) =>
  RULES[key].options.includes(parseValue(key, v));
/** Sets one rule in a league's settings, leaving defaults unstored. */
export function writeRule(s: Settings, key: RuleKey, value: unknown) {
  if (!(key in RULES)) throw Error('Choose a league rule.');
  if (!validValue(key, value)) {
    const list = RULES[key].options.map(String);
    throw Error(
      'Choose ' +
        RULES[key].name +
        ': ' +
        (list.length > 1 ? list.slice(0, -1).join(', ') + ' or ' + list.at(-1) : list[0]) +
        '.',
    );
  }
  const v = parseValue(key, value);
  const store = s as unknown as Stored;
  if (v === RULES[key].default) delete store[key];
  else store[key] = v;
}
export const ruleOn = (s: Settings | undefined, key: RuleKey) => ruleValue(s, key) !== 'off';
/** The revenue sharing cap a school's players share across every sport. */
export const revenueCap = (s: Settings | undefined) => Number(ruleValue(s, 'revenueCap'));
