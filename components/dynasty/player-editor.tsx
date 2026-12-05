'use client';
import { useMemo, useState } from 'react';
import * as E from '../../lib/dynasty/engine';
import { formatHeight } from '../../lib/dynasty/physicals';
import { applyRosterPatch } from '../../lib/dynasty/player-editor';
import { rosterNumbersFor } from '../../lib/dynasty/portraits';
import {
  changedFields,
  NumberField,
  OptionField,
  PlayerStudio,
  StudioSection,
  TextField,
} from './player-studio';

type EditorActions = {
  onSave: (patch: E.PlayerPatch) => void | Promise<void>;
  onCancel: () => void;
};
type PlayerProps = EditorActions & { player: E.Player; full: boolean } & (
    | { world: E.World; roster?: never; year?: never }
    | { world?: never; roster: E.Player[]; year: number }
  );
type RecruitProps = EditorActions & { world: E.World; recruit: E.Recruit };
type Draft = {
  name: string;
  position: string;
  state: string;
  hometown: string;
  height: number;
  weight: number;
  ratings: number[];
  potential: number;
  dev: E.DevTrait | 'auto';
  number?: number;
  year?: number;
  stars?: number;
  rating?: number;
  salary?: number;
  end?: number;
};
export default function PlayerEditor(props: PlayerProps) {
  return <FootballEditor key={props.player.id} {...props} />;
}
export function RecruitEditor(props: RecruitProps) {
  return <FootballEditor key={props.recruit.id} {...props} />;
}

const HEIGHTS = Array.from({ length: 29 }, (_, i) => i + 60);
const classes = ['Freshman', 'Sophomore', 'Junior', 'Senior', 'Fifth year'];

