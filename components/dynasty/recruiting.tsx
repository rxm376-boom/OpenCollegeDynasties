'use client';
import { PageFrame } from './page-frame';
import { SchoolLogo, SchoolName } from './school-logo';
import { Tabs } from './tabs';
import { PlayerSchemeFit } from './game-plan';
import { PlayerPortrait } from './portrait';
import { PlayerStatistics } from './history';
import { ProfileHero, ProfileMark } from './player-profile';
import { RecruitingPlan } from './management-hub';
import { useRemembered } from './use-remembered';
import { StaffPicks } from './staff-picks';
import { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Search, SlidersHorizontal, Star, UserCheck } from 'lucide-react';
import { phaseTitle } from '../../lib/dynasty/divisions';
import * as E from '../../lib/dynasty/engine';
import { NilStanding, VisitPanel } from './roster-life';
import {
  compareBy,
  DensityToggle,
  SchoolCell,
  SortHeader,
  StarsCell,
  useSort,
} from './dense-table';
import { ListDetail } from './list-detail';
import { Sheet, PanelActions } from './overlay';
import { RecruitEditor } from './player-editor';
import {
  Field,
  homeStates,
  Readout,
  ReadoutRow,
  RecruitFilters,
  Select,
  Facts,
  Section,
  StatusFlag,
} from './ui';
import type { Modal } from './app-parts';
import { Grade } from './app-parts';
import { SchoolField } from './school-picker';
type Run = (a: E.Action) => Promise<void>;
type Props = {
  world: E.World;
  run: Run;
  readOnly: boolean;
  busy: boolean;
  setModal: (m: Modal) => void;
  initialSchool?: string;
  initialPosition?: string;
  /** Opens the player list on this tab (Your offers, from an outbid alert). */
  initialScope?: string;
  /** Plays the last signing day again, when it signed anyone. */
  replay?: () => void;
};
/**
 * A prospect's rating on the one scale each kind has, the same in both sports: a high-school
 * recruit's recruiting composite, a transfer's ability as a letter grade (he is a college player
 * already), never the two as numbers side by side.
 */
function ProspectRating({ p }: { p: E.Recruit }) {
  return p.player ? <Grade letter={E.grade(p.player.ability)} /> : <>{E.formatRating(p.rating)}</>;
}

