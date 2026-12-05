'use client';
import { useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import * as CAL from '../../lib/dynasty/calendar';
import * as PS from '../../lib/dynasty/postseason';
import * as FCS from '../../lib/dynasty/fcs';
import { ResultCell, RowAction, SchoolCell } from './dense-table';
import { footballBoard } from './playoff-board';
import { PlayButton, type PlayGame } from './play-live';
import { Sheet } from './overlay';
import { SchoolName } from './school-logo';
import { Readout, ReadoutRow, Section } from './ui';

type Fixture = {
  game: E.Game;
  label: string;
  date: Date;
  site?: string;
};

/** Games appear when their opponents are known. Keep the regular schedule's bye weeks. */
function fixtures(w: E.World, team: string) {
  const involves = (g: E.Game) => g.home === team || g.away === team;
  const games: Fixture[] = w.season.games.filter(involves).map((game) => ({
    game,
    label:
      game.kind === 'nonconference'
        ? 'Nonconference'
        : game.kind.charAt(0).toUpperCase() + game.kind.slice(1),
    date: CAL.gameDate(w.year, game),
  }));
  const post = PS.postseasonOf(w);
  const celebration = FCS.fcsSeason(w)?.celebration;
  for (const g of [
    ...(post?.titleGames ?? []),
    ...(post?.bowls ?? []),
    ...(celebration ? [celebration] : []),
  ]) {
    if (involves(g)) {
      games.push({
        game: g,
        label: g.name,
        date:
          g.at === undefined
            ? CAL.gameDate(w.year, g)
            : CAL.entryDate({ at: CAL.abs(w.year, g.at), day: g.day }),
        site: g.site,
      });
    }
  }
  const fcs = FCS.fcsSeason(w)?.field.includes(team) ?? false;
  if (fcs || w.field.includes(team)) {
    const board = footballBoard(w, fcs);
    for (const g of board.games) {
      const home = g.a.name,
        away = g.b.name;
      if (!home || !away || (team !== home && team !== away)) continue;
      const round = g.round;
      const week = fcs ? FCS.roundWeek(w, round) : E.playoffWeek(w, round);
      games.push({
        game: {
          id: (fcs ? 'fcs:' : 'playoff:') + g.id,
          home,
          away,
          week,
          kind: 'playoff',
          neutral: fcs ? round === board.rounds.length - 1 : E.playoffNeutral(w, round),
          winner: g.winner ?? null,
          homeScore: g.a.score,
          awayScore: g.b.score,
        },
        label: board.rounds[round].name,
        date: CAL.weekDay(w.year, fcs ? CAL.footballWeek(week) : CAL.playoffRoundWeek(w, round)),
      });
    }
  }
  if (!games.length) return [];
  const regularWeeks = E.seasonWeeks(w);
  const weeks = CAL.byWeek(games, (f) => f.game.week);
  const rows: { week: number; fixture?: Fixture }[] = [];
  for (let week = 1; week <= regularWeeks; week++) {
    const regular = weeks.get(week);
    if (regular?.length) rows.push(...regular.map((fixture) => ({ week, fixture })));
    else rows.push({ week });
  }
  for (const fixture of games
    .filter((f) => f.game.week > regularWeeks)
    .sort((a, b) => +a.date - +b.date))
    rows.push({ week: fixture.game.week, fixture });
  return rows;
}

export default function ScheduleCenter({
  world: w,
  team,
  play,
  box,
  profile,
  readOnly,
  busy,
}: {
  world: E.World;
  team: string;
  play: PlayGame;
  box: (id: string) => void;
  profile: (n: string) => void;
  readOnly: boolean;
  busy: boolean;
}) {
  const [picked, pick] = useState<string>();
  const rows = fixtures(w, team);
  const selected = picked ? rows.find((r) => r.fixture?.game.id === picked)?.fixture : undefined;
  const overall = PS.record(w, team);
  const record = E.standings(w).find((r) => r.team === team);
  if (!rows.length) return <p className="empty-state">No games scheduled.</p>;
  return (
    <div className="schedule-center">
      <Section title="Record">
        <Readout>
          <ReadoutRow label="Overall" value={overall.wins + '–' + overall.losses} />
          <ReadoutRow label="Conference" value={(record?.cw ?? 0) + '–' + (record?.cl ?? 0)} />
        </Readout>
      </Section>
      <div className="table-wrap dense-table">
        {/* fixed order: a schedule by week */}
        <table>
          <thead>
            <tr>
              <th className="num">Wk</th>
              <th className="col-wide">Date</th>
              <th>Opponent</th>
              <th className="col-wide">Game</th>
              <th>Result</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ week, fixture }) => {
              if (!fixture)
                return (
                  <tr key={'bye-' + week} className="bye-row">
                    <td className="num">{week}</td>
                    <td className="col-wide" />
                    <td>Bye</td>
                    <td className="col-wide" />
                    <td />
                    <td />
                  </tr>
                );
              const g = fixture.game,
                home = g.home === team,
                opponent = home ? g.away : g.home;
              const live =
                !readOnly &&
                !w.commissioner &&
                !g.winner &&
                w.phase === 'regular' &&
                g.week === w.week &&
                (g.home === w.user || g.away === w.user);
              const hasBox = !!w.statistics?.boxes[g.id];
              return (
                <tr key={g.id}>
                  <td className="num">{week}</td>
                  <td className="col-wide">{CAL.shortDate(fixture.date)}</td>
                  <td>
                    {g.neutral ? 'vs ' : !home ? '@ ' : ''}
                    <button className="name-link" onClick={() => profile(opponent)}>
                      <SchoolCell name={opponent} />
                    </button>
                  </td>
                  <td className="col-wide">
                    {fixture.label}
                    {g.pinned && <small>Pinned</small>}
                  </td>
                  <td>
                    {g.winner ? (
                      <ResultCell
                        win={g.winner === team}
                        score={
                          g.homeScore !== undefined && g.awayScore !== undefined
                            ? home
                              ? g.homeScore + '–' + g.awayScore
                              : g.awayScore + '–' + g.homeScore
                            : ''
                        }
                      />
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="row-actions">
                    {live && <PlayButton id={g.id} play={play} busy={busy} small />}
                    <RowAction
                      label={hasBox ? 'Box Score' : 'Game Details'}
                      mark="›"
                      onClick={() => (hasBox ? box(g.id) : pick(g.id))}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {selected && (
        <Sheet title={selected.label} close={() => pick(undefined)}>
          <Readout>
            <ReadoutRow
              label="Away"
              value={
                <>
                  <SchoolName name={selected.game.away} /> {selected.game.awayScore}
                </>
              }
            />
            <ReadoutRow
              label="Home"
              value={
                <>
                  <SchoolName name={selected.game.home} /> {selected.game.homeScore}
                </>
              }
            />
            <ReadoutRow label="Date" value={CAL.shortDate(selected.date)} />
            <ReadoutRow
              label="Site"
              value={
                selected.site ||
                (selected.game.neutral ? 'Neutral' : <SchoolName name={selected.game.home} />)
              }
            />
            {selected.game.winner && selected.game.homeScore === undefined && (
              <ReadoutRow label="Winner" value={<SchoolName name={selected.game.winner} />} />
            )}
            {selected.game.gate && (
              <ReadoutRow
                label="Attendance"
                value={selected.game.gate.attendance.toLocaleString()}
              />
            )}
          </Readout>
        </Sheet>
      )}
    </div>
  );
}
