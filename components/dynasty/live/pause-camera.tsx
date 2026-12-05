'use client';
import { useEffect, useState, type ReactNode } from 'react';
import {
  DEFAULT_CAMERA,
  PRESETS,
  type CameraSettings as FootballCamera,
  type CameraUnit,
  type Preset,
} from '../../../lib/dynasty/live/football-camera';
import {
  CAMERAS,
  CAMERA_NAMES,
  defaultSettings,
  type CameraId,
  type CameraSettings as BasketballCamera,
} from '../../../lib/dynasty/live/hoops-camera';
import { Field, Pips, Select, Stepper, Toggle } from '../ui';

const PRESET_NAME: Record<Preset, string> = {
  standard: 'Standard',
  zoom: 'Zoom',
  wide: 'Wide',
  sideline: 'Sideline',
  'all-22': 'All-22',
};
const UNITS = { offense: 'Offense', defense: 'Defense', kicking: 'Kicking' } as const;

function CameraRows({ children, reset }: { children: ReactNode; reset: () => void }) {
  return (
    <div className="camera-options">
      {children}
      <button type="button" className="small" onClick={reset}>
        Reset to Default
      </button>
    </div>
  );
}

export function FootballCameraSettings({
  settings,
  change,
  unit,
  preview,
}: {
  settings: FootballCamera;
  change: (settings: FootballCamera) => void;
  unit: CameraUnit;
  preview: (unit: CameraUnit | null) => void;
}) {
  const [profile, setProfile] = useState(unit);
  useEffect(() => {
    preview(profile);
    return () => preview(null);
  }, [profile, preview]);
  const pick = settings[profile];
  const set = (value: Partial<typeof pick>) =>
    change({ ...settings, [profile]: { ...pick, ...value } });
  return (
    <CameraRows
      reset={() =>
        change({ ...settings, [profile]: DEFAULT_CAMERA[profile], shake: DEFAULT_CAMERA.shake })
      }
    >
      <Field label="Profile">
        <Select
          aria-label="Profile"
          value={profile}
          onChange={(e) => setProfile(e.target.value as CameraUnit)}
        >
          {Object.entries(UNITS).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Camera View">
        <Select
          data-autofocus
          aria-label="Camera View"
          value={pick.preset}
          onChange={(e) => set({ preset: e.target.value as Preset })}
        >
          {PRESETS.map((preset) => (
            <option key={preset} value={preset}>
              {PRESET_NAME[preset]}
            </option>
          ))}
        </Select>
      </Field>
      <CameraLevel label="Height" value={pick.height} change={(height) => set({ height })} />
      <CameraLevel
        label="Distance"
        value={pick.distance}
        change={(distance) => set({ distance })}
      />
      <Toggle
        label="Camera Shake"
        checked={settings.shake}
        onChange={(shake) => change({ ...settings, shake })}
      />
    </CameraRows>
  );
}

export function BasketballCameraSettings({
  settings,
  change,
  preview,
}: {
  settings: BasketballCamera;
  change: (settings: BasketballCamera) => void;
  preview: (active: boolean) => void;
}) {
  useEffect(() => {
    preview(true);
    return () => preview(false);
  }, [preview]);
  const set = (value: Partial<BasketballCamera>) => change({ ...settings, ...value });
  return (
    <CameraRows reset={() => change(defaultSettings(settings.camera))}>
      <Field label="Camera View">
        <Select
          data-autofocus
          aria-label="Camera View"
          value={settings.camera}
          onChange={(e) =>
            change({
              ...defaultSettings(e.target.value as CameraId),
              zoom: settings.zoom,
              height: settings.height,
            })
          }
        >
          {CAMERAS.map((camera) => (
            <option key={camera} value={camera}>
              {CAMERA_NAMES[camera]}
            </option>
          ))}
        </Select>
      </Field>
      <CameraLevel label="Zoom" value={settings.zoom + 1} change={(v) => set({ zoom: v - 1 })} />
      <CameraLevel
        label="Height"
        value={settings.height + 1}
        change={(v) => set({ height: v - 1 })}
      />
      <Toggle
        label="Key Zoom"
        checked={settings.keyZoom}
        onChange={(keyZoom) => set({ keyZoom })}
      />
      <Toggle
        label="Reverse Angle"
        checked={settings.reverse}
        onChange={(reverse) => set({ reverse })}
      />
      <Toggle
        label="Auto Flip"
        checked={settings.autoFlip}
        onChange={(autoFlip) => set({ autoFlip })}
      />
      <Toggle
        label="Fixed Height"
        checked={settings.fixedHeight}
        onChange={(fixedHeight) => set({ fixedHeight })}
      />
      <Field label="Flip Style">
        <Select
          aria-label="Flip Style"
          value={settings.flipStyle}
          onChange={(e) => set({ flipStyle: e.target.value === 'cut' ? 'cut' : 'spin' })}
        >
          <option value="spin">Spin</option>
          <option value="cut">Cut</option>
        </Select>
      </Field>
    </CameraRows>
  );
}

function CameraLevel({
  label,
  value,
  change,
}: {
  label: string;
  value: number;
  change: (value: number) => void;
}) {
  return (
    <Field label={label} group>
      <Stepper
        label={label}
        value={value}
        min={1}
        max={5}
        text={<Pips value={value} max={5} />}
        onChange={change}
      />
    </Field>
  );
}
