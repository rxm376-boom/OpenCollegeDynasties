'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  DEFAULT_KEYS,
  keyName,
  rebind,
  type KeyAction,
  type KeyMap,
} from '../../../lib/dynasty/live/pad-input';
import { RowAction } from '../dense-table';
import { Tabs } from '../tabs';
import { Toggle } from '../ui';
import type { Devices } from './devices';
import { PauseSettingsPanel } from './pause-menu';

const devices = [
  ['keyboard', 'Keyboard'],
  ['gamepad', 'Gamepad'],
  ['touch', 'Touch'],
] as const;
type Device = (typeof devices)[number][0];
type Bindings = readonly (readonly [action: string, input: string])[];

function PauseControls({
  bindings,
  keyboard,
  preferences,
}: {
  bindings: Record<Device, Bindings>;
  keyboard?: { rows: ReactNode; reset: () => void; cancel: () => void };
  preferences?: ReactNode;
}) {
  const [device, setDevice] = useState<Device>('keyboard');
  const editing = device === 'keyboard' ? keyboard : undefined;
  return (
    <PauseSettingsPanel
      title="Controls"
      actions={editing && <button onClick={editing.reset}>Default Keys</button>}
    >
      {preferences}
      <Tabs
        items={devices}
        value={device}
        onChange={(next) => {
          keyboard?.cancel();
          setDevice(next);
        }}
        label="Input Device"
        level={2}
      />
      <div className="table-wrap dense-table">
        {/* fixed order: actions appear in the order of the controls layout */}
        <table>
          <thead>
            <tr>
              <th>Action</th>
              <th>{device === 'keyboard' ? 'Key' : device === 'gamepad' ? 'Gamepad' : 'Touch'}</th>
              {editing && <th>Change</th>}
            </tr>
          </thead>
          <tbody>
            {editing?.rows ??
              bindings[device].map(([action, input]) => (
                <tr key={action}>
                  <td>{action}</td>
                  <td>{input}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </PauseSettingsPanel>
  );
}

export function FootballControlsSettings({ online }: { online: boolean }) {
  const rows = [
    ['Move / Sprint', 'WASD or arrows / Shift', 'Left stick / RT', 'Left stick / drag farther'],
    ['Snap / Tackle', 'Space', 'A', 'Snap / Tackle'],
    [
      'Throw to a Receiver',
      '1–5 or click the receiver',
      'Receiver icon button',
      'Tap the receiver or their number',
    ],
    ['Catch', 'E', 'Y', 'Catch'],
    ['Switch Player', 'Q', 'B on defense', 'Tap a player'],
    ['Throw Away', 'T', 'LB', 'Throw Away'],
    [online ? 'Game Menu' : 'Pause', 'Esc', 'Menu / Options', 'Top-left button'],
  ] as const;
  return (
    <PauseControls
      bindings={{
        keyboard: rows.map(([action, key]) => [action, key]),
        gamepad: rows.map(([action, , pad]) => [action, pad]),
        touch: rows.map(([action, , , touch]) => [action, touch]),
      }}
    />
  );
}

const basketballRows = [
  ['Move', 'Left stick', 'Left stick'],
  ['Shoot / Steal', 'X / Square', 'Shoot / Steal'],
  ['Pass / Switch Player', 'A / Cross', 'Pass / Switch'],
  ['Lob / Jump to Block', 'Y / Triangle', 'Lob / Block'],
  ['Set a Screen / Double Team', 'RB / R1', 'Pick / Double'],
  ['Protect / Defensive Stance', 'LT / L2', 'Protect / Defend'],
  ['Pause / Game Menu', 'Menu / Options', 'Top-left button'],
] as const;
const KEY_ROWS: [KeyAction, string][] = [
  ['moveUp', 'Move Up'],
  ['moveDown', 'Move Down'],
  ['moveLeft', 'Move Left'],
  ['moveRight', 'Move Right'],
  ['rt', 'Sprint'],
  ['lt', 'Stance'],
  ['west', 'Shoot / Steal'],
  ['south', 'Pass / Switch'],
  ['north', 'Lob / Jump'],
  ['east', 'Bounce / Charge'],
  ['rb', 'Screen / Double'],
  ['lb', 'Icon'],
  ['handsUp', 'Hands Up'],
  ['crossover', 'Crossover'],
  ['spin', 'Spin'],
  ['hesitation', 'Hesitation'],
  ['stepBack', 'Stepback'],
  ['behindBack', 'Behind the Back'],
  ['betweenLegs', 'Between the Legs'],
  ['sizeUp', 'Size-Up'],
  ['rsClick', 'Foul'],
  ['view', 'Timeout'],
  ['menu', 'Pause / Game Menu'],
  ['up', 'Set / Defense'],
  ['left', 'Pace / Coverage'],
  ['right', 'Go-To / Pressure'],
  ['down', 'Subs'],
];

export function BasketballControlsSettings({
  devices,
  keys,
  change,
  showGuide,
  setShowGuide,
}: {
  devices: Pick<Devices, 'listen'>;
  keys: KeyMap;
  change: (keys: KeyMap) => void;
  showGuide: boolean;
  setShowGuide: (show: boolean) => void;
}) {
  const [waiting, setWaiting] = useState<KeyAction | null>(null);
  useEffect(() => () => devices.listen(null), [devices]);

  const cancel = () => {
    devices.listen(null);
    setWaiting(null);
  };
  return (
    <div
      onKeyDownCapture={(event) => {
        if (!waiting || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }}
    >
      <PauseControls
        preferences={
          <Toggle label="On-Screen Controls" checked={showGuide} onChange={setShowGuide} />
        }
        bindings={{
          keyboard: [],
          gamepad: basketballRows.map(([action, pad]) => [action, pad]),
          touch: basketballRows.map(([action, , touch]) => [action, touch]),
        }}
        keyboard={{
          cancel,
          reset: () => {
            cancel();
            change(DEFAULT_KEYS);
          },
          rows: KEY_ROWS.map(([action, name]) => (
            <tr key={action} className={waiting === action ? 'picked' : undefined}>
              <td>{name}</td>
              <td>
                <kbd>{waiting === action ? '…' : keys[action].map(keyName).join(' ')}</kbd>
              </td>
              <td className="row-actions">
                <RowAction
                  label="Change"
                  mark="⌨"
                  onClick={() => {
                    setWaiting(action);
                    devices.listen((code) => {
                      setWaiting(null);
                      if (code !== 'Escape') change(rebind(keys, action, code));
                    });
                  }}
                />
              </td>
            </tr>
          )),
        }}
      />
    </div>
  );
}
