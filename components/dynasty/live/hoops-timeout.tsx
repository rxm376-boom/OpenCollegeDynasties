'use client';

import { useState, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  COURT,
  type Calls,
  type CourtSpot,
  type HoopsDefense,
  type Spot5,
} from '../../../lib/dynasty/live/hoops';
import type { HoopsGame } from '../../../lib/dynasty/live/hoops-game';
import { COVERAGE_NAMES, PACE_NAMES, PRESSURE_NAMES } from '../../../lib/dynasty/live/hoops-input';
import { DEFENSES, SETS } from '../../../lib/dynasty/live/hoops-plays';
import { schoolStyle } from '../showcase';
import { Tabs } from '../tabs';
import { Field, Segmented, Select } from '../ui';
import { basketballLineupPlayer, basketballSpots } from './basketball-lineup';
import { GameTimeout } from './game-timeout';
import { BasketballBoxScore } from './hoops-box-score';
import { PlayerSpotlight } from './lineup-console';
import type { PauseScore } from './pause-menu';
import './hoops-timeout.css';

type TimeoutTab = 'plan' | 'lineup' | 'matchups' | 'stats';
const SPOTS: Spot5[] = [1, 2, 3, 4, 5];
const GUARD_NAMES = { normal: 'Normal', face: 'Face-Guard', sag: 'Sag Off' } as const;
const LOOK_NAMES = {
  three: 'Three-Point Look',
  mid: 'Midrange Look',
  rim: 'Rim Look',
  post: 'Post Look',
};

export function BasketballTimeout({
  game,
  side,
  title,
  score,
  close,
  changed,
  lineup,
  online,
  left,
}: {
  game: HoopsGame;
  side: string;
  title: string;
  score: PauseScore;
  close: () => void;
  changed: () => void;
  lineup: ReactNode;
  online?: boolean;
  left?: number;
}) {
  const [tab, setTab] = useState<TimeoutTab>('plan');
  return (
    <GameTimeout
      sport="mbb"
      title={title}
      score={score}
      hideScore={tab === 'stats'}
      close={close}
      online={online}
      status={
        left !== undefined && (
          <span role="timer" aria-label="Decision time remaining">
            {`${left}s`}
          </span>
        )
      }
      tabs={
        <Tabs
          label="Timeout"
          value={tab}
          onChange={setTab}
          items={[
            ['plan', 'Game Plan'],
            ['lineup', 'Lineup'],
            ['matchups', 'Matchups'],
            ['stats', 'Stats'],
          ]}
        />
      }
    >
      {tab === 'plan' && <Plan game={game} side={side} changed={changed} />}
      {tab === 'lineup' && lineup}
      {tab === 'matchups' && <Matchups game={game} side={side} changed={changed} />}
      {tab === 'stats' && <BasketballBoxScore game={game} />}
    </GameTimeout>
  );
}

function matchup(game: HoopsGame, school: string, spot: Spot5) {
  const calls = game.calls[school];
  const opponent = game.other(school);
  const takes = calls.matchups?.[spot] ?? spot;
  const defender = game.player(game.floor[school][spot - 1]);
  const guarded = game.player(game.floor[opponent][takes - 1]);
  const coverage = calls.faceGuard?.includes(takes)
    ? 'face'
    : calls.sagOff?.includes(takes)
      ? 'sag'
      : 'normal';
  return { spot, takes, defender, guarded, coverage } as const;
}

