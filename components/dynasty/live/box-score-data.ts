import type { ReactNode } from 'react';

export type StatValue = number | string | { text: string; sort: number };

export type BoxScoreTeam = {
  school: string;
  score: number;
  byPeriod: readonly (number | null)[];
};

export type BoxScorePlayer = {
  id: string;
  name: string;
  school: string;
  number?: number;
  position?: string;
  overall?: number;
  portrait?: ReactNode;
  values: Record<string, StatValue>;
};

export type BoxScoreCategory = {
  id: string;
  label: string;
  columns: readonly { key: string; label: string; title?: string; wide?: boolean }[];
  rows: readonly BoxScorePlayer[];
};

export type BoxScoreData = {
  teams: readonly [BoxScoreTeam, BoxScoreTeam];
  periods: readonly string[];
  comparison: readonly { label: string; away: StatValue; home: StatValue }[];
  categories: readonly BoxScoreCategory[];
};
