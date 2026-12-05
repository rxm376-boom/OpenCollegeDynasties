'use client';

import { useEffect, useState } from 'react';
import { Field, Segmented, Toggle } from '../ui';
import { PauseSettingsPanel } from './pause-menu';
import {
  DEFAULT_GRAPHICS,
  GraphicsController,
  readGraphics,
  type GraphicsPreferences,
  type GraphicsQuality,
} from './graphics-quality';

export function useGraphics(sport: 'football' | 'basketball') {
  const [controller] = useState(() => new GraphicsController());
  const [value, setValue] = useState(DEFAULT_GRAPHICS);
  const key = `cfb.live.graphics.${sport}`;

  useEffect(() => {
    try {
      const saved = readGraphics(JSON.parse(localStorage.getItem(key) ?? 'null'));
      controller.configure(saved);
      setValue(saved);
    } catch {
      // The default remains available without browser storage.
    }
  }, [key, controller]);

  const change = (settings: GraphicsPreferences) => {
    controller.configure(settings);
    setValue(settings);
    try {
      localStorage.setItem(key, JSON.stringify(settings));
    } catch {
      // Keep the choice for this game.
    }
  };
  return { controller, value, change };
}

const qualityHelp: Record<GraphicsQuality, string> = {
  auto: 'Adjusts graphics during play to keep the game smooth.',
  performance: 'A softer picture for smoother play on slower devices.',
  balanced: 'A sharper picture with less work for your device.',
  high: 'The sharpest picture available on this device.',
};

export function GraphicsSettings({
  value,
  change,
  showFps,
  setShowFps,
}: {
  value: GraphicsPreferences;
  change: (value: GraphicsPreferences) => void;
  showFps: boolean;
  setShowFps: (on: boolean) => void;
}) {
  return (
    <PauseSettingsPanel title="Graphics">
      <Field label="Graphics Quality" hint={qualityHelp[value.quality]} group>
        <Segmented
          label="Graphics Quality"
          value={value.quality}
          onChange={(quality) => change({ ...value, quality })}
          options={[
            ['auto', 'Automatic'],
            ['performance', 'Performance'],
            ['balanced', 'Balanced'],
            ['high', 'High'],
          ]}
        />
      </Field>
      <Field
        label="Frame Rate Limit"
        hint="Choose 30 FPS to reduce GPU load and battery use."
        group
      >
        <Segmented
          label="Frame Rate Limit"
          value={value.frameLimit === 30 ? '30' : '60'}
          onChange={(limit) => change({ ...value, frameLimit: limit === '30' ? 30 : 60 })}
          options={[
            ['60', '60 FPS'],
            ['30', '30 FPS'],
          ]}
        />
      </Field>
      <Toggle label="Show FPS" checked={showFps} onChange={setShowFps} />
    </PauseSettingsPanel>
  );
}
