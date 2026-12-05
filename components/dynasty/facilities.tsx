'use client';
import { useState, type ReactNode } from 'react';
import { Building2, Dumbbell, GraduationCap } from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as HO from '../../lib/dynasty/hoops';
import { Grade } from './app-parts';
import { useSort } from './dense-table';
import { ListDetail } from './list-detail';
import { ProjectFunding } from './treasury';
import { VenueBoard } from './venue-board';
import { Pips, Readout, ReadoutRow, StatusFlag, Section } from './ui';

type Run = (a: E.Action) => Promise<void>;

/** One project a school can build: what it does, what it costs and when it opens. */
type Project = {
  key: string;
  icon: ReactNode;
  name: string;
  effect: string;
  /** The level it builds to, out of `max`, shown as pips before the effect. */
  level?: { value: number; max: number };
  cost: number;
  opens: number;
  upkeep: number | null;
  blocked: string | null;
  action: E.Action;
};

/** What a project adds: the level it reaches as pips, then what that level does. */
function Effect({ p }: { p: Project }) {
  return p.level ? (
    <span className="level-effect">
      <Pips value={p.level.value} max={p.level.max} />
      {p.effect}
    </span>
  ) : (
    p.effect
  );
}

function projects(w: E.World): Project[] {
  const s = E.schoolOf(w),
    football: Project[] = E.PROJECT_KINDS.map((kind) => {
      const q = E.projectQuote(w, kind);
      return {
        key: kind,
        icon:
          kind === 'strength' ? (
            <Dumbbell size={18} />
          ) : kind === 'academic' ? (
            <GraduationCap size={18} />
          ) : (
            <Building2 size={18} />
          ),
        name:
          kind === 'training'
            ? 'Training facilities'
            : kind === 'strength'
              ? 'Strength and nutrition'
              : 'Academic center',
        effect:
          kind === 'training'
            ? '+' + q.gain + ' facilities, faster development'
            : kind === 'strength'
              ? '+2 lb of muscle a year, both sports'
              : '+' + q.gain + ' academics',
        level: kind === 'strength' ? { value: (s.strength ?? 0) + 1, max: 3 } : undefined,
        cost: q.cost,
        opens: q.finish,
        upkeep: q.maintenance,
        blocked: E.projectAvailable(w, kind) || null,
        action: { type: 'project', kind },
      };
    }),
    hoops: Project[] =
      w.hoops && HO.onFootballBudget(w, w.user) && HO.hoopsSports(w).length > 0
        ? (['practice'] as const).map((kind) => {
            const v = E.arenaProject(w, kind);
            return {
              key: kind,
              icon: <Building2 size={18} />,
              name: 'Basketball practice facility',
              effect: 'Faster basketball development',
              level: { value: v.practice + 1, max: 3 },
              cost: v.cost,
              opens: v.finish,
              upkeep: null,
              blocked: v.blocked || null,
              action: { type: 'hoopsProject', kind },
            };
          })
        : [];
  return [...football, ...hoops];
}

/**
 * The Facilities page: the school's facility grades as lines with their bars, then every project
 * as one table row, and the picked project in the panel with how to pay and Approve.
 */
export function FacilitiesPage({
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
  const s = E.schoolOf(w),
    all = projects(w),
    [key, setKey] = useState<string | null>(null),
    picked = all.find((p) => p.key === key),
    { rows: list, head } = useSort(all, {
      name: (p) => p.name,
      cost: (p) => p.cost,
      opens: (p) => p.opens,
      upkeep: (p) => p.upkeep ?? 0,
      status: (p) => (p.blocked ? 1 : 0),
    });
  return (
    <>
      <VenueBoard
        world={w}
        sport="football"
        school={w.user}
        run={run}
        readOnly={readOnly}
        busy={busy}
      />
      {E.hasVenue(w, 'basketball', w.user) && (
        <VenueBoard
          world={w}
          sport="basketball"
          school={w.user}
          run={run}
          readOnly={readOnly}
          busy={busy}
        />
      )}
      <Section title="Current facilities">
        <Readout>
          <ReadoutRow
            label="Facilities"
            value={<Grade letter={E.grade(s.attributes.facilities)} />}
            note={
              s.program?.facilityAge
                ? s.program.facilityAge +
                  (s.program.facilityAge === 1 ? ' season' : ' seasons') +
                  ' since renovation'
                : 'Renovated this season'
            }
          />
          <ReadoutRow label="Wear per year" value={E.facilityWear(w, w.user)} />
          <ReadoutRow label="Strength" value={<Pips value={s.strength ?? 0} max={3} />} />
          <ReadoutRow
            label="Academics"
            value={<Grade letter={E.grade(s.attributes.academics ?? 64)} />}
          />
        </Readout>
      </Section>
      {s.project && (
        <StatusFlag tone="positive">
          {`${E.PROJECT_LABELS[s.project.kind]} opens before the ${s.project.finish} season`}
        </StatusFlag>
      )}
      <ListDetail
        title={picked?.name ?? ''}
        heading={
          picked && (
            <>
              {picked.icon}
              {` ${picked.name}`}
            </>
          )
        }
        close={() => setKey(null)}
        empty={<p>No project picked</p>}
        detail={
          picked && (
            <div className="project-detail" key={picked.key}>
              <Readout
                items={[
                  ...(picked.level
                    ? [
                        {
                          label: 'Level',
                          value: <Pips value={picked.level.value} max={picked.level.max} />,
                        },
                      ]
                    : []),
                  { label: 'Adds', value: picked.effect },
                  { label: 'Cost', value: E.money(picked.cost) },
                  { label: 'Opens', value: picked.opens },
                  ...(picked.upkeep !== null
                    ? [{ label: 'Added upkeep', value: E.money(picked.upkeep) + ' a year' }]
                    : []),
                ]}
              />
              {picked.blocked ? (
                <StatusFlag tone="negative">{picked.blocked}</StatusFlag>
              ) : (
                !readOnly && (
                  <ProjectFunding
                    world={w}
                    project={picked.action}
                    run={run}
                    close={() => setKey(null)}
                    disabled={busy}
                  />
                )
              )}
            </div>
          )
        }
        list={
          <div className="table-wrap dense-table">
            <table>
              <thead>
                <tr>
                  {head('Project', 'name')}
                  <th className="col-wide">Adds</th>
                  {head('Cost', 'cost', 'num')}
                  {head('Opens', 'opens', 'num')}
                  {head('Upkeep', 'upkeep', 'num col-wide')}
                  {head('Status', 'status', 'col-wide')}
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr
                    key={p.key}
                    className={'pickable' + (p.key === key ? ' picked' : '')}
                    onClick={() => setKey(p.key)}
                  >
                    <td>
                      <button
                        className="name-link"
                        aria-pressed={p.key === key}
                        onClick={(e) => {
                          e.stopPropagation();
                          setKey(p.key);
                        }}
                      >
                        {p.icon}
                        {` ${p.name}`}
                      </button>
                    </td>
                    <td className="col-wide">
                      <Effect p={p} />
                    </td>
                    <td className="num">{E.money(p.cost)}</td>
                    <td className="num">{p.opens}</td>
                    <td className="num col-wide">{p.upkeep === null ? '—' : E.money(p.upkeep)}</td>
                    <td className={'col-wide' + (p.blocked ? ' down' : '')}>
                      {p.blocked ? 'Unavailable' : 'Ready to build'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        }
      />
    </>
  );
}
