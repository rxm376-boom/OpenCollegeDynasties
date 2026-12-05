'use client';
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
// Session-only navigation preferences; never stored in shared dynasty snapshots.
function read<T>(key: string, initial: T): T {
  try {
    const raw =
      typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('cfb-ui:' + key);
    if (raw !== null) {
      const saved = JSON.parse(raw);
      if (typeof saved === typeof initial) return saved as T;
    }
  } catch {}
  return initial;
}
export function useRemembered<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [state, setState] = useState(() => ({ key, value: read(key, initial) }));
  // A new key (another dynasty) reads its own remembered value.
  if (state.key !== key) setState({ key, value: read(key, initial) });
  useEffect(() => {
    try {
      sessionStorage.setItem('cfb-ui:' + state.key, JSON.stringify(state.value));
    } catch {}
  }, [state]);
  const setValue = useCallback<Dispatch<SetStateAction<T>>>(
    (next) =>
      setState((s) => ({
        key: s.key,
        value: typeof next === 'function' ? (next as (p: T) => T)(s.value) : next,
      })),
    [],
  );
  return [state.key === key ? state.value : read(key, initial), setValue];
}
