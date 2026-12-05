// The room's clock governs the Quick Play lobby before the live game protocol takes over.
export const QUICK_PICK_MS = 60_000;
export const QUICK_LOAD_MS = 90_000;
export const QUICK_COUNTDOWN_MS = 5_000;
export const QUICK_CONNECT_MS = 45_000;

export type QuickLobby = {
  pickUntil: number | null;
  loadUntil: number | null;
  startsAt: number | null;
  canceled: boolean;
};

export type QuickLobbyMessage = QuickLobby & { t: 'quick-lobby'; now: number };
