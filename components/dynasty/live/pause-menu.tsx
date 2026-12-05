'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeftRight, ChevronRight } from 'lucide-react';
import { schoolAbbr } from '../../../lib/dynasty/logos';
import type { Sport } from '../../../lib/dynasty/calendar';
import { Sheet, askConfirm } from '../overlay';
import { useGameSound } from '../experience';
import { SportName } from '../sport-icon';
import { schoolStyle } from '../showcase';
import { Tabs } from '../tabs';
import { Toggle } from '../ui';
import './pause-menu.css';

export type PauseScore = {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  period: string;
  clock: string;
};
export type AutopilotSetting = {
  on: boolean;
  returning: boolean;
  change: (on: boolean) => void;
};

export function LiveScoreStrip({ sport, score }: { sport: Sport; score: PauseScore }) {
  const club = (name: string, points: number) => (
    <span style={schoolStyle(name)} title={name}>
      <i>{schoolAbbr(name)}</i>
      <b>{points}</b>
    </span>
  );
  return (
    <div className="pause-score" aria-label="Score">
      {club(score.away, score.awayScore)}
      <strong>
        {sport === 'mbb' && ['1st', '2nd'].includes(score.period)
          ? score.period + ' Half'
          : score.period}
        <small>{score.clock}</small>
      </strong>
      {club(score.home, score.homeScore)}
    </div>
  );
}

const settingPages = {
  camera: 'Camera',
  controls: 'Controls',
  sound: 'Sound',
  graphics: 'Graphics',
} as const;
type SettingPage = keyof typeof settingPages;
type PausePage = 'settings' | 'game' | 'stats' | 'lineup' | SettingPage;

const pageFocus: Record<SettingPage | 'lineup', string> = {
  camera: '.camera-options [data-autofocus]',
  controls: '.tabs [aria-selected="true"]',
  sound: '.pause-plate [role="switch"]',
  graphics: '.field .segmented [aria-pressed="true"]',
  lineup: '.lineup-table [aria-pressed="true"]',
};

export function PauseSettingsPanel({
  title,
  actions,
  children,
}: {
  title: (typeof settingPages)[SettingPage];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="pause-plate" aria-label={title}>
      <header>
        <h3>{title}</h3>
        {actions}
      </header>
      {children}
    </section>
  );
}

export async function confirmGameExit(exit: () => void, online = false) {
  const title = online ? 'Leave Game' : 'Quit Game';
  if (await askConfirm({ title, confirm: title, danger: true })) exit();
}

function InGameSoundSettings() {
  const { prefs, audio } = useGameSound();
  return (
    <PauseSettingsPanel title="Sound">
      <Toggle
        label="Game sound"
        checked={prefs.enabled}
        onChange={(enabled) => audio.set({ enabled })}
      />
      <Toggle
        label="Broadcast commentary"
        checked={prefs.commentary}
        onChange={(commentary) => audio.set({ commentary })}
      />
    </PauseSettingsPanel>
  );
}

