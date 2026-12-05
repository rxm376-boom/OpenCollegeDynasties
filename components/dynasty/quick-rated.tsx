'use client';
// Rated quick games (lib/quick-api.mjs): Find a game joins the matchmaking queue
// (worker/matchmaker.ts) and the match starts as soon as an opponent is found. History lists
// this player's rated games and lets them start their record over; Leaderboards is the ranked
// top players (lib/quick-api.mjs RANKED_SPOTS). Everyone else is unranked.
import { SchoolCell, useSort } from './dense-table';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Swords } from 'lucide-react';
import type { Sport } from '../../lib/dynasty/calendar';
import { PickUsername } from './friends';
import { Section, Readout } from './ui';
import { ProfileHero, ProfileMark } from './player-profile';
import { Notice, Sheet, askConfirm } from './overlay';

export type Rated = { code: string; seat: 'home' | 'away'; token: string; opponent: Opponent };
type Opponent = { username: string; rating: number };
type Card = { rating: number; wins: number; losses: number; streak: number; best: number };
/** A player's rank, or null while unranked, and the placement games still to play. */
type Standing = Card & { rank: number | null; placementLeft: number; placementGames: number };
type Game = {
  code: string;
  at: number;
  opponent: string | null;
  team: string | null;
  theirTeam: string | null;
  score: number;
  theirScore: number;
  won: boolean;
  change: number;
};
type Me = Standing & { username: string | null; spots: number; games: Game[] };
type Leader = Card & { rank: number; username: string };
type Board = { spots: number; leaders: Leader[]; me: (Standing & { username: string }) | null };
type Failure = 'signed-out' | 'unreachable' | 'server';

async function api<T>(sport: Sport, path: string, init?: RequestInit): Promise<T> {
  const r = await fetch('/api/quick' + path + '?sport=' + sport, {
    credentials: 'include',
    ...init,
  });
  const data = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok)
    throw Object.assign(Error(data.error || 'Something went wrong.'), { status: r.status });
  return data as T;
}
/** Signed out, no answer at all (offline), or an answer that was an error. */
const failure = (e: unknown): Failure => {
  const status = (e as { status?: number }).status;
  return status === 401 ? 'signed-out' : status ? 'server' : 'unreachable';
};

/** This device's report at the end of a rated game: the score, or that its coach left. */
export const reportResult = (
  sport: Sport,
  code: string,
  result: { home: number; away: number; homeTeam: string; awayTeam: string } | { left: true },
) =>
  api(sport, '/result', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, ...result }),
  }).then(
    () => {},
    () => {},
  );

export const streakText = (n: number) => (n > 0 ? 'W' + n : n < 0 ? 'L' + -n : '–');
const record = (c: Card) => c.wins + '–' + c.losses;
/** A rank as the player reads it: #12, or Unranked. */
const rankText = (s: Standing) => (s.rank ? '#' + s.rank : 'Unranked');
const top = (spots: number) => 'Top ' + spots.toLocaleString('en-US');
/** Why a player is unranked: the placement games they still have to play. */
const unrankedText = (s: Standing) =>
  'Unranked' +
  (s.placementLeft
    ? ' · ' +
      s.placementLeft +
      (s.placementLeft === 1 ? ' placement game left' : ' placement games left')
    : '');

