'use client';
// The call sheet offers a few plays for the next snap and ways to browse the full playbook.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, Star } from 'lucide-react';
import {
  callsFor,
  liveCall,
  livePlay,
  playsFor,
  FORMATION,
  type Defense,
} from '../../lib/dynasty/playbook';
import {
  CALL_TYPE,
  callType,
  suggestedCalls,
  type CallType,
  type CallSituation,
  type SheetCall,
} from '../../lib/dynasty/live/football-call-sheet';
import { FORMATIONS, FRONT, SPECIAL } from '../../lib/dynasty/plays';
import type { DefLook, OffLook } from '../../lib/dynasty/presnap';
import { PlayArt, type ArtAdjust } from './play-art';
import { Tabs } from './tabs';

const weight = (x: { systems: Partial<Record<string, number>> }, system: string) =>
  x.systems[system] ?? 0;

/** A play's or a call's art on its own: the side being called with its jobs. */
export function CallArt({
  id,
  offense,
  label,
  className,
  board,
}: {
  id: string;
  offense: boolean;
  label: string;
  className?: string;
  board?: boolean;
}) {
  if (offense) {
    const unit = SPECIAL[id];
    if (unit) return <PlayArt unit={unit} label={label} className={className} />;
    return (
      <PlayArt
        play={livePlay(id)}
        mine="offense"
        label={label}
        className={className}
        board={board}
      />
    );
  }
  return <PlayArt call={liveCall(id)} mine="defense" label={label} className={className} />;
}

/** The defense the offense sees at the line: its front and package, the safeties it shows. */
export function lookCall(look: DefLook, calls: Defense[]) {
  const same = calls.filter((c) => c.formation === look.front && c.personnel === look.personnel);
  return (same.find((c) => !c.pressure && c.look === look.shell) ?? same[0])?.id;
}
/** The offense the defense sees at the line: its formation. */
export const lookFormation = (look: OffLook) => FORMATIONS.find((f) => f.name === look.formation);

/** Both sides at the line: your call with its jobs, and what the other side shows. */
export function MatchupArt({
  offense,
  mine,
  theirs,
  flip,
  adjust,
  motion,
  blitz,
  label,
  className,
}: {
  offense: boolean;
  /** Your play or call id. */
  mine?: string;
  /** Their last play or call id, or a formation id on defense. */
  theirs?: { play?: string; formation?: string; call?: string; adjust?: ArtAdjust };
  flip?: boolean;
  adjust?: ArtAdjust;
  motion?: boolean;
  blitz?: boolean;
  label: string;
  className?: string;
}) {
  if (offense) {
    const unit = mine ? SPECIAL[mine] : undefined;
    if (unit) return <PlayArt unit={unit} label={label} className={className} />;
    return (
      <PlayArt
        play={mine ? livePlay(mine) : undefined}
        call={theirs?.call ? liveCall(theirs.call) : undefined}
        adjust={theirs?.adjust}
        mine="offense"
        flip={flip}
        motion={motion}
        blitz={blitz}
        label={label}
        className={className}
      />
    );
  }
  const play = theirs?.play ? livePlay(theirs.play) : undefined;
  return (
    <PlayArt
      call={mine ? liveCall(mine) : undefined}
      play={play}
      formation={play ? undefined : theirs?.formation ? FORMATION[theirs.formation] : undefined}
      adjust={adjust}
      mine="defense"
      motion={motion}
      label={label}
      className={className}
    />
  );
}

const VIEWS = [
  ['suggested', 'Suggested'],
  ['type', 'Play Type'],
  ['formation', 'Formation'],
  ['recent', 'Recent'],
  ['favorites', 'Favorites'],
] as const;
type View = (typeof VIEWS)[number][0];
const FAVORITES = 'cfb.football.favorite-calls';
const PAGE_SIZE = 12;

