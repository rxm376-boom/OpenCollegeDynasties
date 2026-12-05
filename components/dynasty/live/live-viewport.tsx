'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentPropsWithRef,
} from 'react';
import { Smartphone } from 'lucide-react';
import { RenderFps } from './render-fps';
import '../styles/live-game.css';

const PORTRAIT = '(pointer: coarse) and (orientation: portrait)';
let portrait: MediaQueryList | undefined;
const portraitQuery = () => (portrait ??= window.matchMedia(PORTRAIT));

export const livePortrait = () => portraitQuery().matches;
export const useLivePortrait = () => useSyncExternalStore(subscribe, livePortrait, () => false);

function subscribe(changed: () => void) {
  const query = portraitQuery();
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

type LandscapeLock = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
};

/** Call from the click that launches a game, while the browser still grants fullscreen. */
export function useLiveFullscreen(active: boolean) {
  const release = useRef<(() => void) | undefined>(undefined);
  const exit = useCallback(() => {
    release.current?.();
    release.current = undefined;
  }, []);
  useEffect(() => {
    if (!active) exit();
  }, [active, exit]);
  useEffect(() => exit, [exit]);

  const enter = () => {
    const root = document.documentElement,
      orientation = screen.orientation as LandscapeLock | undefined;
    if (
      release.current ||
      !window.matchMedia('(pointer: coarse)').matches ||
      !orientation?.lock ||
      !root.requestFullscreen ||
      document.fullscreenElement
    )
      return;
    let closed = false;
    const fullscreen = root.requestFullscreen();
    void fullscreen
      .then(() => {
        if (!closed) return orientation.lock?.('landscape');
      })
      .catch(() => {});
    release.current = () => {
      closed = true;
      void fullscreen
        .then(() => {
          if (document.fullscreenElement !== root) return;
          orientation.unlock?.();
          return document.exitFullscreen();
        })
        .catch(() => {});
    };
  };
  return { enter, exit };
}

export function LivePauseButton({ online, onClick }: { online?: boolean; onClick: () => void }) {
  const label = online ? 'Game Menu' : 'Pause';
  return (
    <button
      type="button"
      className="live-pause-button"
      aria-label={label}
      title={label}
      onClick={onClick}
    />
  );
}

const FPS_SETTING = 'cfb.live.show-fps';
const emptyReading = () => null;
const fpsListeners = new Set<() => void>();
let fpsPreference: boolean | undefined;

function readFpsSetting() {
  if (fpsPreference !== undefined) return fpsPreference;
  try {
    return localStorage.getItem(FPS_SETTING) === '1';
  } catch {
    return false;
  }
}

function subscribeFpsSetting(listener: () => void) {
  fpsListeners.add(listener);
  return () => {
    fpsListeners.delete(listener);
  };
}

function changeFpsSetting(on: boolean) {
  fpsPreference = on;
  try {
    localStorage.setItem(FPS_SETTING, on ? '1' : '0');
  } catch {
    // Keep the preference for this page.
  }
  for (const listener of fpsListeners) listener();
}

export function useLiveFps(active: boolean) {
  const [sampler] = useState(() => new RenderFps());
  const enabled = useSyncExternalStore(subscribeFpsSetting, readFpsSetting, () => false);
  const visible = enabled && active;
  useEffect(() => {
    if (!visible) return;
    const update = () => sampler.setActive(!document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      sampler.setActive(false);
    };
  }, [sampler, visible]);
  return { sampler, enabled, visible, change: changeFpsSetting };
}

export function LiveFpsReadout({ sampler }: { sampler: RenderFps }) {
  const reading = useSyncExternalStore(sampler.subscribe, sampler.snapshot, emptyReading);
  return (
    <div className="live-fps-readout" aria-label="Frame Rate">
      {reading ? `${Math.round(reading.fps)} FPS` : 'Measuring FPS…'}
    </div>
  );
}

/** Keep the current game mounted when a phone is turned upright. */
export function LiveViewport({
  children,
  onExit,
  online,
  allowPortrait = false,
  ...stage
}: ComponentPropsWithRef<'div'> & {
  onExit?: () => void;
  online?: boolean;
  allowPortrait?: boolean;
}) {
  const rotateToPlay = useLivePortrait() && !allowPortrait;
  return (
    <div {...stage}>
      <div className="live-viewport-content" inert={rotateToPlay}>
        {children}
      </div>
      {rotateToPlay && (
        <div className="live-rotate">
          <Smartphone size={48} aria-hidden />
          <h2 role="status">Rotate Your Phone to Play</h2>
          {onExit && (
            <button type="button" onClick={onExit}>
              {online ? 'Leave Game' : 'Quit Game'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
