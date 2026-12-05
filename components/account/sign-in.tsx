'use client';
import { ChevronLeft, Shield } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MIN_PASSWORD, passwordKey } from '@/lib/password-key';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

type Session = { userId: string | null; name: string | null };
export type CredentialsMode = 'signin' | 'signup';
type Mode = CredentialsMode | 'password';
type SignedIn = { userId: string; name: string };

/** The standalone sign-in and account-management route. */
export default function SignIn({ returnTo, error }: { returnTo: string; error?: string }) {
  const back = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
  return (
    <main className="min-h-screen grid place-items-center bg-muted px-4 py-10 text-foreground">
      <section className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm">
        {/* Like every main-menu screen, Sign In opens with the way back. */}
        <a
          className="-ml-1 mb-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
          href={back}
        >
          <ChevronLeft size={18} aria-hidden />
          Back
        </a>
        <a
          className="mb-5 flex items-center gap-2 text-lg font-extrabold tracking-tight"
          href={back}
          aria-label="Back to College Dynasties"
        >
          <span className="grid place-items-center rounded-md bg-primary p-2 text-primary-foreground">
            <Shield size={20} />
          </span>
          <span className="grid gap-1 leading-none">
            COLLEGE <b className="text-xs font-normal tracking-widest">DYNASTIES</b>
          </span>
        </a>
        <SignInContent back={back} error={error} />
      </section>
    </main>
  );
}

