/**
 * Short-lived memoization for hot simulation passes. A pass that knows which state it leaves
 * untouched opens a scope; pure lookups inside it (bid room, school fit) then compute once per
 * key. Outside a scope every call computes as before, so results never depend on caching.
 */
let active: WeakMap<object, Map<string, unknown>> | null = null;

export function memoScope<T>(run: () => T): T {
  const previous = active;
  active = new WeakMap();
  try {
    return run();
  } finally {
    active = previous;
  }
}

export function memo<T>(owner: object, key: string, compute: () => T): T {
  if (!active) return compute();
  let entries = active.get(owner);
  if (!entries) active.set(owner, (entries = new Map()));
  if (entries.has(key)) return entries.get(key) as T;
  const value = compute();
  entries.set(key, value);
  return value;
}

/** Drops cached values for one owner, for passes that change it partway through. */
export function forget(owner: object) {
  active?.delete(owner);
}
