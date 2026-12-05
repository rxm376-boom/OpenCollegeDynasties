'use client';
// Founding a new school: a spot on the map, the FCS conference it joins (its basketball team goes
// with it), its name, town and colors, and how it starts out (a bootstrapped community start or
// booster money).
// The school is saved into a universe file, so it is there for every dynasty and league started
// from that universe.
import { Facts, Field, Readout } from './ui';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, MapPin } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as HD from '../../lib/dynasty/hoops/data';
import { Notice, Sheet } from './overlay';

type MapData = {
  states: { state: string; path: string; name: string }[];
  schools: { name: string; state: string; xy: number[] }[];
};
type Spot = { x: number; y: number; lat: number; lon: number; state: string };
const STEPS = ['Place', 'Conference', 'Identity', 'Founding plan'];
const US = [0, 40, 1000, 500];

/** Latitude and longitude at a map point, fitted from the schools nearest to it. */
function locate(
  anchors: { x: number; y: number; lat: number; lon: number; state: string }[],
  x: number,
  y: number,
  state: string,
) {
  const local = anchors.filter((a) => a.state === state);
  // islands and far states lean on their own schools, or their one school
  const pool = ['AK', 'HI'].includes(state) ? local : anchors;
  if (pool.length < 3) {
    const a = pool[0];
    return a ? { lat: a.lat, lon: a.lon } : state === 'AK' ? { lat: 61.2, lon: -149.9 } : undefined;
  }
  const near = pool
    .map((a) => ({ a, d: Math.hypot(a.x - x, a.y - y) }))
    .sort((p, q) => p.d - q.d)
    .slice(0, 8);
  // weighted least squares for lat and lon as x*p + y*q + r
  const m = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    vlat = [0, 0, 0],
    vlon = [0, 0, 0];
  for (const { a, d } of near) {
    const w = 1 / (d + 8),
      v = [a.x, a.y, 1];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) m[i][j] += w * v[i] * v[j];
      vlat[i] += w * v[i] * a.lat;
      vlon[i] += w * v[i] * a.lon;
    }
  }
  const solve = (b: number[]) => {
    const det = (k: number[][]) =>
        k[0][0] * (k[1][1] * k[2][2] - k[1][2] * k[2][1]) -
        k[0][1] * (k[1][0] * k[2][2] - k[1][2] * k[2][0]) +
        k[0][2] * (k[1][0] * k[2][1] - k[1][1] * k[2][0]),
      d = det(m);
    if (!d) return undefined;
    return [0, 1, 2].map(
      (c) => det(m.map((row, i) => row.map((v, j) => (j === c ? b[i] : v)))) / d,
    );
  };
  const p = solve(vlat),
    q = solve(vlon);
  if (!p || !q) return { lat: near[0].a.lat, lon: near[0].a.lon };
  return { lat: p[0] * x + p[1] * y + p[2], lon: q[0] * x + q[1] * y + q[2] };
}

function PlaceMap({ spot, onSpot }: { spot?: Spot; onSpot: (s: Spot) => void }) {
  const [data, setData] = useState<MapData>(),
    [box, setBox] = useState(US),
    [note, setNote] = useState('');
  useEffect(() => {
    let live = true;
    fetch('/dynasty-map.json')
      .then((r) => r.json())
      .then((d) => live && setData(d as MapData));
    return () => {
      live = false;
    };
  }, []);
  const anchors = useMemo(
    () =>
      (data?.schools ?? []).flatMap((s) => {
        const f = E.schoolFact(E.activeName(s.name));
        return f?.latitude
          ? [{ x: s.xy[0], y: s.xy[1], lat: f.latitude, lon: f.longitude, state: s.state }]
          : [];
      }),
    [data],
  );
  if (!data) return <p className="fine-print">Loading the map…</p>;
  const size = box[2] / 1000;
  return (
    <div className="found-map">
      <div className="map-actions">
        <span className="fine-print">
          {note ||
            (spot ? 'Tap again to move the campus.' : 'Tap the map where your campus will be.')}
        </span>
        {box !== US && (
          <button type="button" className="small" onClick={() => setBox(US)}>
            Whole map
          </button>
        )}
      </div>
      <svg
        viewBox={box.join(' ')}
        role="img"
        aria-label="Map of the United States. Tap to place your campus."
        onClick={(e) => {
          const state = (e.target as Element).closest('[data-state]')?.getAttribute('data-state');
          if (!state) return setNote('Tap inside a state.');
          const svg = e.currentTarget,
            pt = svg.createSVGPoint();
          pt.x = e.clientX;
          pt.y = e.clientY;
          const at = pt.matrixTransform(svg.getScreenCTM()!.inverse()),
            place = locate(anchors, at.x, at.y, state);
          if (!place) return setNote('Choose another spot.');
          setNote('');
          onSpot({ x: at.x, y: at.y, state, ...place });
          setBox([at.x - 130, at.y - 65, 260, 130]);
        }}
      >
        {data.states.map((s) => (
          <path
            key={s.state}
            data-state={s.state}
            d={s.path}
            className={spot?.state === s.state ? 'chosen' : ''}
            strokeWidth={size}
          >
            <title>{s.name}</title>
          </path>
        ))}
        {data.schools.map((s) => (
          <circle
            key={s.name}
            cx={s.xy[0]}
            cy={s.xy[1]}
            r={3.2 * size}
            className="found-map-school"
          />
        ))}
        {spot && (
          <g transform={`translate(${spot.x},${spot.y}) scale(${size})`} className="found-map-spot">
            <circle r={14} />
            <circle r={5} />
          </g>
        )}
      </svg>
    </div>
  );
}

