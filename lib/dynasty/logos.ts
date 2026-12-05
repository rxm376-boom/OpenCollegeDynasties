// School marks are each school's badge (or the logo a universe file gives it), reached through
// schoolFact(name).logo. Abbreviations come from the basketball school list, in the active
// universe's names.
import { schoolFact } from './hoops/data';

/** The short name shown on score bugs and graphics, e.g. "SOU". */
export function schoolAbbr(name: string) {
  const own = schoolFact(name)?.abbr;
  if (own) return own;
  if (/^[A-Z]{2,4}$/.test(name)) return name;
  const words = name.split(/\s+/);
  return words.length > 1
    ? words
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 4)
    : name.slice(0, 3).toUpperCase();
}