/** The menu sheet and the standalone route use the same credential form and endpoints. */
export function SignInContent({
  back = '/',
  error,
  onAuthenticated,
  onModeChange,
}: {
  back?: string;
  error?: string;
  onAuthenticated?: (session: SignedIn) => Promise<void>;
  onModeChange?: (mode: CredentialsMode) => void;
}) {
  const [session, setSession] = useState<Session | null>(
      onAuthenticated ? { userId: null, name: null } : null,
    ),
    [mode, setMode] = useState<Mode>('signin'),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [next, setNext] = useState(''),
    [status, setStatus] = useState<{ kind: 'done' | 'error'; text: string } | null>(
      error ? { kind: 'error', text: error } : null,
    ),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (onAuthenticated) return;
    fetch('/api/session')
      .then((r) => r.json() as Promise<Session>)
      .then(setSession)
      .catch(() => setStatus({ kind: 'error', text: 'Sign-in is unavailable while offline.' }));
  }, [onAuthenticated]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const name = mode === 'password' ? session?.name || '' : username.trim();
    if (mode === 'signup' && !/^[A-Za-z0-9_]{3,20}$/.test(name))
      return setStatus({
        kind: 'error',
        text: 'Usernames are 3 to 20 letters, numbers or underscores.',
      });
    if ((mode === 'password' ? next : password).length < MIN_PASSWORD && mode !== 'signin')
      return setStatus({
        kind: 'error',
        text: `Passwords need at least ${MIN_PASSWORD} characters.`,
      });
    setBusy(true);
    setStatus(null);
    try {
      const key = await passwordKey(name, password),
        body =
          mode === 'password'
            ? { key, newKey: await passwordKey(name, next) }
            : { username: name, key },
        r = await fetch('/api/auth/' + mode, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        d = (await r.json()) as Partial<SignedIn> & { error?: string };
      if (!r.ok) throw Error(d.error || 'That didn’t work. Please try again.');
      if (mode === 'password') {
        setPassword('');
        setNext('');
        setMode('signin');
        setStatus({ kind: 'done', text: 'Password changed. Your other devices were signed out.' });
      } else if (onAuthenticated) {
        if (!d.userId || !d.name)
          throw Error('Your session could not be started. Please try again.');
        await onAuthenticated({ userId: d.userId, name: d.name });
      } else location.href = back;
    } catch (err) {
      setStatus({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }
  async function deleteAccount() {
    const r = await fetch('/api/auth/account', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'DELETE' }),
    });
    if (r.ok) location.href = '/';
    else setStatus({ kind: 'error', text: 'Your account could not be deleted. Please try again.' });
  }
  return (
    <>
      {!onAuthenticated && (
        <>
          <h1 className="text-xl font-semibold">
            {mode === 'signup'
              ? 'Create Your Account'
              : mode === 'password'
                ? 'Change Password'
                : 'Sign In to College Dynasties'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Save your dynasties to your account, use them on any device and join online leagues. You
            can keep playing on this device without an account.
          </p>
        </>
      )}
      {session?.userId ? (
        <div className="mt-5 space-y-3 text-sm">
          <p>{`You’re signed in${session.name ? ' as @' + session.name : ''}.`}</p>
          <a className="inline-block font-medium underline" href={back}>
            Continue to the game
          </a>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setStatus(null);
                setMode('password');
              }}
              className="h-9 rounded-md border border-border px-3 font-medium hover:bg-secondary"
            >
              Change Password
            </button>
            <form method="post" action={'/api/auth/signout?return_to=' + encodeURIComponent(back)}>
              <button className="h-9 rounded-md border border-border px-3 font-medium hover:bg-secondary">
                Sign Out
              </button>
            </form>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button
                  type="button"
                  className="h-9 rounded-md px-3 font-medium text-destructive hover:bg-destructive/10"
                >
                  Delete Account
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete your account?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Your username, friends, cloud saves and share links go with it. Dynasties saved
                    on this device stay here.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={deleteAccount}>
                    Delete Account
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      ) : null}
      {status && (
        <p
          role={status.kind === 'error' ? 'alert' : 'status'}
          className={
            'mt-4 rounded-md p-3 text-sm ' +
            (status.kind === 'error' ? 'bg-destructive/10 text-destructive' : 'bg-secondary')
          }
        >
          {status.text}
        </p>
      )}
      {session && (!session.userId || mode === 'password') && (
        <form onSubmit={submit} className={(onAuthenticated ? '' : 'mt-5 ') + 'space-y-3'}>
          {mode !== 'password' && (
            <div className="space-y-1">
              <label className="block text-sm font-medium" htmlFor="signin-username">
                Username
              </label>
              <input
                id="signin-username"
                data-autofocus={onAuthenticated ? true : undefined}
                required
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={20}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3"
              />
            </div>
          )}
          <div className="space-y-1">
            <label className="block text-sm font-medium" htmlFor="signin-password">
              {mode === 'password' ? 'Current Password' : 'Password'}
            </label>
            <input
              id="signin-password"
              type="password"
              required
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3"
            />
          </div>
          {mode === 'password' && (
            <div className="space-y-1">
              <label className="block text-sm font-medium" htmlFor="signin-new-password">
                New Password
              </label>
              <input
                id="signin-new-password"
                type="password"
                required
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3"
              />
            </div>
          )}
          {mode !== 'signin' && (
            <p className="text-xs text-muted-foreground">{`At least ${MIN_PASSWORD} characters. There’s no way to recover a forgotten password, so keep it somewhere safe.`}</p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="h-10 w-full rounded-md bg-primary font-medium text-primary-foreground disabled:opacity-60"
          >
            {busy
              ? 'Checking…'
              : mode === 'signup'
                ? 'Create Account'
                : mode === 'password'
                  ? 'Change Password'
                  : 'Sign In'}
          </button>
          {mode !== 'password' && (
            <p className="text-center text-sm text-muted-foreground">
              {`${mode === 'signin' ? 'New here?' : 'Have an account?'} `}
              <button
                type="button"
                className="font-medium text-foreground underline"
                onClick={() => {
                  const change = mode === 'signin' ? 'signup' : 'signin';
                  setStatus(null);
                  setMode(change);
                  onModeChange?.(change);
                }}
              >
                {mode === 'signin' ? 'Create Account' : 'Sign In'}
              </button>
            </p>
          )}
        </form>
      )}
    </>
  );
}