/**
 * The founding sheet. `conferences` is the map the school joins (setup's alignment as the player
 * has it); left out, it is the universe file's own map.
 */
export function FoundSchool({
  file,
  conferences,
  onFounded,
  onClose,
}: {
  file?: E.UniverseFile;
  conferences?: E.Conference[];
  onFounded: (file: E.UniverseFile, school: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const map = useMemo(
    () => conferences ?? E.fileAlignment(file, true) ?? E.alignments(true),
    [conferences, file],
  );
  const [step, setStep] = useState(0),
    [spot, setSpot] = useState<Spot>(),
    [city, setCity] = useState(''),
    [conference, setConference] = useState(''),
    [name, setName] = useState(''),
    [nickname, setNickname] = useState(''),
    [abbr, setAbbr] = useState(''),
    [primary, setPrimary] = useState('#1f4e79'),
    [secondary, setSecondary] = useState('#f2c14e'),
    [plan, setPlan] = useState<E.FoundingPlan>('community'),
    [working, setWorking] = useState(false),
    [error, setError] = useState('');
  const options = useMemo(
    () => (spot ? E.foundingOptions(spot.lat, spot.lon, spot.state, map) : undefined),
    [spot, map],
  );
  const id = name.trim().replace(/\s+/g, ' '),
    short = abbr.trim().toUpperCase() || E.initialsOf(id || 'New School'),
    joins = options?.conferences.find((c) => c.name === conference);
  function place(s: Spot) {
    setSpot(s);
    const o = E.foundingOptions(s.lat, s.lon, s.state, map);
    setCity(o.city);
    setConference(o.conferences[0]?.name ?? '');
  }
  function check(i: number) {
    if (i >= 1 && !spot) return 'Tap the map to place your campus.';
    if (i >= 2 && !joins) return 'Choose a conference.';
    if (i >= 3) {
      if (id.length < 3) return 'Name your school.';
      if (E.schoolFact(id) || HD.schoolFact(id)) return id + ' is already a school.';
      if (!nickname.trim()) return 'Give the school a nickname.';
      if (!city.trim()) return 'Name its town.';
    }
    return '';
  }
  function go(i: number) {
    const problem = i > step ? check(i) : '';
    setError(problem);
    if (problem) return;
    setStep(i);
    document.querySelector('.overlay-panel')?.scrollIntoView({ block: 'start' });
    document.querySelector('.overlay-content')?.scrollTo({ top: 0 });
  }
  async function found() {
    const problem = check(3);
    if (problem) return setError(problem);
    setWorking(true);
    setError('');
    try {
      const next = E.foundSchool(
        file,
        {
          id,
          abbr: short,
          nickname: nickname.trim(),
          primary,
          secondary,
          city: city.trim(),
          state: spot!.state,
          lat: spot!.lat,
          lon: spot!.lon,
          plan,
          hoopsConference: joins!.hoops.id,
        },
        conference,
        conferences,
      );
      await onFounded(next, id);
    } catch (e) {
      setError((e as Error).message);
      setWorking(false);
    }
  }
  const PLANS: [E.FoundingPlan, string, string][] = [
    [
      'community',
      'Community start',
      'Built on local support and not much else. Every dollar counts.',
    ],
    ['boosters', 'Booster-backed', 'Boosters put up the money for a solid cushion to start with.'],
  ];
  const actions = (
    <>
      {step > 0 ? (
        <button type="button" onClick={() => go(step - 1)}>
          <ArrowLeft size={15} /> Back
        </button>
      ) : null}
      {step < 3 ? (
        <button type="button" className="primary" onClick={() => go(step + 1)}>
          Next <ArrowRight size={15} />
        </button>
      ) : (
        <button type="button" className="primary" disabled={working} onClick={() => void found()}>
          <Check size={15} /> Create school
        </button>
      )}
    </>
  );
  return (
    <Sheet title="Create a custom school" close={onClose} actions={actions}>
      <div className="found-school">
        <nav className="setup-steps" aria-label="Create a custom school">
          {STEPS.map((label, i) => (
            <button
              type="button"
              key={label}
              aria-current={step === i ? 'step' : undefined}
              className={step === i ? 'selected' : i < step ? 'done' : ''}
              onClick={() => go(i)}
            >
              <span>{i < step ? <Check size={16} /> : i + 1}</span>
              {label}
            </button>
          ))}
        </nav>
        {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
        {step === 0 && (
          <>
            <PlaceMap spot={spot} onSpot={place} />
            {spot && options && (
              <p className="found-place">
                <MapPin size={15} />
                {` Near ${options.city}, ${spot.state}`}
              </p>
            )}
          </>
        )}
        {step === 1 && options && (
          <>
            <div className="conference-pick">
              {options.conferences.map((c) => (
                <button
                  type="button"
                  key={c.name}
                  className={conference === c.name ? 'chosen' : ''}
                  onClick={() => setConference(c.name)}
                >
                  <span>
                    <b>{c.label}</b>
                    <Facts
                      items={[
                        { label: 'Football', value: c.teams + ' schools' },
                        {
                          label: 'Basketball',
                          value:
                            c.hoops.name === c.label ? c.hoops.teams + ' schools' : c.hoops.name,
                        },
                        { label: 'Distance', value: c.miles.toLocaleString() + ' mi' },
                      ]}
                    />
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        {step === 2 && (
          <div className="found-identity">
            <img
              className="school-logo"
              src={E.customLogo({ name: id || 'New School', primary, secondary })}
              alt=""
              width={96}
              height={96}
            />
            <label>
              School name
              <input
                aria-label="School name"
                maxLength={40}
                placeholder={city.trim() ? city.trim() + ' Tech' : 'School name'}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="field-row">
              <Field label="Nickname">
                <input
                  aria-label="School nickname"
                  maxLength={30}
                  placeholder="Sharks"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                />
              </Field>
              <Field label="Short name">
                <input
                  aria-label="Short name"
                  maxLength={5}
                  placeholder={short}
                  value={abbr}
                  onChange={(e) => setAbbr(e.target.value)}
                />
              </Field>
            </div>
            <label>
              {`Hometown${spot ? ' (' + spot.state + ')' : ''}`}
              <input
                aria-label="Hometown"
                maxLength={40}
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </label>
            <div className="field-row">
              <Field label="Primary color">
                <input
                  type="color"
                  aria-label="Primary color"
                  value={primary}
                  onChange={(e) => setPrimary(e.target.value)}
                />
              </Field>
              <Field label="Secondary color">
                <input
                  type="color"
                  aria-label="Secondary color"
                  value={secondary}
                  onChange={(e) => setSecondary(e.target.value)}
                />
              </Field>
            </div>
          </div>
        )}
        {step === 3 && options && (
          <>
            <div role="group" aria-label="Founding plan" className="found-plans">
              {PLANS.map(([key, title, blurb]) => {
                const p = E.FOUNDING_PLANS[key];
                return (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={plan === key}
                    onClick={() => setPlan(key)}
                  >
                    <b>{title}</b>
                    <small>{blurb}</small>
                    <Readout
                      items={[
                        { label: 'Budget', value: `${E.money(options.budget[key])}/yr` },
                        {
                          label: 'Football Stadium',
                          value: `${p.stadium.toLocaleString()} seats`,
                        },
                        { label: 'Students', value: p.enrollment.toLocaleString() },
                        { label: 'Program Strength', value: p.grade },
                      ]}
                    />
                  </button>
                );
              })}
            </div>
            <p className="fine-print">{`Joins the ${joins?.label ?? conference}${/(Conference|League)$/.test(joins?.label ?? '') ? '' : ' conference'}.`}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}
