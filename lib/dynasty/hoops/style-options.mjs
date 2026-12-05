import { rimFinishes } from '../live/basketball-rim-finishes.mjs';

// Stable saved IDs. The option order matches basketball-binding.ts.
export const basketballStyleOptions = {
  stationary: {
    label: 'Standing dribble',
    options: [
      ['low', 'Low'],
      ['upright', 'Upright'],
    ],
  },
  moving: {
    label: 'Moving dribble',
    options: [
      ['long', 'Long push'],
      ['quick', 'Quick push'],
      ['close', 'Close carry'],
    ],
  },
  crossover: {
    label: 'Crossover',
    options: [
      ['sweep', 'Sweep'],
      ['quick', 'Quick'],
    ],
  },
  betweenLegs: {
    label: 'Between the legs',
    options: [
      ['stride', 'Stride'],
      ['drop', 'Drop'],
    ],
  },
  jumper: {
    label: 'Jump shot',
    options: [
      ['standard', 'Standard'],
      ['early', 'Early extension'],
      ['forward', 'Forward release'],
    ],
  },
  freeThrow: {
    label: 'Free-throw routine',
    options: [
      ['settle', 'Settle'],
      ['lift', 'Ball lift'],
      ['overhead', 'Overhead stretch'],
      ['rock', 'Rock back'],
    ],
  },
  bouncePass: {
    label: 'Bounce pass',
    options: [
      ['standard', 'Standard'],
      ['extended', 'Extended'],
    ],
  },
  defense: {
    label: 'Defensive stance',
    options: [
      ['ready', 'Ready'],
      ['wide', 'Wide'],
    ],
  },
  contest: {
    label: 'Contest and block',
    options: [
      ['compact', 'Compact landing'],
      ['wide', 'Wide landing'],
    ],
  },
  rebound: {
    label: 'Rebound',
    options: [
      ['gather', 'Gather'],
      ['high', 'High reach'],
    ],
  },
  idle: {
    label: 'Idle stance',
    options: [
      ['square', 'Square'],
      ['relaxed', 'Relaxed'],
      ['shift', 'Weight shift'],
    ],
  },
  lane: {
    label: 'Free-throw lane stance',
    options: [
      ['relaxed', 'Relaxed'],
      ['shift', 'Weight shift'],
    ],
  },
  dejected: {
    label: 'Disappointment',
    options: [
      ['subtle', 'Subtle'],
      ['expressive', 'Expressive'],
    ],
  },
  dunk: {
    label: 'Dunk',
    options: rimFinishes
      .filter((finish) => finish.style === 'dunk')
      .map(({ id, label }) => [id, label]),
  },
  layup: {
    label: 'Layup',
    options: rimFinishes
      .filter((finish) => finish.style === 'layup')
      .map(({ id, label }) => [id, label]),
  },
};

// Older saves omit newly introduced choices. Every choice present must be a known stable ID.
const allowed = new Map(
  Object.entries(basketballStyleOptions).map(([key, { options }]) => [
    key,
    new Set(options.map(([id]) => id)),
  ]),
);

export function validBasketballStyles(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) return false;
  return Object.entries(value).every(([key, id]) => allowed.get(key)?.has(id));
}