function useMe(sport: Sport) {
  const [me, setMe] = useState<Me | null>(null),
    [failed, setFailed] = useState<Failure | null>(null);
  const load = useCallback(async () => {
    try {
      setMe(await api<Me>(sport, ''));
      setFailed(null);
    } catch (e) {
      setFailed(failure(e));
    }
  }, [sport]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  return { me, failed, reload: load };
}

function SignInNote({ failed, onSignIn }: { failed: Failure; onSignIn?: () => void }) {
  return failed === 'signed-out' ? (
    <div className="quick-sign-in">
      {onSignIn ? (
        <button className="primary quick-find" onClick={onSignIn}>
          Sign In
        </button>
      ) : (
        <a className="button" href="/signin">
          Sign In
        </a>
      )}
    </div>
  ) : (
    <p>
      {failed === 'server'
        ? 'Rated games aren’t answering right now. Try again in a moment.'
        : 'Rated games need you to be online.'}
    </p>
  );
}

/** Find a game: the player's rating and record, and the button that starts matchmaking. */
export function FindGame({
  sport,
  onMatch,
  onSignIn,
  disabled,
}: {
  sport: Sport;
  onMatch: (m: Rated) => void;
  onSignIn: () => void;
  disabled?: boolean;
}) {
  const { me, failed, reload } = useMe(sport),
    [since, setSince] = useState<number | null>(null),
    [waited, setWaited] = useState(0),
    [error, setError] = useState(''),
    [naming, setNaming] = useState(false),
    socket = useRef<WebSocket | null>(null);
  const stop = () => {
    const ws = socket.current;
    socket.current = null;
    ws?.close();
    setSince(null);
  };
  useEffect(
    () => () => {
      const ws = socket.current;
      socket.current = null;
      ws?.close();
    },
    [],
  );
  useEffect(() => {
    if (since === null) return;
    const t = setInterval(() => setWaited(Math.floor((Date.now() - since) / 1000)), 1000);
    return () => clearInterval(t);
  }, [since]);
  const search = () => {
    if (socket.current) return;
    setError('');
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:',
      ws = new WebSocket(`${proto}//${location.host}/api/quick/queue?sport=${sport}`);
    socket.current = ws;
    setSince(Date.now());
    setWaited(0);
    const ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 20_000);
    ws.onmessage = (e) => {
      if (socket.current !== ws || e.data === 'pong') return;
      const msg = JSON.parse(String(e.data)) as { t: string } & Partial<Rated>;
      if (msg.t !== 'match' || !msg.code || !msg.seat || !msg.token || !msg.opponent) return;
      socket.current = null;
      // the seat's hold, where a reload finds it (seatToken in live/link.ts)
      try {
        sessionStorage.setItem('cfb-quick:' + msg.code + ':' + msg.seat, msg.token);
      } catch {
        // private windows
      }
      setSince(null);
      ws.close();
      onMatch(msg as Rated);
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (socket.current !== ws) return;
      socket.current = null;
      setSince(null);
      setError('Matchmaking stopped. Try again.');
    };
  };

  if (failed)
    return (
      <Section title="Ranked Match" className="quick-rated">
        <SignInNote failed={failed} onSignIn={onSignIn} />
      </Section>
    );
  // While the card loads it keeps its shape, with dashes for the numbers still on the way.
  return (
    <Section title="Ranked Match" className="quick-rated">
      <div className="quick-rated-body" aria-busy={!me}>
        <Readout
          items={[
            { label: 'Rank', value: me ? rankText(me) : '—' },
            { label: 'Rating', value: me ? me.rating : '—' },
            { label: 'Record', value: me ? record(me) : '—' },
            { label: 'Streak', value: me ? streakText(me.streak) : '—' },
          ]}
        />
        {me && !me.username ? (
          <button className="primary quick-find" onClick={() => setNaming(true)}>
            Pick a username
          </button>
        ) : since === null ? (
          <button className="primary quick-find" onClick={search} disabled={!me || disabled}>
            <Swords size={20} /> Find Opponent
          </button>
        ) : (
          <div className="quick-searching">
            <b>
              <span>Finding an opponent…</span>{' '}
              <span aria-hidden="true">{`${Math.floor(waited / 60)}:${String(waited % 60).padStart(2, '0')}`}</span>
            </b>
            <button onClick={stop}>Cancel</button>
          </div>
        )}
      </div>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      {naming && (
        <Sheet title="Pick a username" close={() => setNaming(false)}>
          <PickUsername
            bare
            why="Your name on the leaderboards."
            done={async () => {
              await reload();
              setNaming(false);
            }}
          />
        </Sheet>
      )}
    </Section>
  );
}

