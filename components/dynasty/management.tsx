'use client';
import { SchoolCell, useSort } from './dense-table';
import { Grade } from './app-parts';
import { Select, Readout, ReadoutRow, Facts } from './ui';
import { SeasonStatistics } from './history';
import { ConferenceHistory, NationalRivalries, RivalryBook, TraditionsPanel } from './heritage';
import { useState } from 'react';
import { Tabs } from './tabs';
import { useFullWorld } from './archive';
import * as E from '../../lib/dynasty/engine';
import {
  AllTimeTable,
  SeasonArchive,
  SeasonAwards,
  SeasonBowls,
  SeasonChampions,
} from './season-archive';
import { DecisionPreview } from './experience';

type Run = (a: E.Action) => Promise<void>;
export function ForecastPanel({ world: w }: { world: E.World }) {
  // Once the season's books are closed, the outlook starts with next season.
  const start = E.openBooks(w),
    rows = Array.from({ length: 5 }, (_, i) => E.finance(w, w.user, start + i));
  return (
    <section className="panel forecast-panel">
      <div className="section-heading">
        <h2>Five-year outlook</h2>
        <span className="muted">Known commitments</span>
      </div>
      <div className="table-wrap dense-table">
        {/* fixed order: year by year projection */}
        <table>
          <thead>
            <tr>
              <th>Season</th>
              <th className="num">Revenue estimate</th>
              <th className="num">Player contracts</th>
              <th className="num">Staff + operations</th>
              <th className="num">Projected net</th>
              <th className="num">NIL room</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, k) => (
              <tr key={r.year}>
                <td>{r.year}</td>
                <td className="num">{E.money(r.income)}</td>
                <td className="num">{E.money(r.salary)}</td>
                <td className="num">{E.money(r.operations + r.coach)}</td>
                <td className={'num ' + (r.net >= 0 ? 'up' : 'down')}>{E.money(r.net)}</td>
                <td className="num">
                  {E.money(
                    start + k
                      ? E.futureBudget(w, w.user, start + k - 1)
                      : E.schoolOf(w).nil + E.collectiveIncome(w, w.user) - r.salary,
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Readout>
        <ReadoutRow
          label="Estimated home attendance"
          value={rows[0].attendance.toLocaleString()}
          note={<>{`${Math.round(rows[0].occupancy * 100)}% occupancy at current price`}</>}
        />
        <ReadoutRow label="Estimated season ticket income" value={E.money(rows[0].tickets)} />
      </Readout>
      {rows[0].closing < 0 && (
        <p className="info-note">{`Current spending projects a ${E.money(-rows[0].closing)} cash shortfall.`}</p>
      )}
    </section>
  );
}
export function DepthPanel({ world: w, name = w.user }: { world: E.World; name?: string }) {
  return (
    <section className="panel">
      <div className="section-heading">
        <h2>Roster planning</h2>
        <span className="muted">Coach-managed depth</span>
      </div>
      <div className="depth-grid">
        {E.depth(w, name).map((d) => (
          <div key={d.position}>
            <b>{d.position}</b>
            <span>{d.starter?.name || 'No active player'}</span>
            <small>
              {`${d.players.length} players · ${d.gap ? d.gap + ' future needs' : 'Depth covered'}`}
            </small>
          </div>
        ))}
      </div>
    </section>
  );
}
function HistoryPanelView({
  world: w,
  profile,
  openPlayer,
}: {
  world: E.World;
  profile: (name: string) => void;
  openPlayer?: (id: string) => void;
}) {
  const [year, setYear] = useState(w.history[0]?.year || w.year),
    // Conference history follows one conference; every other view covers all schools
    [picked, setPicked] = useState(E.conferenceOf(w, w.user)?.name || w.conferences[0]?.name),
    [view, setView] = useState('seasons');
  const h = w.history.find((h) => h.year === year);
  const alumni = w.alumni || [];
  const careers = useSort(alumni, {
    name: (p) => p.name,
    school: (p) => p.school,
    pos: (p) => p.position,
    reason: (p) => p.reason,
    year: (p) => p.year,
    seasons: (p) => p.seasons,
    ability: (p) => p.ability,
  });
  return (
    <>
      <Tabs
        level={2}
        label="History sections"
        value={view}
        onChange={setView}
        items={[
          ['seasons', 'Season archive'],
          ['awards', 'Awards'],
          ['champions', 'Conference champions'],
          ['bowls', 'Bowls'],
          ['alltime', 'All-time'],
          ['statistics', 'Player statistics'],
          ['careers', 'Player careers'],
          ['rivalries', 'Rivalries'],
          ['conference', 'Conference history'],
        ]}
      />
      <div className="filter-bar">
        {view === 'conference' && (
          <Select
            aria-label="History conference"
            value={picked}
            onChange={(e) => setPicked(e.target.value)}
          >
            {w.conferences.map((c) => (
              <option key={c.id}>{c.name}</option>
            ))}
          </Select>
        )}
        {['seasons', 'awards', 'champions', 'bowls'].includes(view) ? (
          <Select
            aria-label="Archived season"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {w.history.map((h) => (
              <option key={h.year}>{h.year}</option>
            ))}
          </Select>
        ) : null}
      </div>
      {view === 'rivalries' ? (
        <NationalRivalries world={w} />
      ) : view === 'conference' ? (
        <ConferenceHistory key={picked} world={w} conference={picked} profile={profile} />
      ) : view === 'statistics' ? (
        <SeasonStatistics world={w} openPlayer={openPlayer} />
      ) : view === 'alltime' ? (
        <AllTimeTable world={w} profile={profile} />
      ) : ['seasons', 'awards', 'champions', 'bowls'].includes(view) ? (
        h ? (
          view === 'awards' ? (
            <SeasonAwards entry={h} />
          ) : view === 'champions' ? (
            <SeasonChampions world={w} entry={h} profile={profile} />
          ) : view === 'bowls' ? (
            <SeasonBowls entry={h} profile={profile} />
          ) : (
            <SeasonArchive key={h.year} world={w} entry={h} profile={profile} />
          )
        ) : (
          <p className="empty-state">No archive for this season yet.</p>
        )
      ) : (
        <>
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {careers.head('Player', 'name')}
                  {careers.head('School', 'school')}
                  {careers.head('Pos', 'pos')}
                  {careers.head('Departure', 'reason', 'col-wide')}
                  {careers.head('Year', 'year', 'num')}
                  {careers.head('Seasons', 'seasons', 'num col-wide')}
                  {careers.head('Final ability', 'ability', 'num')}
                </tr>
              </thead>
              <tbody>
                {careers.rows.slice(0, 150).map((p) => (
                  <tr key={p.id + '-' + p.year}>
                    <td>
                      {openPlayer ? (
                        <button className="name-link" onClick={() => openPlayer(p.id)}>
                          {p.name}
                        </button>
                      ) : (
                        p.name
                      )}
                      <Facts items={[p.state, p.redshirted && 'RS']} />
                    </td>
                    <td>
                      <SchoolCell name={p.school} />
                    </td>
                    <td>{p.position}</td>
                    <td className="col-wide">{p.reason}</td>
                    <td className="num">{p.year}</td>
                    <td className="num col-wide">{p.seasons}</td>
                    <td className="num">
                      <Grade letter={E.grade(p.ability)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fine-print">{`${alumni.length} careers match · showing up to 150`}</p>
        </>
      )}
    </>
  );
}

export function GameRevenuePanel({
  world: w,
  run,
  readOnly,
  busy,
}: {
  world: E.World;
  run: Run;
  readOnly: boolean;
  busy: boolean;
}) {
  const [selected, setSelected] = useState(''),
    [price, setPrice] = useState(65),
    all = E.gameRevenues(w),
    // the TV money of the season the books are open for: after a season settles, the next one
    f = E.finance(w, w.user, E.openBooks(w)),
    { rows, head } = useSort(
      all,
      {
        week: (r) => r.game.week,
        opponent: (r) => r.game.away,
        price: (r) => r.price,
        attendance: (r) => r.attendance,
        tickets: (r) => r.tickets,
        extras: (r) => r.extras,
        media: (r) => r.media,
        total: (r) => r.total,
      },
      { asc: ['week'] },
    );
  return (
    <>
      <section className="panel">
        <div className="section-heading">
          <h2>Game revenue</h2>
          <span className="muted">{`${w.user} · ${w.year}`}</span>
        </div>
        <Readout>
          <ReadoutRow
            label="Home-game income"
            value={E.money(f.tickets + f.extras)}
            note="Tickets + concessions / parking"
          />
          <ReadoutRow
            label="Annual conference TV"
            value={E.money(f.media)}
            note="Paid once at season settlement"
          />
        </Readout>
      </section>
      <div className="table-wrap dense-table">
        <table>
          <thead>
            <tr>
              {head('Wk', 'week', 'num')}
              {head('Opponent', 'opponent')}
              {head('Price', 'price', 'num')}
              {head('Attendance', 'attendance', 'num col-wide')}
              {head('Tickets', 'tickets', 'num col-wide')}
              {head('Concessions / parking', 'extras', 'num col-wide')}
              {head('TV allocation', 'media', 'num col-wide')}
              {head('Total', 'total', 'num')}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.game.id}>
                <td className="num">{r.game.week}</td>
                <td>
                  <SchoolCell name={r.game.away} />
                  <small>{r.booked ? 'Played · gate locked' : 'Projected'}</small>
                </td>
                <td className="num">{`$${r.price}`}</td>
                <td className="num col-wide">
                  {r.attendance.toLocaleString()}
                  <small>{`${Math.round((r.attendance / r.capacity) * 100)}% capacity`}</small>
                </td>
                <td className="num col-wide">{E.money(r.tickets)}</td>
                <td className="num col-wide">{E.money(r.extras)}</td>
                <td className="num col-wide">{E.money(r.media)}</td>
                <td className="num">{E.money(r.total)}</td>
                <td className="row-actions">
                  {!r.booked && r.game.week >= w.week && w.phase === 'regular' && (
                    <button
                      className="small"
                      disabled={readOnly || busy}
                      onClick={() => {
                        setSelected(r.game.id);
                        setPrice(r.price);
                      }}
                    >
                      Set price
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={2}>
                Season total
              </th>
              <td />
              <td className="col-wide" />
              <td className="num col-wide">{E.money(f.tickets)}</td>
              <td className="num col-wide">{E.money(f.extras)}</td>
              <td className="num col-wide">{E.money(f.media)}</td>
              <td className="num">{E.money(f.tickets + f.extras + f.media)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {selected && (
        <form
          className="panel"
          onSubmit={async (e) => {
            e.preventDefault();
            await run({ type: 'gameTicket', id: selected, amount: price });
            setSelected('');
          }}
        >
          <h3>Price for {all.find((r) => r.game.id === selected)?.game.away}</h3>
          <label>
            Average ticket price ($)
            <input
              aria-label="Game ticket price"
              type="number"
              min={10}
              max={250}
              value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
            />
          </label>
          <DecisionPreview world={w} action={{ type: 'gameTicket', id: selected, amount: price }} />
          <div className="action-row">
            <button
              className="primary"
              disabled={
                busy ||
                readOnly ||
                !E.previewDecision(w, { type: 'gameTicket', id: selected, amount: price })
                  .canConfirm
              }
            >
              Apply price
            </button>
            <button type="button" onClick={() => setSelected('')}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <RivalryBook world={w} run={run} busy={busy} readOnly={readOnly} />
      <TraditionsPanel world={w} run={run} busy={busy} readOnly={readOnly} />
    </>
  );
}

/** Departed players come from the season archive, loaded while this is shown. */
export function HistoryPanel(props: Parameters<typeof HistoryPanelView>[0]) {
  const w = useFullWorld(props.world);
  return w ? <HistoryPanelView {...props} world={w} /> : <p className="muted">Loading history…</p>;
}
