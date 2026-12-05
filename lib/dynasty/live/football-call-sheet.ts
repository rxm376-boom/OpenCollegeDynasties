import type { Defense, Play } from '../playbook';

export const CALL_TYPE = {
  run: 'Run',
  quick: 'Quick Pass',
  medium: 'Medium Pass',
  deep: 'Deep Pass',
  option: 'Run-Pass Option',
  special: 'Special Teams',
  coverage: 'Coverage',
  pressure: 'Pressure',
  situational: 'Situational',
} as const;

export type CallType = keyof typeof CALL_TYPE;
export type SheetCall = Play | Defense;

export function callType(call: SheetCall): CallType {
  if ('formationId' in call) {
    if (call.kind !== 'pass') return call.kind;
    if (call.family === 'rpo') return 'option';
    if (call.depth <= 5 || call.targets[0]?.screen) return 'quick';
    return call.depth >= 13 ? 'deep' : 'medium';
  }
  if (call.pressure || call.family === 'pressure') return 'pressure';
  if (call.family === 'goal-line' || call.family === 'prevent') return 'situational';
  return 'coverage';
}

export type CallSituation = { down: number; distance: number; spot: number; tryForTwo: boolean };

/** A short choice of different answers for this down, drawn from the team's one playbook. */
export function suggestedCalls(
  ranked: SheetCall[],
  offense: boolean,
  { down, distance, spot, tryForTwo }: CallSituation,
) {
  const short = distance <= 3 || spot >= 95,
    long = distance >= 9,
    fourth = down === 4 && !tryForTwo;
  let choices: CallType[];
  if (!offense) choices = [short ? 'situational' : 'coverage', 'pressure', 'coverage'];
  else if (fourth && !short) choices = ['special', long ? 'deep' : 'medium', 'quick'];
  else if (down >= 3 && long && !tryForTwo) choices = ['deep', 'medium', 'quick'];
  else choices = ['run', 'quick', 'medium'];
  const available = ranked.filter(
    (call) =>
      !('formationId' in call) ||
      (call.use !== 'last-play' && (short || call.use !== 'short-yardage')),
  );
  const picks: SheetCall[] = [];
  for (const type of choices) {
    const pick =
      type === 'special'
        ? available.find((call) => call.id === (spot >= 68 ? 'field-goal' : 'punt'))
        : available.find(
            (call) => callType(call) === type && !picks.some((picked) => picked.call === call.call),
          );
    if (pick) picks.push(pick);
  }
  for (const call of available) {
    if (picks.length === 3) break;
    if (callType(call) !== 'special' && !picks.some((picked) => picked.call === call.call))
      picks.push(call);
  }
  return picks;
}