/** A private game kept on this device: against the computer or a friend, never rated. */
export type PrivateGame = {
  at: number;
  sport?: Sport;
  against: 'computer' | 'friend';
  team: string;
  theirTeam: string;
  score: number;
  theirScore: number;
};
const PRIVATE_KEY = 'cfb-quick-private';
const PRIVATE_KEEP = 50;
export function privateGames(): PrivateGame[] {
  try {
    const list = JSON.parse(localStorage.getItem(PRIVATE_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
/** A finished private game into this device's history, stamped now. */
export function savePrivateGame(g: Omit<PrivateGame, 'at'>) {
  try {
    localStorage.setItem(
      PRIVATE_KEY,
      JSON.stringify([{ at: Date.now(), ...g }, ...privateGames()].slice(0, PRIVATE_KEEP)),
    );
  } catch {
    // private windows
  }
}

type Row = {
  key: string;
  at: number;
  kind: 'Rated' | 'Private';
  opponent: string;
  team: string | null;
  theirTeam: string | null;
  score: number;
  theirScore: number;
  change: number | null;
};

/** Every quick game this player finished, newest first: rated ones and this device's private ones. */
export function History({ sport, onSignIn }: { sport: Sport; onSignIn: () => void }) {
  const { me, failed, reload } = useMe(sport),
    [mine] = useState(() => privateGames().filter((game) => (game.sport ?? 'football') === sport)),
    [resetError, setResetError] = useState('');
  const reset = async () => {
    setResetError('');
    const yes = await askConfirm({
      title: 'Reset your record?',
      message:
        'Your rating goes back to 1000 and your record, streaks, rank and rated games are cleared for good.',
      confirm: 'Reset Record',
      danger: true,
    });
    if (!yes) return;
    try {
      await api(sport, '/reset', { method: 'POST' });
      await reload();
    } catch (e) {
      setResetError((e as Error).message);
    }
  };
  const all: Row[] = [
    ...(me?.games ?? []).map((g) => ({
      key: g.code,
      at: g.at,
      kind: 'Rated' as const,
      opponent: g.opponent ? '@' + g.opponent : '–',
      team: g.team,
      theirTeam: g.theirTeam,
      score: g.score,
      theirScore: g.theirScore,
      change: g.change,
    })),
    ...mine.map((g, i) => ({
      key: 'p' + i,
      at: g.at,
      kind: 'Private' as const,
      opponent: g.against === 'computer' ? 'Computer' : 'Friend',
      team: g.team,
      theirTeam: g.theirTeam,
      score: g.score,
      theirScore: g.theirScore,
      change: null,
    })),
  ].sort((a, b) => b.at - a.at);
  const { rows, head } = useSort(all, {
    date: (g) => g.at,
    type: (g) => g.kind,
    opponent: (g) => g.opponent,
    result: (g) => g.score - g.theirScore,
    rating: (g) => g.change ?? 0,
  });
  if (!me && !failed) return <Section title="History" className="quick-rated" />;
  return (
    <section className="quick-history">
      {me ? (
        <>
          <ProfileHero
            eyebrow="Your record"
            name={me.username ? '@' + me.username : 'Rated games'}
            meta={me.rank ? undefined : unrankedText(me)}
            marks={
              <>
                <ProfileMark label="Rank">
                  <span className="profile-mark-number">{me.rank ? '#' + me.rank : '–'}</span>
                </ProfileMark>
                <ProfileMark label="Rating">
                  <span className="profile-mark-number">{me.rating}</span>
                </ProfileMark>
              </>
            }
            facts={[
              ['Record', record(me)],
              ['Streak', streakText(me.streak)],
              ['Best streak', me.best ? 'W' + me.best : '–'],
            ]}
            actions={
              <button onClick={() => void reset()} disabled={!me.wins && !me.losses}>
                Reset Record
              </button>
            }
          />
          {resetError && (
            <Notice title="Couldn’t Do That" message={resetError} close={() => setResetError('')} />
          )}
        </>
      ) : (
        failed && (
          <Section title="Ranked Match" className="quick-rated">
            <SignInNote failed={failed} onSignIn={onSignIn} />
          </Section>
        )
      )}
      {rows.length ? (
        <div className="table-wrap dense-table">
          <table>
            <thead>
              <tr>
                {head('Date', 'date', 'col-wide')}
                {head('Type', 'type', 'col-wide')}
                {head('Opponent', 'opponent')}
                <th>Game</th>
                {head('Result', 'result')}
                {head('Rating', 'rating', 'num')}
              </tr>
            </thead>
            <tbody>
              {rows.map((g) => {
                const won = g.score > g.theirScore;
                return (
                  <tr key={g.key}>
                    <td className="col-wide">{new Date(g.at).toLocaleDateString()}</td>
                    <td className="col-wide">{g.kind}</td>
                    <td>{g.opponent}</td>
                    <td>
                      {g.team && g.theirTeam ? (
                        <span className="quick-teams">
                          <SchoolCell name={g.team} /> vs <SchoolCell name={g.theirTeam} />
                        </span>
                      ) : (
                        '–'
                      )}
                    </td>
                    <td className={won ? 'quick-won' : 'quick-lost'}>
                      {(won ? 'W ' : 'L ') + g.score + '–' + g.theirScore}
                    </td>
                    <td className="num">
                      {g.change === null ? '–' : (g.change > 0 ? '+' : '') + g.change}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-state">No games yet.</p>
      )}
    </section>
  );
}

/** The ranked leaderboard: the top players by rating, sortable by any column, with your row. */
export function Leaderboards({ sport }: { sport: Sport }) {
  const [data, setData] = useState<Board | null>(null),
    [failed, setFailed] = useState<Failure | null>(null);
  useEffect(() => {
    let alive = true;
    api<Board>(sport, '/leaders')
      .then((d) => alive && setData(d))
      .catch((e) => alive && setFailed(failure(e)));
    return () => {
      alive = false;
    };
  }, [sport]);
  const { rows, head } = useSort(
    data?.leaders ?? [],
    {
      rank: (l) => l.rank,
      player: (l) => l.username,
      rating: (l) => l.rating,
      wins: (l) => l.wins,
      streak: (l) => l.streak,
      best: (l) => l.best,
    },
    { asc: ['rank'] },
  );
  if (failed)
    return (
      <section className="panel quick-rated">
        <p>
          {failed === 'server'
            ? 'Leaderboards aren’t answering right now. Try again in a moment.'
            : 'Leaderboards need you to be online.'}
        </p>
      </section>
    );
  const mine = data?.me,
    pinned = mine && !mine.rank ? mine : null;
  const row = (l: Card & { username: string; rank: number | null }, me = false) => (
    <tr
      key={l.username + (me ? ':me' : '')}
      className={l.username === mine?.username ? 'own-row' : ''}
    >
      <td className="num">{l.rank ?? '–'}</td>
      <td>{`@${l.username}`}</td>
      <td className="num">{l.rating}</td>
      <td className="num">{record(l)}</td>
      <td className="num col-wide">{streakText(l.streak)}</td>
      <td className="num col-wide">{l.best ? 'W' + l.best : '–'}</td>
    </tr>
  );
  return (
    <section className="quick-leaders">
      {!data ? (
        <div className="panel quick-rated" aria-busy="true" />
      ) : (
        <Section title={top(data.spots)} help={pinned ? unrankedText(pinned) : undefined}>
          {data.leaders.length ? (
            <div className="table-wrap dense-table">
              <table>
                <thead>
                  <tr>
                    {head('#', 'rank', 'num')}
                    {head('Player', 'player')}
                    {head('Rating', 'rating', 'num')}
                    {head('Record', 'wins', 'num')}
                    {head('Streak', 'streak', 'num col-wide')}
                    {head('Best', 'best', 'num col-wide')}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((l) => row(l))}
                  {pinned && row(pinned, true)}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty-state">Nobody ranked yet.</p>
          )}
        </Section>
      )}
    </section>
  );
}