export function PauseMenu({
  sport,
  score,
  online,
  close,
  quit,
  camera,
  controls,
  autopilot,
  graphics,
  coaching,
  lineup,
  stats,
  gameActions,
}: {
  sport: Sport;
  score: PauseScore;
  online?: boolean;
  close: () => void;
  quit?: () => void;
  camera: ReactNode;
  controls: ReactNode;
  autopilot?: AutopilotSetting;
  graphics: ReactNode;
  coaching?: ReactNode;
  lineup?: ReactNode;
  stats?: ReactNode;
  gameActions?: ReactNode;
}) {
  const [page, setPage] = useState<PausePage>('settings');
  const [confirmingQuit, setConfirmingQuit] = useState(false);
  const quitButton = useRef<HTMLButtonElement>(null);
  const quitTitle = online ? 'Leave Game' : 'Quit Game';
  const cancelQuit = () => {
    setConfirmingQuit(false);
    requestAnimationFrame(() => quitButton.current?.focus({ preventScroll: true }));
  };
  const consoleRef = useRef<HTMLDivElement>(null);
  const lastPage = useRef(page);
  useEffect(() => {
    const previous = lastPage.current;
    lastPage.current = page;
    if (page === previous) return;
    const content = consoleRef.current?.parentElement;
    if (content) content.scrollTop = 0;
    if (page === 'game' || page === 'stats') return;
    let target: string;
    if (page === 'settings') {
      if (previous === 'settings' || previous === 'game' || previous === 'stats') return;
      target =
        previous === 'lineup' ? '.pause-manual' : `[data-setting="${settingPages[previous]}"]`;
    } else {
      target = pageFocus[page];
    }
    consoleRef.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  }, [page]);
  const settings = () => setPage('settings');
  const settingsPanels = { controls, graphics, sound: <InGameSoundSettings /> };
  if (page === 'camera')
    return (
      <Sheet title="Camera Options" className="camera-preview-sheet" back close={settings}>
        <div ref={consoleRef}>{camera}</div>
      </Sheet>
    );
  return (
    <Sheet
      title={confirmingQuit ? quitTitle : online ? 'Game Menu' : 'Paused'}
      mark={<SportName sport={sport} />}
      close={
        confirmingQuit
          ? cancelQuit
          : page === 'settings' || page === 'game' || page === 'stats'
            ? close
            : settings
      }
      headerEnd={
        <>
          {!confirmingQuit && (
            <Tabs
              label="Pause menu"
              value={page === 'game' || page === 'stats' ? page : 'settings'}
              onChange={(p: 'settings' | 'game' | 'stats') => setPage(p)}
              items={[
                ['settings', 'Settings'],
                ...(gameActions ? [['game', 'Game'] as const] : []),
                ...(stats ? [['stats', 'Stats'] as const] : []),
              ]}
            />
          )}
          {page !== 'stats' && <LiveScoreStrip sport={sport} score={score} />}
        </>
      }
      actions={
        confirmingQuit ? (
          <>
            <button type="button" key="cancel-quit" autoFocus onClick={cancelQuit}>
              Cancel
            </button>
            <button
              type="button"
              className="primary danger"
              onClick={() => {
                setConfirmingQuit(false);
                quit?.();
              }}
            >
              {quitTitle}
            </button>
          </>
        ) : (
          <>
            {quit && (
              <button
                ref={quitButton}
                type="button"
                className="danger"
                onClick={() => setConfirmingQuit(true)}
              >
                {quitTitle}
              </button>
            )}
            <button className="primary" onClick={close}>
              {online ? 'Back to Game' : 'Resume'}
            </button>
          </>
        )
      }
    >
      <div
        ref={consoleRef}
        className="pause-console"
        data-sport={sport}
        data-online={online || undefined}
        data-confirming-quit={confirmingQuit || undefined}
      >
        {page === 'lineup' ? (
          lineup
        ) : page === 'stats' ? (
          stats
        ) : page !== 'settings' && page !== 'game' ? (
          settingsPanels[page]
        ) : page === 'game' ? (
          <section className="pause-plate">
            <h3>Game actions</h3>
            {gameActions}
          </section>
        ) : (
          <div className="pause-columns">
            {(lineup || coaching) && (
              <section className="pause-plate">
                <h3>Coaching</h3>
                {lineup && (
                  <button className="pause-manual" onClick={() => setPage('lineup')}>
                    <ArrowLeftRight />
                    <span>
                      <b>Manual substitutions</b>
                      <small>
                        {sport === 'football'
                          ? 'On-field personnel and reserves'
                          : 'On-court five and bench'}
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                )}
                {coaching}
              </section>
            )}
            <section className="pause-plate">
              <h3>Presentation &amp; controls</h3>
              <button
                data-setting="Camera"
                className="pause-setting"
                onClick={() => setPage('camera')}
              >
                Camera
                <ChevronRight size={18} />
              </button>
              {autopilot && (
                <Toggle
                  label="Autopilot"
                  help={
                    autopilot.returning
                      ? 'Control returns at the next dead ball'
                      : 'Your staff plays while you watch'
                  }
                  checked={autopilot.on}
                  onChange={autopilot.change}
                />
              )}
              <button
                data-setting="Controls"
                className="pause-setting"
                onClick={() => setPage('controls')}
              >
                Controls
                <ChevronRight size={18} />
              </button>
              <button
                data-setting="Sound"
                className="pause-setting"
                onClick={() => setPage('sound')}
              >
                Sound
                <ChevronRight size={18} />
              </button>
              <button
                data-setting="Graphics"
                className="pause-setting"
                onClick={() => setPage('graphics')}
              >
                Graphics
                <ChevronRight size={18} />
              </button>
            </section>
          </div>
        )}
      </div>
    </Sheet>
  );
}

export { PauseLineup, staminaPips } from './lineup-console';
export type { LineupPlayer, LineupSlot } from './lineup-console';
