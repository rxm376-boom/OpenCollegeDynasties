// A universe changes fields on generated players. The origin school and unsorted roster slot
// survive renames, conference moves and re-sorting the roster table.
import type { PlayerPatch } from './player-editor';
import type { HoopsPatch } from './hoops/editor';
import { POSITIONS, RATING_COUNT } from './hoops/types';
import { FOOTBALL_RATING_COUNT } from './football-schema.mjs';
import { validBasketballStyles } from './hoops/style-options.mjs';
import { validAppearance } from './appearance-schema.mjs';

export type RosterEdits = Record<
  string,
  {
    football?: Record<string, PlayerPatch>;
    mbb?: Record<string, HoopsPatch>;
  }
>;

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (min: number, max: number) => (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const word =
  (max: number, empty = false) =>
  (v: unknown) =>
    typeof v === 'string' && v.length <= max && (empty || !!v.trim());
const among = (allowed: readonly string[]) => (v: unknown) =>
  typeof v === 'string' && allowed.includes(v);
const ratings = (length: number) => (v: unknown) =>
  Array.isArray(v) && v.length === length && v.every(integer(1, 99));
const traits = ['normal', 'impact', 'star', 'elite'];
const common = {
  name: word(60),
  number: integer(0, 99),
  year: integer(0, 4),
  state: (v: unknown) => typeof v === 'string' && /^[A-Z]{2}$/.test(v),
};
const fields: Record<'football' | 'mbb', Record<string, (v: unknown) => boolean>> = {
  football: {
    ...common,
    position: among(['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P']),
    height: integer(60, 88),
    weight: integer(130, 420),
    hometown: word(80),
    ratings: ratings(FOOTBALL_RATING_COUNT),
    potential: integer(0, 100),
    dev: among([...traits, 'auto']),
    appearance: (v) => validAppearance('football', v),
  },
  mbb: {
    ...common,
    pos: among(POSITIONS),
    ht: integer(60, 92),
    wt: integer(150, 360),
    intl: word(40, true),
    r: ratings(RATING_COUNT),
    pot: integer(1, 99),
    dev: among(traits),
    appearance: (v) => validAppearance('basketball', v),
    styles: validBasketballStyles,
  },
};

/** Parse only editor-owned fields. An import cannot insert a player, identifiers, contracts or statistics. */
export function validateRosterEdits(
  raw: unknown,
  schools: Set<string>,
  football: Set<string>,
): RosterEdits {
  if (!object(raw)) throw Error('Roster edits must be grouped by school.');
  const result: RosterEdits = {};
  for (const [id, groups] of Object.entries(raw)) {
    if (!schools.has(id) || !object(groups))
      throw Error('Choose a game school for each roster edit.');
    const entry: RosterEdits[string] = {};
    for (const [sport, rows] of Object.entries(groups)) {
      if (
        (sport !== 'football' && sport !== 'mbb') ||
        !object(rows) ||
        (sport === 'football' && !football.has(id))
      )
        throw Error('Choose a sport the school plays for each roster edit.');
      const cleanRows: Record<string, Record<string, unknown>> = {};
      const jerseys = new Set<number>();
      for (const [slot, patch] of Object.entries(rows)) {
        if (
          !/^\d{1,3}$/.test(slot) ||
          String(Number(slot)) !== slot ||
          Number(slot) >= (sport === 'football' ? 105 : 15) ||
          !object(patch)
        )
          throw Error('Choose a player on the school’s starting roster.');
        const clean: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(patch)) {
          const rules = fields[sport];
          if (!Object.hasOwn(rules, key) || !rules[key](value))
            throw Error(`Invalid ${key} in the roster edits for ${id}.`);
          clean[key] = value;
        }
        if (sport === 'mbb') {
          if (typeof clean.number === 'number') {
            if (jerseys.has(clean.number))
              throw Error(`Two basketball players at ${id} have No. ${clean.number}.`);
            jerseys.add(clean.number);
          }
          if (typeof clean.intl === 'string' && !clean.intl.trim() && !clean.state)
            throw Error(
              `Give the basketball player at ${id} a home state when clearing their country.`,
            );
        }
        if (Object.keys(clean).length) cleanRows[slot] = clean;
      }
      if (Object.keys(cleanRows).length) entry[sport] = cleanRows;
    }
    if (Object.keys(entry).length) result[id] = entry;
  }
  return result;
}
