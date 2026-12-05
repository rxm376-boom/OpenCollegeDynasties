import * as DM from './det-math';
// Shared, tested statistics logic from the original feature; rendered natively in Dynasty.
type Facts = Record<string, unknown>;
type Conf = { id: string; name: string; tier?: string; teams: string[] };
/** One table row: a school's facts, or a conference's totals or averages. */
export type ReferenceRow = Facts & {
  id: string;
  name: string;
  conferenceId: string;
  conference: string;
  tier: string;
  count?: number;
  coverage?: Record<string, number>;
};
export type ReferenceOptions = {
  view?: string;
  figures?: string;
  query?: string;
  conference?: string;
  tier?: string;
  state?: string;
  control?: string;
  available?: string;
  rangeMetric?: string;
  min?: string;
  max?: string;
  sortKey?: string;
  direction?: string;
};
const referenceEngine = (() => {
  'use strict';
  const metrics: Record<string, { label: string; source: string; money?: boolean }> = {
    enrollment: { label: 'Total enrollment', source: 'enrollment' },
    endowment: { label: 'Endowment', money: true, source: 'publicFinance' },
    athleticsRevenue: { label: 'Athletics revenue', money: true, source: 'athletics' },
    stadiumCapacity: { label: 'Stadium capacity', source: 'stadiums' },
  };
  const valid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  function aggregate(teams: string[], schools: Record<string, Facts>, key: string) {
    const unique = [...new Set(teams)],
      values = unique.map((t) => schools[t]?.[key]).filter(valid),
      sum = values.reduce((a, b) => a + b, 0);
    return {
      total: values.length ? sum : null,
      average: values.length ? sum / values.length : null,
      count: values.length,
      schools: unique.length,
    };
  }
  function rows(
    conferences: Conf[],
    schools: Record<string, Facts>,
    options: ReferenceOptions = {},
  ): ReferenceRow[] {
    const owner = new Map<string, Conf>();
    for (const c of conferences) for (const t of c.teams) owner.set(t, c);
    const mode = options.view === 'conferences' ? 'conferences' : 'schools';
    let result: ReferenceRow[];
    if (mode === 'schools')
      result = Object.entries(schools).map(([name, f]) => ({
        ...f,
        id: name,
        name,
        conferenceId: owner.get(name)?.id || '__unassigned',
        conference: owner.get(name)?.name || 'Unassigned',
        tier: owner.get(name)?.tier || 'unassigned',
      }));
    else
      result = conferences.map((c) => {
        const members = [...new Set(c.teams)].filter((t) => schools[t]),
          values = Object.fromEntries(
            Object.keys(metrics).map((k) => [
              k,
              aggregate(members, schools, k)[options.figures === 'average' ? 'average' : 'total'],
            ]),
          );
        return {
          ...values,
          id: c.id,
          name: c.name,
          conferenceId: c.id,
          conference: c.name,
          tier: c.tier || 'unassigned',
          count: members.length,
          coverage: Object.fromEntries(
            Object.keys(metrics).map((k) => [k, aggregate(members, schools, k).count]),
          ),
        };
      });
    const query = (options.query || '').trim().toLowerCase(),
      inRange = (v: unknown) =>
        !options.rangeMetric ||
        ((options.min === '' ||
          options.min === undefined ||
          (valid(v) && v >= Number(options.min))) &&
          (options.max === '' ||
            options.max === undefined ||
            (valid(v) && v <= Number(options.max))));
    result = result.filter(
      (r) =>
        (!query ||
          [r.name, r.conference, r.city, r.state].some((v) =>
            String(v || '')
              .toLowerCase()
              .includes(query),
          )) &&
        (!options.conference || r.conferenceId === options.conference) &&
        (!options.tier || options.tier === 'all' || r.tier === options.tier) &&
        (mode !== 'schools' ||
          ((!options.state || r.state === options.state) &&
            (!options.control || r.control === options.control))) &&
        (!options.available || valid(r[options.available])) &&
        inRange(options.rangeMetric ? r[options.rangeMetric] : undefined),
    );
    const key = options.sortKey || 'name',
      direction = options.direction === 'desc' ? -1 : 1;
    return result.sort((a, b) => {
      const x = a[key],
        y = b[key],
        missing = (v: unknown) => v === null || v === undefined || v === '';
      if (missing(x)) return missing(y) ? DM.byText(a.name, b.name) : 1;
      if (missing(y)) return -1;
      const order =
        typeof x === 'number' && typeof y === 'number' ? x - y : DM.byText(String(x), String(y));
      return order * direction || DM.byText(a.name, b.name);
    });
  }
  function rankings(records: ReferenceRow[], key: string) {
    const available = records.filter((r) => valid(r[key]));
    return Object.fromEntries(
      available.map((r) => [
        r.id || r.name,
        {
          rank: 1 + available.filter((other) => (other[key] as number) > (r[key] as number)).length,
          total: available.length,
        },
      ]),
    );
  }
  // Albers equal-area projection for the contiguous US; Hawaii is an explicitly labeled inset.
  function project(lon: number, lat: number): [number, number] {
    if (lon < -140) return [100 + (lon + 161) * 14, 410 + (23 - lat) * 14];
    const rad = (x: number) => (x * Math.PI) / 180,
      p1 = rad(29.5),
      p2 = rad(45.5),
      n = (DM.sin(p1) + DM.sin(p2)) / 2,
      c = DM.pow(DM.cos(p1), 2) + 2 * n * DM.sin(p1),
      rho = Math.sqrt(c - 2 * n * DM.sin(rad(lat))) / n,
      r0 = Math.sqrt(c - 2 * n * DM.sin(rad(37.5))) / n,
      theta = n * rad(lon + 96);
    return [500 + rho * DM.sin(theta) * 1150, 290 - (r0 - rho * DM.cos(theta)) * 1150];
  }
  return { metrics, aggregate, project, valid, rows, rankings };
})();
export default referenceEngine;
