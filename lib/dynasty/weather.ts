// Game-day weather for football: where the home school plays and when decide the temperature,
// the wind and whether it rains or snows, drawn once per game from its seed. Indoor stadiums
// have none of it. The live engine flies every throw and kick through this air (drag grows with
// cold, the wind carries the ball) and plays on this footing; the ratings sim reads the same
// game's weather for its throws and kicks.
import * as DM from './det-math';
import { luck, roll } from './live/run';

export type Weather = {
  /** Degrees Fahrenheit. */
  temp: number;
  /** Miles an hour, and where it blows toward across the field (radians: 0 toward +x). */
  wind: number;
  dir: number;
  sky: 'clear' | 'cloudy' | 'rain' | 'snow';
  indoor: boolean;
};

/** Schools whose stadium has a roof. */
const INDOOR = new Set([
  'Syracuse',
  'San Antonio',
  'Idaho',
  'State of Pocatello',
  'Northern Arizona',
  'Northern Iowa',
  'South Dakota',
]);

export const INDOOR_WEATHER: Weather = { temp: 70, wind: 0, dir: 0, sky: 'clear', indoor: true };
/** A still, dry, mild day outdoors. */
export const CALM: Weather = { temp: 65, wind: 0, dir: 0, sky: 'clear', indoor: false };

const normal = (r: () => number) => {
  const u = Math.max(1e-9, r()),
    v = r();
  return Math.sqrt(-2 * DM.log(u)) * DM.cos(2 * Math.PI * v);
};

/**
 * The weather for a game: the home stadium's latitude and the week set the normal temperature
 * (the south stays warm into December, the north turns cold by November), and the day moves it;
 * wind is light most days and strong on some; rain on about one game in seven, snow when it is
 * cold enough.
 */
export function gameWeather(seed: string, home: string, latitude: number, week: number): Weather {
  if (INDOOR.has(home)) return INDOOR_WEATHER;
  const l = luck(seed + ':weather'),
    r = () => roll(l),
    lat = latitude,
    // days since the start of September
    days = Math.max(0, (week - 1) * 7),
    temp = Math.round(
      88 - (lat - 28) * 0.85 - (days / 100) * (14 + (lat - 28) * 1.6) + normal(r) * 7,
    ),
    windy = r() < 0.12,
    wind = Math.round(Math.max(0, (windy ? 14 : 3) + Math.abs(normal(r)) * (windy ? 8 : 6))),
    dir = r() * 2 * Math.PI,
    wet = r() < 0.15,
    sky: Weather['sky'] = wet ? (temp <= 33 ? 'snow' : 'rain') : r() < 0.35 ? 'cloudy' : 'clear';
  return { temp, wind, dir, sky, indoor: false };
}

/** A wet ball and a wet field. */
export const wet = (w: Weather) => w.sky === 'rain' || w.sky === 'snow';
/** Grip underfoot, the friction coefficient of a cleat: about 1.3 on dry grass, less on wet
 *  grass and much less in snow, a little more on a dome's turf. */
export const footing = (w: Weather) =>
  w.indoor ? 1.35 : w.sky === 'rain' ? 1.05 : w.sky === 'snow' ? 0.75 : 1.3;
/** Air is denser in the cold: a ball's drag over its drag at 59°F. */
export const density = (w: Weather) => 519 / (w.temp + 460);
/** The wind on one snap, yards a second across the field: it gusts and eases from snap to snap. */
/** The day's wind, yards a second along the field (x, z): its speed and way, before a snap's
 *  gust moves it (`gust`, which goes about it either way). */
export function dayWind(w: Weather): [number, number] {
  if (!w.wind) return [0, 0];
  const speed = w.wind * (1760 / 3600); // @rule: miles an hour to yards a second
  return [DM.cos(w.dir) * speed, DM.sin(w.dir) * speed];
}
export function gust(w: Weather, seed: string): [number, number] {
  if (!w.wind) return [0, 0];
  const l = luck(seed + ':gust'),
    speed = w.wind * (0.7 + 0.6 * roll(l)) * (1760 / 3600),
    dir = w.dir + (roll(l) - 0.5) * 0.5;
  return [DM.cos(dir) * speed, DM.sin(dir) * speed];
}
