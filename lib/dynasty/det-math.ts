// Math that gives the same answer on every device. Browsers compute exp, log, pow, sin and the
// like with their own approximations, which can differ in the last digit between engines (Safari
// on an iPhone against Chrome), and in an online league one digit can flip a game. Members'
// devices play and re-check each turn, so the simulation uses these instead: they are built only
// from + - * /, sqrt, round and floor, which every engine computes exactly the same way.
// tests/league-sync.test.cjs checks them against the built-ins and guards the simulation's files.

const LN2_HI = 6.9314718036912381649e-1,
  LN2_LO = 1.9082149292705877e-10,
  LN2 = 0.6931471805599453,
  LN10 = 2.302585092994046,
  PI = 3.141592653589793,
  HALF_PI_HI = 1.5707963267341256,
  HALF_PI_LO = 6.07710050650619224932e-11,
  QUARTER_PI = 0.7853981633974483,
  SQRT2 = 1.4142135623730951;

// Powers of two by doubling, exact for every finite double.
const UP: number[] = [1],
  DOWN: number[] = [1];
for (let i = 1; i <= 1100; i++) {
  UP[i] = UP[i - 1] * 2;
  DOWN[i] = DOWN[i - 1] / 2;
}
const scale2 = (x: number, k: number) =>
  k >= 0
    ? k > 1023
      ? x * UP[1023] * UP[k - 1023]
      : x * UP[k]
    : k < -1022
      ? x * DOWN[1022] * DOWN[-k - 1022]
      : x * DOWN[-k];

export function exp(x: number): number {
  if (x !== x) return NaN;
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019412) return 0;
  const k = Math.round(x / LN2),
    r = x - k * LN2_HI - k * LN2_LO;
  // Taylor series for |r| <= 0.35: 18 terms put the error below the last digit.
  let sum = 1;
  for (let n = 18; n >= 1; n--) sum = 1 + (sum * r) / n;
  return scale2(sum, k);
}

/** Splits a positive finite x into m * 2^e with m in [sqrt(1/2), sqrt(2)), into `splitM` and
 *  `splitE` (nothing new a call: log runs on every read of a man's legs). */
let splitM = 1,
  splitE = 0;
function split(x: number) {
  let e = 0;
  while (x >= 2) {
    if (x >= UP[64]) {
      x *= DOWN[64];
      e += 64;
    } else {
      x /= 2;
      e++;
    }
  }
  while (x < 1) {
    if (x < DOWN[64]) {
      x *= UP[64];
      e -= 64;
    } else {
      x *= 2;
      e--;
    }
  }
  if (x > SQRT2) {
    x /= 2;
    e++;
  }
  splitM = x;
  splitE = e;
}

/** log(m) for m near 1, from atanh: 2 (s + s^3/3 + s^5/5 + ...) with s = (m - 1) / (m + 1). */
function logNearOne(m: number) {
  const s = (m - 1) / (m + 1),
    s2 = s * s;
  let sum = 0;
  for (let n = 25; n >= 1; n -= 2) sum = 1 / n + s2 * sum;
  return 2 * s * sum;
}

export function log(x: number): number {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  split(x);
  const m = splitM,
    e = splitE;
  return e * LN2_HI + (e * LN2_LO + logNearOne(m));
}
/** Exact for powers of two, so bracket sizes come out whole. */
export function log2(x: number): number {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  split(x);
  const m = splitM,
    e = splitE;
  return m === 1 ? e : e + logNearOne(m) / LN2;
}
export const log10 = (x: number) => log(x) / LN10;
export function log1p(x: number): number {
  if (x > -1e-4 && x < 1e-4) return x - (x * x) / 2 + (x * x * x) / 3;
  return log(1 + x);
}

/** e^x − 1, close for small x too: Kahan's (u − 1)·x / ln u on `exp`. */
export function expm1(x: number): number {
  const u = exp(x);
  if (u === 1) return x;
  if (u - 1 === -1) return -1;
  return ((u - 1) * x) / log(u);
}

