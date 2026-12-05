// Anonymous product events and errors for the events API (lib/events-api.mjs). Events are
// batched and sent with sendBeacon, so they survive the page closing and never hold up play.
type Event = { name: string; detail?: string; value?: number };

let queue: Event[] = [],
  timer: ReturnType<typeof setTimeout> | null = null,
  signedIn = false,
  errors = 0;

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const body = JSON.stringify({ events: queue, signedIn });
  queue = [];
  try {
    if (!navigator.sendBeacon?.('/api/events', new Blob([body], { type: 'application/json' })))
      fetch('/api/events', { method: 'POST', body, keepalive: true }).catch(() => {});
  } catch {
    // Events are best effort.
  }
}

/** Records an event; `value` is a duration in milliseconds or a count. */
export function track(name: string, detail = '', value = 0) {
  if (typeof window === 'undefined') return;
  queue.push({ name, detail: detail.slice(0, 200), value: Math.round(value) });
  if (queue.length >= 20) flush();
  else timer ??= setTimeout(flush, 3000);
}

export function setSignedIn(value: boolean) {
  signedIn = value;
}

/** Reports uncaught errors (at most 20 a page) and sends what is queued when the page hides. */
export function watchPage() {
  const report = (message: string) => {
    if (errors++ < 20) track('client_error', message);
  };
  const onError = (e: ErrorEvent) => report(e.message || 'Script error');
  const onRejection = (e: PromiseRejectionEvent) =>
    report(e.reason instanceof Error ? e.reason.message : String(e.reason));
  const onHide = () => document.visibilityState === 'hidden' && flush();
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flush);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', flush);
  };
}