function favorites(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(FAVORITES) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function formationOf(call: SheetCall) {
  return 'formationId' in call
    ? call.kind === 'special'
      ? 'special'
      : call.formationId
    : call.front;
}
function group<K extends string>(list: SheetCall[], by: (call: SheetCall) => K) {
  const groups = new Map<K, SheetCall[]>();
  for (const call of list) {
    const members = groups.get(by(call));
    if (members) members.push(call);
    else groups.set(by(call), [call]);
  }
  return groups;
}

function differentCallsFirst(calls: SheetCall[]) {
  const seen = new Set<string>(),
    first: SheetCall[] = [],
    variants: SheetCall[] = [];
  for (const call of calls) {
    (seen.has(call.call) ? variants : first).push(call);
    seen.add(call.call);
  }
  return [...first, ...variants];
}

/** The same diagram and name treatment for a call, a formation or a kicking unit. */
function CallCard({
  art,
  label,
  detail,
  onPick,
  onFavorite,
  saved,
  browse,
}: {
  art: ReactNode;
  label: string;
  detail?: ReactNode;
  onPick: () => void;
  onFavorite?: () => void;
  saved?: boolean;
  browse?: boolean;
}) {
  return (
    <li className="call-entry">
      <button type="button" className="play-card book-card call-choice" onClick={onPick}>
        <span className="call-diagram" aria-hidden>
          {art}
        </span>
        <span className="call-caption">
          <b>{label}</b>
          {detail && <small>{detail}</small>}
        </span>
        {browse && <ChevronLeft className="call-next" size={18} aria-hidden />}
      </button>
      {onFavorite && (
        <button
          type="button"
          className={'icon-btn call-favorite' + (saved ? ' is-saved' : '')}
          aria-label={`Favorite ${label}`}
          aria-pressed={saved ?? false}
          onClick={onFavorite}
        >
          <Star size={17} aria-hidden />
        </button>
      )}
    </li>
  );
}

function CallDeck({
  items,
  offense,
  saved,
  save,
  onPick,
}: {
  items: SheetCall[];
  offense: boolean;
  saved: string[];
  save: (id: string) => void;
  onPick: (id: string) => void;
}) {
  const [shown, setShown] = useState(PAGE_SIZE);
  return (
    <>
      <ul className="call-book">
        {items.slice(0, shown).map((x) => (
          <CallCard
            key={x.id}
            art={<CallArt id={x.id} offense={offense} label={x.name} board />}
            label={x.call}
            detail={x.formation}
            saved={saved.includes(x.id)}
            onFavorite={() => save(x.id)}
            onPick={() => onPick(x.id)}
          />
        ))}
      </ul>
      {items.length > shown && (
        <div className="call-more">
          <button type="button" onClick={() => setShown(shown + PAGE_SIZE)}>
            Show More Plays
          </button>
        </div>
      )}
    </>
  );
}

export function CallSheet({
  offense,
  system,
  onPick,
  recent,
  situation,
}: {
  offense: boolean;
  system: string;
  onPick: (id: string) => void;
  recent: string[];
  situation: CallSituation;
}) {
  const [view, setView] = useState<View>('suggested'),
    [selected, setSelected] = useState(''),
    [saved, setSaved] = useState(favorites);
  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES, JSON.stringify(saved));
    } catch {}
  }, [saved]);
  const { tryForTwo } = situation;
  const list = useMemo<SheetCall[]>(
    () =>
      (offense
        ? playsFor(system).filter((p) => !tryForTwo || p.kind !== 'special')
        : callsFor(system)
      ).sort((a, b) => weight(b, system) - weight(a, system)),
    [offense, system, tryForTwo],
  );
  const byId = useMemo(() => new Map(list.map((call) => [call.id, call])), [list]);
  const types = useMemo(() => group(list, callType), [list]);
  const formations = useMemo(() => group(list, formationOf), [list]);
  const groups = view === 'type' ? types : view === 'formation' ? formations : undefined;
  const members = groups?.get(selected as CallType);
  const groupName = (id: string) =>
    view === 'type' || id === 'special'
      ? CALL_TYPE[id as CallType]
      : offense
        ? FORMATION[id].name
        : FRONT[id].name;
  const save = (id: string) =>
    setSaved((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const fromIds = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? []);
  const items = members
    ? view === 'type'
      ? differentCallsFirst(members)
      : members
    : view === 'suggested'
      ? suggestedCalls(list, offense, situation)
      : view === 'favorites'
        ? fromIds(saved)
        : fromIds(recent);
  const browseKeys =
    view === 'type'
      ? Object.keys(CALL_TYPE).filter((id) => types.has(id as CallType))
      : [...formations.keys()];
  return (
    <div className="call-sheet">
      {members ? (
        <div className="call-book-head">
          <button
            type="button"
            className="icon-btn"
            aria-label="Back to Categories"
            onClick={() => setSelected('')}
          >
            <ChevronLeft size={24} aria-hidden />
          </button>
          <h3>{groupName(selected)}</h3>
        </div>
      ) : (
        <Tabs
          label="Browse Plays"
          level={2}
          items={VIEWS}
          value={view}
          onChange={(next) => {
            setView(next);
            setSelected('');
          }}
        />
      )}
      <div className="call-scroll" key={view + selected}>
        {groups && !members ? (
          <ul className="call-book">
            {browseKeys.map((id) => {
              const options = groups.get(id as CallType)!;
              const name = groupName(id);
              const base = options[0];
              const art =
                view === 'formation' && id !== 'special' ? (
                  offense ? (
                    <PlayArt
                      formation={FORMATION[id]}
                      mine="offense"
                      focus="formation"
                      label={name}
                    />
                  ) : (
                    <PlayArt call={liveCall(base.id)} focus="front" label={name} />
                  )
                ) : (
                  <CallArt id={base.id} offense={offense} label={name} board />
                );
              return (
                <CallCard
                  key={id}
                  art={art}
                  label={name}
                  detail={`${options.length} ${options.length === 1 ? 'Play' : 'Plays'}`}
                  onPick={() => setSelected(id)}
                  browse
                />
              );
            })}
          </ul>
        ) : items.length ? (
          <CallDeck items={items} offense={offense} saved={saved} save={save} onPick={onPick} />
        ) : (
          <div className="empty-state">
            {view === 'favorites' ? 'No Favorite Plays Yet' : 'No Recent Plays Yet'}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A kick's call sheet: the special teams units a side can send out (a kickoff's kick, a return,
 * a punt or a block), each card drawing the unit lined up. The usual unit comes first.
 */
export function UnitSheet({
  units,
  onPick,
}: {
  units: readonly string[];
  onPick: (id: string) => void;
}) {
  return (
    <div className="call-scroll">
      <ul className="call-book" aria-label="Special Teams">
        {units
          .filter((id) => SPECIAL[id])
          .map((id) => (
            <CallCard
              key={id}
              art={<PlayArt unit={SPECIAL[id]} label={SPECIAL[id].name} />}
              label={SPECIAL[id].name}
              onPick={() => onPick(id)}
            />
          ))}
      </ul>
    </div>
  );
}