export function Portrait({ player: p, cutout }: { player: E.Recruit; cutout?: boolean }) {
  return <PlayerPortrait subject={p} school={p.commitment || p.origin} cutout={cutout} />;
}
/** A prospect's stars; a transfer's are today's evaluation, not his stars out of high school. */
function Stars({ n, transfer }: { n: number; transfer?: boolean }) {
  return (
    <span
      className="recruit-stars"
      aria-label={n + (transfer ? ' stars as a transfer today' : ' stars')}
    >
      {'★'.repeat(n)}
      <span>{'★'.repeat(Math.max(0, 5 - n))}</span>
      {transfer && <small className="muted"> as a transfer</small>}
    </span>
  );
}
const size = (p: E.Recruit) => E.formatSize(p);
function PlayerRow({
  p,
  world: w,
  onPlayer,
  onSchool,
  fitSchool = w.user,
}: {
  p: E.Recruit;
  world: E.World;
  fitSchool?: string;
  onPlayer: (p: E.Recruit) => void;
  onSchool: (n: string) => void;
}) {
  const summary = E.recruitingSummary(w, p, fitSchool),
    // the row says where things stand in a word; the full line is on the player's card
    standing = summary.interest.split(' · ')[0];
  return (
    <article className={'recruit-row' + (p.commitment === w.user ? ' own-row' : '')}>
      <button
        className="recruit-row-open"
        onClick={() => onPlayer(p)}
        aria-label={'Open ' + p.name}
      />
      <span className="recruit-row-rank">{p.rank}</span>
      <Portrait player={p} />
      <div className="recruit-row-player">
        <b>
          {p.name}
          {w.board.includes(p.id) && (
            <Star size={12} fill="currentColor" aria-label="On your board" />
          )}
        </b>
        <span>
          {`${size(p) ? size(p) + ' · ' : ''}${p.hometown ? p.hometown + ', ' : ''}${p.state}`}
        </span>
        <small>
          {p.origin && (
            <>
              From <SchoolName name={p.origin} size={16} />
              {` · `}
            </>
          )}
          {`${p.position} No. ${p.positionRank} · ${p.state} No. ${p.stateRank}`}
        </small>
      </div>
      <div className="recruit-row-rating">
        <Stars n={p.stars} />
        <b>
          <ProspectRating p={p} />
        </b>
      </div>
      <span className="recruit-row-wants">
        <Facts items={summary.preferences.map((r) => ({ label: r.label, value: r.grade }))} />
      </span>
      <div className="recruit-row-fit">
        <small>Fit</small>
        <Grade letter={summary.fitGrade} />
      </div>
      <div className="recruit-row-status">
        <div className="recruit-row-logos">
          {summary.leaders.slice(0, p.commitment ? 1 : 2).map((n) => (
            <button key={n} onClick={() => onSchool(n)} aria-label={'View ' + n + ' recruiting'}>
              <SchoolLogo name={n} size={28} />
            </button>
          ))}
        </div>
        <span>
          <b>{p.commitment ? (p.commitment === w.user ? 'Signed here' : 'Signed') : standing}</b>
          <small>
            {p.commitment
              ? p.commitment
              : summary.offer
                ? E.exactMoney(summary.offer.amount) + ' × ' + summary.offer.years
                : p.offers.length + (p.offers.length === 1 ? ' bid' : ' bids')}
          </small>
        </span>
      </div>
      <ChevronRight className="recruit-row-go" size={18} aria-hidden="true" />
    </article>
  );
}
/** Column names over a list of recruit rows, on the same grid as the rows. */
function RecruitListHead() {
  return (
    <div className="recruit-row recruit-row-head" aria-hidden="true">
      <span className="recruit-row-rank">#</span>
      <span className="recruit-row-player">Player</span>
      <span className="recruit-row-rating">Rating</span>
      <span className="recruit-row-wants">What he wants</span>
      <span className="recruit-row-fit">Fit</span>
      <span className="recruit-row-status">Standing</span>
    </div>
  );
}
const DESCENDING = new Set(['stars', 'rating', 'bids', 'height', 'weight']);
/** The board as a dense, sortable table: one line a prospect, the picked one highlighted. */
function RecruitTable({
  world: w,
  players,
  market,
  sort,
  dir,
  picked,
  onSort,
  onPlayer,
}: {
  world: E.World;
  players: E.Recruit[];
  market: string;
  sort: string;
  dir: 'asc' | 'desc';
  picked?: string;
  onSort: (k: string) => void;
  onPlayer: (p: E.Recruit) => void;
}) {
  const head = (label: string, k: string, title?: string, className?: string) => (
    <SortHeader
      label={label}
      k={k}
      sort={sort}
      dir={dir}
      onSort={onSort}
      title={title}
      className={className}
    />
  );
  return (
    <div className="table-wrap dense-table">
      <table>
        <thead>
          <tr>
            {head('#', 'rank', 'National rank', 'num')}
            {head('Pos', 'position')}
            {head('Player', 'name')}
            {market !== 'class' && head('From', 'origin', 'Transfer from', 'col-wide')}
            {head('Ht', 'height', undefined, 'num col-wide')}
            {head('Stars', 'stars', undefined, 'col-wide')}
            {head('Rating', 'rating', undefined, 'num col-wide')}
            <th title={'Fit with ' + w.user}>Fit</th>
            {head('Offers', 'bids', undefined, 'num col-wide')}
            {head('Leader', 'status', 'Signed school or current leader')}
            <th className="col-wide">Status</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p) => {
            const summary = E.recruitingSummary(w, p),
              leader = p.commitment || summary.leaders[0];
            return (
              <tr
                key={p.id}
                className={
                  'pickable' +
                  (p.commitment === w.user ? ' own-row' : '') +
                  (picked === p.id ? ' picked' : '')
                }
                onClick={() => onPlayer(p)}
              >
                <td className="num">{p.rank}</td>
                <td>{p.position}</td>
                <td>
                  <button
                    className="name-link"
                    aria-pressed={picked === p.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayer(p);
                    }}
                  >
                    {p.name}
                    {w.board.includes(p.id) && (
                      <Star size={10} fill="currentColor" aria-label="On your board" />
                    )}
                  </button>
                </td>
                {market !== 'class' && (
                  <td className="col-wide">
                    {p.origin ? <SchoolCell name={p.origin} short /> : 'HS'}
                  </td>
                )}
                <td className="num col-wide">{E.formatHeight(p.height)}</td>
                <StarsCell stars={p.stars} />
                <td className="num col-wide">
                  <ProspectRating p={p} />
                </td>
                <td>
                  <Grade letter={summary.fitGrade} />
                </td>
                <td className="num col-wide">{p.offers.length}</td>
                <td>{leader ? <SchoolCell name={leader} short /> : '—'}</td>
                <td className="col-wide">
                  {p.commitment
                    ? p.commitment === w.user
                      ? 'Signed here'
                      : 'Signed'
                    : summary.offer
                      ? 'Offered ' + E.exactMoney(summary.offer.amount)
                      : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function OfferForm({
  p,
  world: w,
  run,
  close,
  busy,
  onDraft,
}: {
  p: E.Recruit;
  world: E.World;
  run: Run;
  close: () => void;
  busy: boolean;
  /** The offer as typed, before it is saved, for the panels that preview it. */
  onDraft: (o: E.Offer) => void;
}) {
  const old = p.offers.find((o) => o.school === w.user),
    [start] = useState(() => old ?? E.startingOffer(w, p)),
    [amount, setAmountState] = useState(start.amount),
    [years, setYearsState] = useState(start.years),
    setAmount = (n: number) => {
      setAmountState(n);
      onDraft({ school: w.user, amount: n, years });
    },
    setYears = (n: number) => {
      setYearsState(n);
      onDraft({ school: w.user, amount, years: n });
    },
    fit = E.fitBreakdown(w, p, { school: w.user, amount, years }),
    preview = E.previewDecision(w, { type: 'offer', id: p.id, amount, years });
  return (
    <form
      className="offer-form offer-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (!preview.canConfirm) return;
        run({ type: 'offer', id: p.id, amount, years });
        close();
      }}
    >
      <div className="offer-card-head">
        <h3>{old ? 'Your offer' : 'Make an offer'}</h3>
        <span className="offer-standing">
          {
            E.recruitingSummary(w, {
              ...p,
              offers: [
                ...p.offers.filter((o) => o.school !== w.user),
                { school: w.user, amount, years },
              ],
            }).interest
          }
        </span>
      </div>
      <div className="field-row">
        <Field label="Per year ($)">
          <input
            aria-label="Annual package"
            type="number"
            min={0}
            step={1000}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            required
          />
        </Field>
        <Field label="Length">
          <Select
            aria-label="Contract years"
            value={years}
            onChange={(e) => setYears(Number(e.target.value))}
          >
            {Array.from({ length: E.maxTerm(p.player || null) }, (_, i) => (
              <option key={i} value={i + 1}>
                {`${i + 1} ${i ? 'years' : 'year'}`}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Readout>
        <ReadoutRow label="Total" value={E.exactMoney(amount * years)} />
        <ReadoutRow label="To the player a year" value={E.exactMoney(fit.net)} />
        <ReadoutRow
          label="Left for This Offer"
          value={E.exactMoney(Math.max(0, E.offerRoom(w, p.id, years)))}
        />
      </Readout>
      {preview.errors.map((n) => (
        <StatusFlag tone="negative" key={n}>
          {n}
        </StatusFlag>
      ))}
      <div className="action-row">
        <button className="primary" disabled={busy || !preview.canConfirm}>
          {old ? 'Update offer' : 'Send offer'}
        </button>
        {old && (
          <button
            type="button"
            onClick={() => {
              run({ type: 'withdraw', id: p.id });
              close();
            }}
          >
            Withdraw
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            run({ type: 'board', id: p.id });
            close();
          }}
        >
          <Star size={15} />
          {` ${w.board.includes(p.id) ? 'On my board' : 'Add to board'}`}
        </button>
      </div>
      <NilStanding world={w} player={p} offer={{ school: w.user, amount, years }} />
      {p.fee > 0 && (
        <p className="fine-print">{`Transfer buyout: ${E.money(p.fee)}, taken from the package`}</p>
      )}
    </form>
  );
}
/** Open offers against the budget, and which would lapse if every player said yes. */
function OfferExposure({ world: w }: { world: E.World }) {
  const x = useMemo(() => E.offerExposure(w), [w]);
  if (!x.offers) return null;
  return (
    <p className={'fine-print' + (x.atRisk.length ? ' risk-label' : '')}>
      {`${w.phase === 'early' ? 'Early signing offers' : 'Open offers'} ${E.exactMoney(x.total)} a year against ${E.exactMoney(x.room)} of room. ${
        x.atRisk.length
          ? `If every player says yes, players decide best first and ${x.atRisk.length} lower-ranked offer${
              x.atRisk.length === 1 ? '' : 's'
            } would run out of budget or roster spots: ${x.atRisk
              .slice(0, 6)
              .map((r) => r.name)
              .join(', ')}${x.atRisk.length > 6 ? ` and ${x.atRisk.length - 6} more` : ''}.`
          : 'Every offer fits even if all of them are accepted.'
      }`}
    </p>
  );
}
function Prospect({
  p,
  world: w,
  run,
  readOnly,
  busy,
  close,
  onSchool,
  onEdit,
}: {
  p: E.Recruit;
  world: E.World;
  run: Run;
  readOnly: boolean;
  busy: boolean;
  close: () => void;
  onSchool: (name: string) => void;
  onEdit: () => void;
}) {
  const traits = E.recruitingTraits(p),
    factors = E.importantFactors(p),
    [draft, setDraft] = useState<E.Offer | null>(null),
    offer = draft ||
      p.offers.find((o) => o.school === w.user) || {
        school: w.user,
        amount: 150000,
        years: 1,
      },
    fit = E.fitBreakdown(w, p, offer),
    // ranked and priced the same way as the standing lines, so the panels always agree
    rows = E.rankedOffers(w, p).map((r) => r.o),
    // a completed visit shows the real competing numbers
    visited = !!E.visitWith(p, w.user)?.done;
  return (
    <>
      <ProfileHero
        school={p.commitment || p.origin}
        portrait={<Portrait player={p} cutout />}
        eyebrow={p.position + (p.origin ? ' · Transfer from ' + p.origin : '')}
        name={p.name}
        meta={(p.hometown ? p.hometown + ', ' : '') + p.state}
        marks={
          <ProfileMark label={p.player ? 'Ability' : 'Rating'}>
            {p.player ? (
              <ProspectRating p={p} />
            ) : (
              <span className="profile-mark-number">
                <ProspectRating p={p} />
              </span>
            )}
          </ProfileMark>
        }
        facts={[
          ['Height', E.formatHeight(p.height)],
          [
            'Weight',
            <>
              {`${p.weight ?? '—'} `}
              <small>lb</small>
            </>,
          ],
          ['Stars', p.stars + '★'],
          ['National', 'No. ' + p.rank],
          ['Position', 'No. ' + p.positionRank],
          ['State', 'No. ' + p.stateRank],
        ]}
      />
      {p.status === 'open' && !readOnly && (
        <OfferForm p={p} world={w} run={run} close={close} busy={busy} onDraft={setDraft} />
      )}
      <h3>{p.commitment ? 'Signed with ' + p.commitment : 'Who’s bidding'}</h3>
      {visited && !p.commitment && (
        <p className="fine-print">Your visit is done, so rival bids show their exact amounts.</p>
      )}
      {rows.length ? (
        <Readout>
          {rows.slice(0, 10).map((o, i) => (
            <ReadoutRow
              key={o.school}
              label={
                <button className="school-link" onClick={() => onSchool(o.school)}>
                  <SchoolLogo name={o.school} size={22} />
                  {` ${o.school}`}
                </button>
              }
              note={i === 0 ? 'High interest' : i < 3 ? 'Considering' : 'Interested'}
              value={
                (o.exact ? E.exactMoney(o.amount) : '~' + E.money(o.amount)) +
                (o.exact ? ' for ' + o.years + (o.years === 1 ? ' yr' : ' yrs') : '')
              }
            />
          ))}
        </Readout>
      ) : (
        <p className="empty-state">No bids yet.</p>
      )}
      {(p.status === 'open' || p.visits?.length) && (
        <VisitPanel world={w} player={p} run={run} disabled={readOnly || busy} close={close} />
      )}
      <section className="prospect-more">
        <h3>What he values and how you fit</h3>
        <RecruitingPlan world={w} player={p} offer={offer} />
        <div className="preference-chips">
          <span>{p.preferences.money > 0.65 ? 'Compensation first' : 'Balances pay and fit'}</span>
          <span>
            {`${
              w.conferences.find(
                (c) => c.id === p.preferences.conference || c.name === p.preferences.conference,
              )?.name || p.preferences.conference
            } preference`}
          </span>
          {factors.map((k) => (
            <span key={k}>{`Values ${E.FACTOR_LABELS[k].toLowerCase()}`}</span>
          ))}
          <span>
            {p.preferences.geography === 'home'
              ? 'Prefers home state'
              : p.preferences.geography === 'away'
                ? 'Prefers out of state'
                : p.preferences.geography === 'region'
                  ? p.preferences.region + ' preference'
                  : 'Open nationally'}
          </span>
          <span>
            {traits.tier === 'any'
              ? 'Open to either conference tier'
              : traits.tier === 'power'
                ? 'Prefers power conferences'
                : 'Prefers non-power conferences'}
          </span>
          {traits.favorite && <span>{`Grew up following ${traits.favorite}`}</span>}
          <span>
            {p.preferences.duration === 'security'
              ? 'Values contract security'
              : 'Values contract flexibility'}
          </span>
        </div>
        <section className="recruit-fit">
          <h3>{`How ${w.user} fits · ${E.recruitingSummary(w, p).interest}`}</h3>
          <Readout
            items={fit.rows
              .filter((r) => r.key !== 'money' && r.key !== 'term')
              .map((r) => ({
                label: r.label,
                note: factors.includes(r.key as (typeof factors)[number])
                  ? 'Priority'
                  : 'Secondary',
                value: <Grade letter={E.grade(r.score)} />,
              }))}
          />
        </section>
      </section>
      <section className="prospect-more">
        <PlayerSchemeFit world={w} player={p} />
        {p.player && (
          <PlayerStatistics world={w} id={p.player.id} name={p.name} position={p.position} />
        )}
      </section>
      {!readOnly && !w.league && !!w.commissioner && !p.player && (
        <PanelActions>
          <button type="button" disabled={busy} onClick={onEdit}>
            Edit recruit
          </button>
        </PanelActions>
      )}
    </>
  );
}

export default function Recruiting({
  world: w,
  run,
  readOnly,
  busy,
  setModal,
  initialSchool,
  initialPosition,
  initialScope,
  replay,
}: Props) {
  const [view, setView] = useState<'players' | 'rankings' | 'school'>(
      initialSchool ? 'school' : 'players',
    ),
    [conference, setConference] = useRemembered(w.id + ':recruit-conference', ''),
    [selected, setSelected] = useState(initialSchool || w.user),
    [scope, setScope] = useRemembered(w.id + ':recruit-scope', initialScope || 'all'),
    [scopeApplied, setScopeApplied] = useState(false),
    // Each tab keeps its own filters, so a filter set on All players never hides Your offers.
    tab = w.id + ':recruit:' + (view === 'players' ? scope : view),
    [market, setMarket] = useRemembered(tab + ':market', 'all'),
    [query, setQuery] = useRemembered(tab + ':query', ''),
    [position, setPosition] = useRemembered(
      tab + ':position:' + (initialPosition || 'browse'),
      initialPosition || '',
    ),
    [state, setState] = useRemembered(tab + ':state', ''),
    [stars, setStars] = useRemembered(tab + ':stars', ''),
    [page, setPage] = useState(0),
    [sort, setSort] = useRemembered(w.id + ':recruit-sort', 'rank'),
    [dir, setDir] = useRemembered<'asc' | 'desc'>(w.id + ':recruit-sort-dir', 'asc'),
    [density, setDensity] = useRemembered(w.id + ':recruit-density', 'table'),
    [picked, setPicked] = useState<string | null>(null);
  if (initialScope && !scopeApplied) {
    setScopeApplied(true);
    setScope(initialScope);
  }
  const transfer = market === 'transfers',
    allPlayers = useMemo(() => E.incomingClass(w), [w]),
    pool = market === 'all' ? allPlayers : transfer ? w.transfers : w.recruits,
    b = E.budget(w),
    exposure = useMemo(() => E.offerExposure(w), [w]);
  const schoolStats = useMemo(
    () =>
      w.schools
        .map((s) => E.classStats(w, s.name))
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)),
    [w],
  );
  const rank = (name: string) => {
    const own = schoolStats.find((s) => s.name === name)!;
    return own.count ? 1 + schoolStats.filter((s) => s.points > own.points).length : null;
  };
  function school(name: string) {
    setSelected(name);
    setView('school');
    setPicked(null);
    setModal(null);
    setPage(0);
    window.scrollTo({ top: 0 });
  }
  function player(p: E.Recruit) {
    setPicked(p.id);
  }
  function edit(p: E.Recruit) {
    setModal({
      title: 'Edit ' + p.name,
      body: (
        <RecruitEditor
          world={w}
          recruit={p}
          onCancel={() => setModal(null)}
          onSave={async (patch) => {
            await run({ type: 'editRecruit', id: p.id, patch });
            setModal(null);
          }}
        />
      ),
    });
  }
  const allowed = (name: string) => !conference || E.conferenceOf(w, name)?.id === conference;
  const rankings = useSort(
    schoolStats.filter((s) => allowed(s.name)),
    {
      rank: (s) => rank(s.name) ?? 9999,
      name: (s) => s.name,
      signed: (s) => s.count,
      recruits: (s) => s.recruits,
      transfers: (s) => s.transfers,
      five: (s) => s.stars[0],
      four: (s) => s.stars[1],
      three: (s) => s.stars[2],
      avg: (s) => s.average,
    },
    { asc: ['rank'] },
  );
  const ranks = useMemo(() => {
    const sorted = allPlayers
        .slice()
        .sort(
          (a, b) => E.recruitEvaluation(b) - E.recruitEvaluation(a) || a.id.localeCompare(b.id),
        ),
      pos: Record<string, number> = {},
      states: Record<string, number> = {};
    return new Map(
      sorted.map((p, i) => [
        p.id,
        {
          rank: i + 1,
          positionRank: (pos[p.position] = (pos[p.position] || 0) + 1),
          stateRank: (states[p.state] = (states[p.state] || 0) + 1),
        },
      ]),
    );
  }, [allPlayers]);
  const pickedPlayer = picked
      ? (() => {
          const p = allPlayers.find((x) => x.id === picked);
          return p ? { ...p, ...ranks.get(p.id) } : null;
        })()
      : null,
    prospect = (p: E.Recruit) => (
      <Prospect
        key={p.id}
        p={p}
        world={w}
        run={run}
        busy={busy}
        readOnly={readOnly}
        close={() => setPicked(null)}
        onSchool={school}
        onEdit={() => edit(p)}
      />
    );
  const SORTS: Record<string, (p: E.Recruit) => number | string> = {
    rank: (p) => ranks.get(p.id)!.rank,
    name: (p) => p.name,
    position: (p) => p.position,
    state: (p) => p.state,
    origin: (p) => p.origin || '',
    stars: (p) => p.stars,
    rating: (p) => p.rating,
    bids: (p) => p.offers.length,
    height: (p) => p.height ?? 0,
    weight: (p) => p.weight ?? 0,
    status: (p) => p.commitment || p.interest[0] || '~',
  };
  const shown = pool
    .filter(
      (p) =>
        p.name.toLowerCase().includes(query.toLowerCase()) &&
        (!position || p.position === position) &&
        (!state || p.state === state) &&
        (!stars || p.stars === Number(stars)) &&
        (scope === 'all' ||
          (scope === 'board' && w.board.includes(p.id)) ||
          (scope === 'signed' && p.commitment === w.user) ||
          (scope === 'offered' && p.offers.some((o) => o.school === w.user)) ||
          (scope === 'open' && p.status === 'open')),
    )
    .sort((a, b) =>
      sort === 'interest'
        ? Number(b.interest.includes(w.user)) - Number(a.interest.includes(w.user)) ||
          a.rank - b.rank
        : compareBy(SORTS[sort] || SORTS.rank, dir)(a, b) ||
          ranks.get(a.id)!.rank - ranks.get(b.id)!.rank,
    );
  const table = density === 'table',
    per = table ? 100 : 30;
  function sortBy(k: string) {
    change(() => {
      if (k === sort) setDir(dir === 'asc' ? 'desc' : 'asc');
      else {
        setSort(k);
        setDir(DESCENDING.has(k) ? 'desc' : 'asc');
      }
    });
  }
  const placed = (p: E.Recruit) =>
      (!position || p.position === position) && (!state || p.state === state),
    selectedStats = E.classStats(w, selected),
    classPlayers = allPlayers.filter(
      (p) =>
        p.commitment === selected ||
        (p.status === 'open' &&
          (p.offers.some((o) => o.school === selected) ||
            (selected === w.user && w.board.includes(p.id)))),
    ),
    signed = allPlayers.filter((p) => p.commitment === selected && placed(p)),
    targets = allPlayers
      .filter(
        (p) =>
          p.status === 'open' &&
          placed(p) &&
          (p.offers.some((o) => o.school === selected) ||
            (selected === w.user && w.board.includes(p.id))),
      )
      .sort((a, b) => ranks.get(a.id)!.rank - ranks.get(b.id)!.rank);
  function change(fn: () => void) {
    fn();
    setPage(0);
  }
  // Filters are remembered between visits, so the list always says which ones are hiding players.
  const activeFilters = [
    query && '“' + query + '”',
    position,
    state,
    stars && stars + ' stars',
    market === 'class' ? 'High-school recruits' : market === 'transfers' ? 'Transfer portal' : '',
  ].filter(Boolean) as string[];
  function clearFilters() {
    change(() => {
      setQuery('');
      setPosition('');
      setState('');
      setStars('');
      setMarket('all');
    });
  }

  const row = (raw: E.Recruit) => {
    const p = { ...raw, ...ranks.get(raw.id) };
    return (
      <PlayerRow
        key={p.id}
        p={p}
        world={w}
        fitSchool={view === 'school' ? selected : w.user}
        onPlayer={player}
        onSchool={school}
      />
    );
  };
  const filterRow = (
    <div className="field-row recruit-filter-row">
      <Field label="Player type">
        <Select value={market} onChange={(e) => change(() => setMarket(e.target.value))}>
          <option value="all">All incoming players</option>
          <option value="class">High-school recruits</option>
          <option value="transfers">Transfer portal</option>
        </Select>
      </Field>
      <RecruitFilters
        positions={E.POSITIONS}
        states={homeStates(pool)}
        position={position}
        state={state}
        onPosition={(v) => change(() => setPosition(v))}
        onState={(v) => change(() => setState(v))}
      />
      <Field label="Stars">
        <Select
          aria-label="Recruit stars"
          value={stars}
          onChange={(e) => change(() => setStars(e.target.value))}
        >
          <option value="">All ratings</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {`${n} stars`}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Sort">
        <Select
          aria-label="Recruit sort"
          value={sort}
          onChange={(e) => {
            const k = e.target.value;
            change(() => {
              setSort(k);
              setDir(DESCENDING.has(k) ? 'desc' : 'asc');
            });
          }}
        >
          <option value="rank">National rank</option>
          <option value="name">Name</option>
          <option value="interest">Interest in your school</option>
          <option value="position">Position</option>
          <option value="state">Home</option>
          <option value="stars">Stars</option>
          <option value="rating">Rating</option>
          <option value="bids">Offers</option>
        </Select>
      </Field>
    </div>
  );
  return (
    <div className="recruiting-desk">
      <PageFrame
        title={view === 'school' ? <SchoolName name={selected} size={32} /> : 'Recruiting'}
        detail={w.year + 1 + ' class'}
        tabs={
          <Tabs
            label="Recruiting sections"
            value={view}
            onChange={(key) => change(() => setView(key))}
            items={[
              ['players', 'Players'],
              ['rankings', 'Team rankings'],
              ['school', 'Team overview'],
            ]}
          />
        }
        actions={
          <>
            {replay && w.signingDay && (
              <button onClick={replay}>{`Replay ${w.signingDay.year + 1} Signing Day`}</button>
            )}
            {view === 'players' && (
              <button
                aria-label="Staff offers"
                disabled={readOnly || busy}
                onClick={() =>
                  setModal({
                    title: 'Prepare recruiting offers',
                    body: (
                      <>
                        <p>
                          Staff target roster needs within your player budget. You can revise or
                          withdraw unsigned bids.
                        </p>
                        <button
                          className="primary"
                          onClick={() => {
                            run({ type: 'delegate' });
                            setModal(null);
                          }}
                        >
                          Prepare staff offers
                        </button>
                      </>
                    ),
                  })
                }
              >
                <UserCheck size={16} /> Staff Offers
              </button>
            )}
          </>
        }
      />
      {/* Each tab shows only the filters it uses: player type narrows the player list, while
          conference and power schools narrow the team rankings and the team overview picker. */}
      {view === 'players' ? (
        <>
          <Tabs
            level={2}
            label="Recruiting view"
            value={scope as 'all' | 'board' | 'offered' | 'signed' | 'open'}
            onChange={(v) => change(() => setScope(v))}
            items={[
              ['all', 'All players'],
              ['board', 'Your board'],
              ['offered', 'Your offers'],
              ['signed', 'Your class'],
              ['open', 'Unsigned'],
            ]}
          />
        </>
      ) : (
        <div className="recruiting-controls">
          <label>
            Conference
            <Select
              aria-label="Recruiting conference"
              value={conference}
              onChange={(e) => {
                const id = e.target.value;
                change(() => setConference(id));
                const c = w.conferences.find((c) => c.id === id);
                if (view === 'school' && c && !c.teams.includes(selected))
                  setSelected(c.teams[0] || w.user);
              }}
            >
              <option value="">All conferences</option>
              {w.conferences.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
        </div>
      )}
      {view === 'players' && (w.phase === 'final' || w.phase === 'transfers') && (
        <StaffPicks world={w} run={run} busy={busy} readOnly={readOnly} />
      )}
      {view === 'players' && (
        <>
          <div className="recruit-search-row">
            <div className="search-control">
              <Search size={17} />
              <input
                aria-label="Search recruits"
                placeholder="Search players…"
                value={query}
                onChange={(e) => change(() => setQuery(e.target.value))}
              />
            </div>
            <Select
              className="desktop-only"
              aria-label="Position"
              value={position}
              onChange={(e) => change(() => setPosition(e.target.value))}
            >
              <option value="">All positions</option>
              {E.POSITIONS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </Select>
            <Select
              className="desktop-only"
              aria-label="Recruit stars"
              value={stars}
              onChange={(e) => change(() => setStars(e.target.value))}
            >
              <option value="">All stars</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {`${n} stars`}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => setModal({ title: 'Filters', body: () => filterRow })}
            >
              <SlidersHorizontal size={16} />
              {` Filters${activeFilters.length > 0 ? ' · ' + activeFilters.length : ''}`}
            </button>
          </div>
          <div className="recruit-list-header">
            <b>{`${shown.length.toLocaleString()} players`}</b>
            {activeFilters.length > 0 && (
              <span className="active-filters" role="status">
                <Facts items={activeFilters} />
                <button type="button" onClick={clearFilters}>
                  Clear filters
                </button>
              </span>
            )}
            <DensityToggle value={density} onChange={(v) => change(() => setDensity(v))} />
          </div>
          <ListDetail
            title={pickedPlayer?.name ?? ''}
            close={() => setPicked(null)}
            detail={pickedPlayer && prospect(pickedPlayer)}
            empty={
              <p>
                <ArrowRight size={18} aria-hidden="true" /> No player picked
              </p>
            }
            list={
              <>
                {table ? (
                  <RecruitTable
                    world={w}
                    players={shown.slice(page * per, page * per + per).map((p) => ({
                      ...p,
                      ...ranks.get(p.id),
                    }))}
                    market={market}
                    sort={sort}
                    dir={dir}
                    picked={picked ?? undefined}
                    onSort={sortBy}
                    onPlayer={player}
                  />
                ) : (
                  <div className="recruit-list">
                    {shown.length > 0 && <RecruitListHead />}
                    {shown.slice(page * per, page * per + per).map(row)}
                  </div>
                )}
                {!shown.length && <p className="empty-state">No players match these filters.</p>}
                <div className="pagination">
                  <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>
                  <span>{`${page + 1} / ${Math.max(1, Math.ceil(shown.length / per))}`}</span>
                  <button
                    disabled={(page + 1) * per >= shown.length}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </div>
              </>
            }
          />
        </>
      )}
      {view === 'rankings' && (
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {rankings.head('#', 'rank', 'num')}
                {rankings.head('School', 'name')}
                {rankings.head('Signed', 'signed', 'num')}
                {rankings.head('Recruits', 'recruits', 'num col-wide')}
                {rankings.head('Transfers', 'transfers', 'num col-wide')}
                {rankings.head('5★', 'five', 'num col-wide')}
                {rankings.head('4★', 'four', 'num col-wide')}
                {rankings.head('3★', 'three', 'num col-wide')}
                {rankings.head('Avg', 'avg', 'num')}
              </tr>
            </thead>
            <tbody>
              {rankings.rows.map((s) => (
                <tr
                  key={s.name}
                  className={'pickable' + (s.name === w.user ? ' own-row' : '')}
                  onClick={() => school(s.name)}
                >
                  <td className="num">{rank(s.name) || '—'}</td>
                  <td>
                    <button
                      className="name-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        school(s.name);
                      }}
                    >
                      <SchoolCell name={s.name} />
                    </button>
                  </td>
                  <td className="num">{s.count}</td>
                  <td className="num col-wide">{s.recruits}</td>
                  <td className="num col-wide">{s.transfers}</td>
                  <td className="num col-wide">{s.stars[0]}</td>
                  <td className="num col-wide">{s.stars[1]}</td>
                  <td className="num col-wide">{s.stars[2]}</td>
                  <td className="num">
                    <Grade letter={s.grade} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {view === 'school' && pickedPlayer && (
        <Sheet title={pickedPlayer.name} close={() => setPicked(null)}>
          {prospect(pickedPlayer)}
        </Sheet>
      )}
      {view === 'school' && (
        <>
          <div className="school-recruit-selector">
            <SchoolField
              label="School"
              value={selected}
              schools={w.schools.map((s) => s.name).filter((n) => allowed(n) || n === selected)}
              onChange={setSelected}
              detail={(n) => E.conferenceOf(w, n)?.name}
            />
          </div>
          <Section title="Recruiting class">
            <Readout>
              <ReadoutRow label="Conference" value={E.conferenceOf(w, selected)?.name ?? '—'} />
              <ReadoutRow label="Head coach" value={E.schoolOf(w, selected).coach.name} />
              <ReadoutRow
                label="Incoming class rank"
                value={
                  <>
                    {rank(selected) || '—'}
                    <button className="small" onClick={() => setView('rankings')}>
                      See All
                    </button>
                  </>
                }
              />
              <ReadoutRow
                label="Average evaluation"
                note="Recruits + transfers"
                value={<Grade letter={selectedStats.grade} />}
              />
              <ReadoutRow label="Recruits signed" value={selectedStats.recruits} />
              <ReadoutRow label="Transfers signed" value={selectedStats.transfers} />
            </Readout>
          </Section>
          <div className="field-row recruit-filter-row">
            <RecruitFilters
              positions={E.POSITIONS}
              states={homeStates(classPlayers)}
              position={position}
              state={state}
              onPosition={setPosition}
              onState={setState}
            />
          </div>
          <h3 className="recruit-section-title">Signed class</h3>
          {signed.length > 0 && (
            <div className="recruit-list">
              <RecruitListHead />
              {signed.sort((a, b) => ranks.get(a.id)!.rank - ranks.get(b.id)!.rank).map(row)}
            </div>
          )}
          {!signed.length && (
            <p className="empty-state">
              {position || state
                ? 'No signed players match these filters.'
                : 'No signed players yet.'}
            </p>
          )}
          <h3 className="recruit-section-title">{`Targets & offers (${targets.length})`}</h3>
          {selected === w.user && <OfferExposure world={w} />}
          {targets.length > 0 && (
            <div className="recruit-list">
              <RecruitListHead />
              {targets.slice(0, 60).map(row)}
            </div>
          )}
          {!targets.length && (
            <p className="empty-state">
              {position || state ? 'No targets match these filters.' : 'No active targets yet.'}
            </p>
          )}
        </>
      )}
      {['early', 'final', 'transfers'].includes(w.phase) && (
        <section className="recruit-deadline">
          <div>
            <b>{phaseTitle(w, E.phaseLabel)}</b>
            <Facts
              items={[
                { label: 'Offers deciding now', value: exposure.offers },
                exposure.later > 0 && {
                  label: 'On national signing day',
                  value: exposure.later,
                },
                { label: 'Available', value: E.money(b.available) },
              ]}
            />
            <OfferExposure world={w} />
          </div>
          <button
            className="primary"
            disabled={readOnly || busy}
            onClick={() => run({ type: 'advance' })}
          >
            {`${w.league ? 'Submit offers' : 'Finalize offers'} `}
            <ArrowRight size={16} />
          </button>
        </section>
      )}
    </div>
  );
}