export function pow(a: number, b: number): number {
  if (b === 0) return 1;
  if (a !== a || b !== b) return NaN;
  if (Number.isInteger(b) && Math.abs(b) <= 1024) {
    // repeated squaring: the same multiplications on every device
    let n = Math.abs(b),
      base = a,
      out = 1;
    while (n > 0) {
      if (n % 2 === 1) out *= base;
      base *= base;
      n = Math.floor(n / 2);
    }
    return b < 0 ? 1 / out : out;
  }
  if (a === 0) return b > 0 ? 0 : Infinity;
  if (a < 0) return NaN;
  return exp(b * log(a));
}

/** sin and cos of r in [-pi/4, pi/4] by Taylor series (each term's n·(n−1), an exact whole
 *  number, kept: the same division every call). */
const SIN_D = Float64Array.from({ length: 10 }, (_, i) => (21 - 2 * i) * (20 - 2 * i)),
  COS_D = Float64Array.from({ length: 11 }, (_, i) => (22 - 2 * i) * (21 - 2 * i));
function sinSmall(r: number) {
  const r2 = r * r;
  let sum = 1;
  for (let i = 0; i < 10; i++) sum = 1 - (r2 * sum) / SIN_D[i];
  return r * sum;
}
function cosSmall(r: number) {
  const r2 = r * r;
  let sum = 1;
  for (let i = 0; i < 11; i++) sum = 1 - (r2 * sum) / COS_D[i];
  return sum;
}
/** The remainder in [-pi/4, pi/4] the last `reduce` left (kept here rather than handed back in
 *  a pair, so a call makes nothing). */
let reduced = 0;
/** Quarter turns, with the remainder in `reduced`. */
function reduce(x: number) {
  const q = Math.round(x / (2 * QUARTER_PI));
  reduced = x - q * HALF_PI_HI - q * HALF_PI_LO;
  return ((q % 4) + 4) % 4;
}
export function sin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const q = reduce(x),
    r = reduced;
  return q === 0 ? sinSmall(r) : q === 1 ? cosSmall(r) : q === 2 ? -sinSmall(r) : -cosSmall(r);
}
export function cos(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const q = reduce(x),
    r = reduced;
  return q === 0 ? cosSmall(r) : q === 1 ? -sinSmall(r) : q === 2 ? -cosSmall(r) : sinSmall(r);
}

const TAN_EIGHTH = 0.41421356237309503;
/** atan's series terms 1/n, n = 41 down to 1 (each the same rounding as worked out at the call). */
const ATAN_TERMS = Float64Array.from({ length: 21 }, (_, i) => 1 / (41 - 2 * i));
function atanSmall(x: number) {
  const x2 = x * x;
  let sum = 0;
  for (let i = 0; i < 21; i++) sum = ATAN_TERMS[i] - x2 * sum;
  return x * sum;
}
export function atan(x: number): number {
  if (x !== x) return NaN;
  if (x < 0) return -atan(-x);
  if (x > 1) return 2 * QUARTER_PI - atan(1 / x);
  if (x > TAN_EIGHTH) return QUARTER_PI + atanSmall((x - 1) / (x + 1));
  return atanSmall(x);
}
export function atan2(y: number, x: number): number {
  if (y !== y || x !== x) return NaN;
  if (x === 0) return y > 0 ? PI / 2 : y < 0 ? -PI / 2 : 0;
  const a = atan(y / x);
  if (x > 0) return a;
  return y >= 0 ? a + PI : a - PI;
}
export const asin = (x: number) => atan2(x, Math.sqrt(1 - x * x));
export const acos = (x: number) => atan2(Math.sqrt(Math.max(0, 1 - x * x)), x);
export const hypot = (...v: number[]) => Math.sqrt(v.reduce((n, x) => n + x * x, 0));

/** Alphabetical order that doesn't depend on the device's language settings. */
export const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
