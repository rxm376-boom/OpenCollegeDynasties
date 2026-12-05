'use client';
// Friends (lib/friends-api.mjs): pick a username, find friends by theirs or from shared leagues,
// see who's around, invite them to a quick game or a league. Invites arrive as a banner here and
// as a notice on the friend's devices.
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Search, UserPlus, X } from 'lucide-react';
import { SectionHeading } from './ui';
import { Notice, Sheet } from './overlay';

export type Friend = { username: string; name: string; state: string; around?: boolean };
export type Invite = {
  id: number;
  from: string;
  kind: 'game' | 'league';
  target: string;
  league: string | null;
  url: string;
};
type Friends = {
  username: string | null;
  friends: Friend[];
  invites: Invite[];
  suggested: { username: string; name: string }[];
};

async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const r = await fetch('/api/friends' + path, {
    ...init,
    credentials: 'include',
    headers: init?.json ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.json ? JSON.stringify(init.json) : init?.body,
  });
  const data = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok)
    throw Object.assign(Error(data.error || 'Something went wrong.'), { status: r.status });
  return data as unknown as T;
}
const post = <T,>(path: string, json: unknown) => api<T>(path, { method: 'POST', json });
export const inviteFriend = (
  username: string,
  to: { code: string; sport?: 'football' | 'mbb' } | { league: string },
) => post<{ ok: true }>('/invite', { username, ...to });
export const dismissInvite = (id: number) => api('/invite/' + id, { method: 'DELETE' });

/** The friends list, refreshed every minute while the page is open (null when signed out). */
export function useFriends(on = true) {
  const [data, setData] = useState<Friends | null>(null),
    [signedOut, setSignedOut] = useState<false | 'signed-out' | 'unreachable'>(false);
  const load = useCallback(async () => {
    try {
      setData(await api<Friends>(''));
      setSignedOut(false);
    } catch (e) {
      // signed out, or a copy of the game that can't reach accounts: the panel says which
      setSignedOut((e as { status?: number }).status === 401 ? 'signed-out' : 'unreachable');
    }
  }, []);
  useEffect(() => {
    if (!on) return;
    // the list comes from the server: load it now, then every minute
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 60_000);
    return () => clearInterval(timer);
  }, [on, load]);
  return { data, signedOut, reload: load };
}