function FootballEditor(props: PlayerProps | RecruitProps) {
  const player = 'player' in props ? props.player : undefined;
  const recruit = 'recruit' in props ? props.recruit : undefined;
  const p = 'player' in props ? props.player : props.recruit;
  const world = props.world;
  const year = world?.year ?? ('year' in props ? props.year : undefined);
  const team = 'roster' in props ? props.roster : undefined;
  const full = 'full' in props ? props.full : true;
  const before = useMemo<Draft>(
    () => ({
      name: p.name,
      position: p.position,
      state: p.state,
      hometown: p.hometown || '',
      height: p.height ?? 74,
      weight: p.weight ?? 215,
      ratings: [...p.ratings],
      potential: p.potential,
      dev: p.dev ?? 'auto',
      ...(player
        ? {
            number: world ? E.jerseyNumber(world, player) : rosterNumbersFor(team!).get(player.id),
            year: player.year,
          }
        : {}),
      ...(world && player ? { salary: player.salary, end: player.end } : {}),
      ...(recruit ? { stars: recruit.stars, rating: recruit.rating } : {}),
    }),
    [p, player, recruit, world, team],
  );
  const [d, setD] = useState(before);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setD((prev) => ({ ...prev, [key]: value }));
  const patch: E.PlayerPatch = changedFields(d, before);
  let overall = player?.ability ?? (recruit ? E.recruitOverall(recruit) : 0);
  let problem = '';
  try {
    if (player)
      overall = (
        world
          ? E.previewPlayerEdit(world, player, patch)
          : applyRosterPatch(team!, year!, player, patch)
      ).ability;
    else if (recruit) overall = E.recruitOverall(E.previewRecruitEdit(recruit, patch));
  } catch (e) {
    problem = (e as Error).message;
  }
  const bio = (
    <>
      <StudioSection title="Identity">
        <TextField label="Name" max={60} value={d.name} onChange={(v) => set('name', v)} />
        {full && (
          <OptionField label="Position" value={d.position} onChange={(v) => set('position', v)}>
            {E.POSITIONS.map((pos) => (
              <option key={pos}>{pos}</option>
            ))}
          </OptionField>
        )}
        {d.number !== undefined && (
          <NumberField
            label="Jersey number"
            min={0}
            max={99}
            value={d.number}
            onChange={(v) => set('number', v)}
          />
        )}
        {full && d.year !== undefined && (
          <OptionField label="Class" value={d.year} onChange={(v) => set('year', Number(v))}>
            {classes.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </OptionField>
        )}
        <TextField
          label="Hometown"
          max={80}
          value={d.hometown}
          onChange={(v) => set('hometown', v)}
        />
        {full && (
          <TextField
            label="Home state"
            max={2}
            value={d.state}
            onChange={(v) => set('state', v.toUpperCase())}
          />
        )}
      </StudioSection>
      {full && (
        <StudioSection title="Physical">
          <OptionField label="Height" value={d.height} onChange={(v) => set('height', Number(v))}>
            {HEIGHTS.map((h) => (
              <option value={h} key={h}>
                {formatHeight(h)}
              </option>
            ))}
          </OptionField>
          <NumberField
            label="Weight (lb)"
            min={130}
            max={420}
            value={d.weight}
            onChange={(v) => set('weight', v)}
          />
        </StudioSection>
      )}
      {recruit && (
        <StudioSection title="Recruiting">
          <OptionField label="Stars" value={d.stars!} onChange={(v) => set('stars', Number(v))}>
            {[5, 4, 3, 2].map((n) => (
              <option key={n} value={n}>
                {'★'.repeat(n)}
              </option>
            ))}
          </OptionField>
          <NumberField
            label="Composite rating"
            min={40}
            max={100}
            step={0.01}
            value={d.rating!}
            onChange={(v) => set('rating', v)}
          />
        </StudioSection>
      )}
    </>
  );
  const ratings = full && (
    <StudioSection title="Attributes">
      {E.keyRatings(d.position).map((i) => (
        <NumberField
          key={i}
          label={E.FOOTBALL_RATING_LABELS[i]}
          min={1}
          max={99}
          value={d.ratings[i]}
          onChange={(v) =>
            set(
              'ratings',
              d.ratings.map((x, j) => (i === j ? v : x)),
            )
          }
        />
      ))}
      <NumberField
        label="Potential"
        min={0}
        max={100}
        value={d.potential}
        onChange={(v) => set('potential', v)}
      />
      <OptionField
        label="Development"
        value={d.dev}
        onChange={(v) => set('dev', v as Draft['dev'])}
      >
        <option value="auto">
          {world && player
            ? 'Automatic (' + E.DEV_LABELS[E.devTrait(world, { ...player, dev: undefined })] + ')'
            : 'Automatic'}
        </option>
        {E.DEV_TRAITS.map((k) => (
          <option value={k} key={k}>
            {E.DEV_LABELS[k]}
          </option>
        ))}
      </OptionField>
    </StudioSection>
  );
  const contract = full && world && player && (
    <StudioSection title="Player contract">
      <NumberField
        label="Annual pay ($)"
        value={d.salary!}
        min={0}
        max={10000000}
        step={1000}
        onChange={(v) => set('salary', v)}
      />
      <OptionField label="Contract ends" value={d.end!} onChange={(v) => set('end', Number(v))}>
        {Array.from({ length: 7 }, (_, i) => world.year + i).map((y) => (
          <option key={y}>{y}</option>
        ))}
      </OptionField>
    </StudioSection>
  );
  return (
    <PlayerStudio
      sport="football"
      id={p.id}
      name={d.name}
      school={player?.school ?? recruit?.commitment}
      position={d.position}
      number={d.number}
      height={d.height}
      weight={d.weight}
      ability={E.grade(overall)}
      initialAppearance={p.appearance}
      bio={bio}
      ratings={ratings}
      contract={contract}
      prospect={!!recruit}
      changed={!!Object.keys(patch).length}
      problem={problem}
      onReset={() => setD(before)}
      onCancel={props.onCancel}
      onSave={(appearance) => props.onSave(appearance ? { ...patch, appearance } : patch)}
    />
  );
}