function Plan({ game, side, changed }: { game: HoopsGame; side: string; changed: () => void }) {
  const calls = game.calls[side];
  const set = SETS[calls.set];
  const defense = DEFENSES[calls.defense];
  const choose = (call: string) => {
    game.call(side, call);
    changed();
  };
  const id = (spot: Spot5) => game.floor[side][spot - 1];
  return (
    <div className="hoops-timeout-plan pause-columns" style={schoolStyle(side)}>
      <section className="pause-plate hoops-timeout-card" aria-label="Offense">
        <header>
          <h3>Offense</h3>
          {set && <span>{LOOK_NAMES[set.summary.shot]}</span>}
        </header>
        {set && (
          <TacticsCourt
            label={`${set.name} Starting Spots`}
            marks={SPOTS.map((spot) => ({
              ...set.start[spot],
              label: String(game.numberOf(id(spot))),
              key: spot,
              featured: spot === (calls.goTo ?? set.looks[0]),
            }))}
          />
        )}
        <div className="field-row">
          <Field label="Set Call">
            <Select value={calls.set} onChange={(e) => choose(`set:${e.target.value}`)}>
              {[...new Set([calls.set, ...calls.sets])].map((key) => (
                <option key={key} value={key}>
                  {SETS[key]?.name ?? key}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Go-To Player">
            <Select
              value={String(calls.goTo ?? 0)}
              onChange={(e) => choose(`go-to:${e.target.value}`)}
            >
              <option value="0">Staff</option>
              {SPOTS.map((spot) => (
                <option key={spot} value={spot}>
                  {nameOf(game, id(spot))}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Pace" group>
          <Segmented
            label="Pace"
            value={calls.pace ?? 'normal'}
            onChange={(pace) => choose(`pace:${pace}`)}
            options={Object.entries(PACE_NAMES) as [NonNullable<Calls['pace']>, string][]}
          />
        </Field>
      </section>
      <section className="pause-plate hoops-timeout-card" aria-label="Defense">
        <header>
          <h3>Defense</h3>
        </header>
        <DefensePreview game={game} side={side} defense={defense} />
        <div className="field-row">
          <Field label="Defense Call">
            <Select value={calls.defense} onChange={(e) => choose(`defense:${e.target.value}`)}>
              {Object.values(DEFENSES).map(({ id: key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Screen Coverage">
            <Select
              value={calls.coverage ?? defense?.screens ?? 'over'}
              onChange={(e) => choose(`coverage:${e.target.value}`)}
            >
              {Object.entries(COVERAGE_NAMES).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Pressure" group>
          <Segmented
            label="Pressure"
            value={calls.pressure ?? defense?.help ?? 'standard'}
            onChange={(pressure) => choose(`pressure:${pressure}`)}
            options={Object.entries(PRESSURE_NAMES) as [NonNullable<Calls['pressure']>, string][]}
          />
        </Field>
      </section>
    </div>
  );
}

function nameOf(game: HoopsGame, id: string) {
  return `#${game.numberOf(id)} ${game.player(id).name}`;
}

type CourtMark = CourtSpot & { key: number; label: string; featured?: boolean };

function TacticsCourt({
  marks,
  label,
  full,
}: {
  marks: CourtMark[];
  label: string;
  full?: boolean;
}) {
  const description = marks.map((mark) => mark.label).join(', ');
  return (
    <div className="hoops-timeout-preview">
      <div
        className="hoops-timeout-court"
        data-full={full || undefined}
        role="img"
        aria-label={`${label} (${description})`}
      >
        <span className="hoops-timeout-court-key" aria-hidden="true" />
        <span className="hoops-timeout-court-arc" aria-hidden="true" />
        {full && (
          <>
            <span className="hoops-timeout-court-key" data-far aria-hidden="true" />
            <span className="hoops-timeout-court-arc" data-far aria-hidden="true" />
          </>
        )}
        {marks.map(({ key, label, featured, x, z }) => (
          <span
            key={key}
            className="hoops-timeout-marker"
            data-featured={featured || undefined}
            style={{
              left: courtMarkerPosition((z + COURT.h / 2) / COURT.h),
              top: courtMarkerPosition(x / (full ? COURT.w : COURT.w / 2)),
            }}
            aria-hidden="true"
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function courtMarkerPosition(fraction: number) {
  return `clamp(var(--space-4), ${fraction * 100}%, calc(100% - var(--space-4)))`;
}

function DefensePreview({
  game,
  side,
  defense,
}: {
  game: HoopsGame;
  side: string;
  defense?: HoopsDefense;
}) {
  if (defense?.zone) {
    const zone = defense.zone;
    return (
      <TacticsCourt
        label={`${defense.name} Zones`}
        marks={SPOTS.map((spot) => ({
          ...zone[spot],
          key: spot,
          label: String(game.numberOf(game.floor[side][spot - 1])),
        }))}
      />
    );
  }
  if (defense?.press)
    return (
      <TacticsCourt
        full
        label={`${defense.name} Trap Spots`}
        marks={defense.press.traps.map((spot, i) => ({
          ...spot,
          key: i,
          label: '×',
          featured: true,
        }))}
      />
    );
  return (
    <div className="hoops-timeout-preview hoops-timeout-man">
      <ol aria-label="Defensive Assignments">
        {SPOTS.map((spot) => {
          const { defender, guarded } = matchup(game, side, spot);
          return (
            <li key={spot}>
              <span>{nameOf(game, defender.id)}</span>
              <ArrowRight aria-hidden="true" />
              <span>{nameOf(game, guarded.id)}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Matchups({ game, side, changed }: { game: HoopsGame; side: string; changed: () => void }) {
  const [spot, setSpot] = useState<Spot5>(1);
  const other = game.other(side);
  const { defender, guarded, takes, coverage } = matchup(game, side, spot);
  const select = (next: Spot5) => {
    game.matchup(side, spot, next);
    changed();
  };
  return (
    <div className="hoops-timeout-matchups" style={schoolStyle(side)}>
      <div className="lineup-comparison">
        <PlayerSpotlight
          player={basketballLineupPlayer(defender, game.numberOf(defender.id))}
          label="Defender"
        />
        <ArrowRight className="lineup-arrow" aria-hidden="true" />
        <PlayerSpotlight
          player={basketballLineupPlayer(guarded, game.numberOf(guarded.id))}
          label="Assignment"
        />
      </div>
      <section className="pause-plate">
        <header>
          <h3>Defensive Matchups</h3>
        </header>
        <div className="field-row">
          <Field label="Guards">
            <Select value={String(takes)} onChange={(e) => select(Number(e.target.value) as Spot5)}>
              {SPOTS.map((key) => (
                <option key={key} value={key}>
                  {nameOf(game, game.floor[other][key - 1])}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Player Coverage" group>
            <Segmented
              label="Player Coverage"
              value={coverage}
              options={Object.entries(GUARD_NAMES) as [keyof typeof GUARD_NAMES, string][]}
              onChange={(how) => {
                game.guard(side, takes, how);
                changed();
              }}
            />
          </Field>
        </div>
        <div className="table-wrap dense-table">
          {/* fixed order: each defender is arranged by his lineup spot */}
          <table>
            <thead>
              <tr>
                <th scope="col">Spot</th>
                <th scope="col">Defender</th>
                <th scope="col">Guards</th>
                <th scope="col" className="col-wide">
                  Coverage
                </th>
              </tr>
            </thead>
            <tbody>
              {SPOTS.map((key) => {
                const pair = matchup(game, side, key);
                return (
                  <tr key={key} className={key === spot ? 'picked' : undefined}>
                    <td>{basketballSpots[key - 1].key}</td>
                    <td>
                      <button
                        type="button"
                        className="name-link"
                        aria-pressed={key === spot}
                        onClick={() => setSpot(key)}
                      >
                        {nameOf(game, pair.defender.id)}
                      </button>
                    </td>
                    <td>{nameOf(game, pair.guarded.id)}</td>
                    <td className="col-wide">{GUARD_NAMES[pair.coverage]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