/** Friends to invite (to `invite`'s game or league), requests to answer, and finding new ones. */
export function FriendsPanel({
  invite,
  inviteLabel = 'Invite',
  bare = false,
  onSignIn,
}: {
  invite?: (username: string) => Promise<void>;
  inviteLabel?: string;
  /** Inside a sheet that already says what it is: no "Friends" heading of its own. */
  bare?: boolean;
  onSignIn?: () => void;
}) {
  const { data, signedOut, reload } = useFriends(),
    [query, setQuery] = useState(''),
    [found, setFound] = useState<{ username: string; name: string }[]>([]),
    [sent, setSent] = useState<string[]>([]),
    [error, setError] = useState('');
  const act = async (f: () => Promise<unknown>) => {
    setError('');
    try {
      await f();
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !data?.username) return;
    const timer = setTimeout(
      () =>
        void api<{ items: { username: string; name: string }[] }>(
          '/search?q=' + encodeURIComponent(q),
        )
          .then((r) => setFound(r.items))
          .catch(() => {}),
      300,
    );
    return () => clearTimeout(timer);
  }, [query, data?.username]);

  // In a sheet the sheet's own title names it: the card keeps no heading of its own.
  const wrap = (children: React.ReactNode) => (
    <section className="section-card friends-panel" aria-label="Friends">
      {!bare && <SectionHeading title="Friends" />}
      {children}
    </section>
  );
  if (signedOut)
    return wrap(
      signedOut === 'signed-out' ? (
        <div className="friends-signin">
          <p className="friends-empty">Sign in to add friends.</p>
          {onSignIn ? (
            <button type="button" className="primary" onClick={onSignIn}>
              Sign In
            </button>
          ) : (
            <a className="button primary" href="/signin?return_to=/" target="_top">
              Sign In
            </a>
          )}
        </div>
      ) : (
        <p className="friends-empty">Friends need a connection.</p>
      ),
    );
  if (!data) return wrap(<p className="friends-empty">Loading…</p>);
  if (!data.username) return <PickUsername done={reload} bare={bare} />;
  const friends = data.friends.filter((f) => f.state === 'friends'),
    asked = data.friends.filter((f) => f.state === 'received'),
    waiting = data.friends.filter((f) => f.state === 'sent'),
    known = new Set(data.friends.map((f) => f.username)),
    add = (username: string) => act(() => post('/request', { username })).then(() => setQuery(''));
  return (
    <section className="section-card friends-panel" aria-label="Friends">
      {bare ? (
        <small className="friends-me">{`You’re @${data.username}`}</small>
      ) : (
        <SectionHeading title="Friends" actions={<small>{`You’re @${data.username}`}</small>} />
      )}
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      {asked.length > 0 && (
        <ul className="friends-list">
          {asked.map((f) => (
            <li key={f.username}>
              <FriendName f={f} note="Wants to be friends" />
              <button onClick={() => act(() => post('/accept', { username: f.username }))}>
                <Check size={15} /> Accept
              </button>
              <button
                className="text-link"
                onClick={() => act(() => post('/remove', { username: f.username }))}
              >
                Decline
              </button>
            </li>
          ))}
        </ul>
      )}
      {friends.length ? (
        <ul className="friends-list">
          {friends.map((f) => (
            <li key={f.username}>
              <FriendName f={f} note={f.around ? 'Around now' : undefined} />
              {invite && (
                <button
                  disabled={sent.includes(f.username)}
                  onClick={() =>
                    act(() => invite(f.username)).then(() => setSent((s) => [...s, f.username]))
                  }
                >
                  {sent.includes(f.username) ? 'Invited' : inviteLabel}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-state">No friends yet.</p>
      )}
      {waiting.length > 0 && (
        <p className="friends-empty">{`Waiting on ${waiting.map((f) => '@' + f.username).join(', ')}.`}</p>
      )}
      <label className="friends-search">
        <Search size={15} aria-hidden="true" />
        <span className="sr-only">Find a player by username</span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find by username"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {(query.trim().length >= 2 ? found : data.suggested)
        .filter((p) => !known.has(p.username))
        .map((p) => (
          <div key={p.username} className="friends-found">
            <FriendName
              f={{ ...p, state: 'found' }}
              note={query.trim().length < 2 ? 'From your leagues' : undefined}
            />
            <button onClick={() => add(p.username)}>
              <UserPlus size={15} /> Add
            </button>
          </div>
        ))}
    </section>
  );
}

/** A player in a row: presence dot, name and @username, and one short note under them. */
function FriendName({ f, note }: { f: Friend; note?: string }) {
  return (
    <span className="friends-name">
      <i className={'friends-dot' + (f.around ? ' is-on' : '')} aria-hidden="true" />
      <span>
        <b>{f.name}</b> <small>{`@${f.username}`}</small>
        {note && <small className="friends-note">{note}</small>}
      </span>
    </span>
  );
}

export function PickUsername({
  done,
  title = 'Friends',
  why = 'Pick a username so friends can find you.',
  bare = false,
}: {
  done: () => Promise<unknown>;
  title?: string;
  why?: string;
  bare?: boolean;
}) {
  const [name, setName] = useState(''),
    [error, setError] = useState('');
  return (
    <form
      className="section-card friends-panel"
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        try {
          await api('/username', { method: 'PUT', json: { username: name } });
          await done();
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      {bare ? <p className="friends-empty">{why}</p> : <SectionHeading title={title} help={why} />}
      <label className="friends-search">
        <span className="sr-only">Username</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))}
          placeholder="username"
          maxLength={20}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {error && <Notice title="Couldn’t Do That" message={error} close={() => setError('')} />}
      <button className="primary" type="submit" disabled={name.length < 3}>
        Save username
      </button>
    </form>
  );
}

/**
 * Inviting friends, opened from an Invite button: the game's or league's code and link when
 * there is one, then friends to invite (or the username to pick first).
 */
export function InviteSheet({
  title,
  code,
  link,
  invite,
  close,
}: {
  title: string;
  code?: string;
  link?: string;
  invite: (username: string) => Promise<void>;
  close: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Sheet title={title} close={close}>
      {code && (
        <div className="invite-code">
          <b className="quick-code-value">{code}</b>
          {link && (
            <button
              onClick={() =>
                void navigator.clipboard?.writeText(link).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                })
              }
            >
              <Copy size={15} />
              {` ${copied ? 'Link copied' : 'Copy invite link'}`}
            </button>
          )}
        </div>
      )}
      <FriendsPanel inviteLabel="Invite" invite={invite} bare={!code} />
    </Sheet>
  );
}

/** A friend's invite to a quick game or a league, wherever the player is in the game. */
export function InviteBanner({ signedIn, open }: { signedIn: boolean; open: (i: Invite) => void }) {
  const { data, reload } = useFriends(signedIn),
    [gone, setGone] = useState<number[]>([]);
  const invite = data?.invites.find((i) => !gone.includes(i.id));
  if (!invite) return null;
  const drop = () => {
    setGone((g) => [...g, invite.id]);
    void dismissInvite(invite.id)
      .then(reload)
      .catch(() => {});
  };
  return (
    <div className="invite-banner" role="status">
      <span>
        <b>{`@${invite.from}`}</b>
        {` ${
          invite.kind === 'game'
            ? 'invited you to a quick game.'
            : 'invited you to ' + (invite.league || 'a league') + '.'
        }`}
      </span>
      <button
        className="primary"
        onClick={() => {
          drop();
          open(invite);
        }}
      >
        Join
      </button>
      <button aria-label="Dismiss invite" onClick={drop}>
        <X size={16} />
      </button>
    </div>
  );
}
