declare const __CFB_EXTERNAL_GAME__: { url: string; label: string } | null;

/** Optional host-owned menu link; no private service is contacted by default. */
export const externalGame =
  typeof __CFB_EXTERNAL_GAME__ === 'undefined' ? null : __CFB_EXTERNAL_GAME__;
