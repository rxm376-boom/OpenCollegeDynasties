export const RENDER_DEFAULTS = {
  samples: 4,
  renderScale: 100,
  depthOfField: false,
  replayTrails: false,
  arena: true,
  seats: true,
  crowd: true,
  models: true,
  pose: true,
  audio: true,
  holdShot: false,
};

export type RenderSettings = typeof RENDER_DEFAULTS;
