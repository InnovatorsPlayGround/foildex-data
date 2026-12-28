import type { Prefer } from './prices.ts';

export type Condition = 'NM' | 'LP' | 'MP' | 'HP' | 'DMG';
export const CONDITIONS: Record<Condition, string> = {
  NM: 'Near Mint',
  LP: 'Lightly Played',
  MP: 'Moderately Played',
  HP: 'Heavily Played',
  DMG: 'Damaged',
};
export const GRADERS = ['PSA', 'BGS', 'CGC', 'SGC', 'TAG', 'ACE', 'Other'] as const;
export interface Grade {
  by: string;
  score: string;
  cert?: string;
}
export interface Amount {
  amount: number;
  cur: string;
  on: string;
}

/** One line in the collection: some number of identical copies. */
export interface Copy {
  id: string;
  card: string;
  print: string;
  qty: number;
  cond: Condition;
  box: string;
  added: string;
  grade?: Grade;
  paid?: { amount: number; cur: string };
  from?: string;
  note?: string;
  value?: Amount;
  photos?: string[];
}
export interface Box {
  id: string;
  name: string;
}
export interface Sale {
  id: string;
  card: string;
  print: string;
  cond: Condition;
  grade?: Grade;
  qty: number;
  got: number;
  fees: number;
  paid?: number;
  cur: string;
  on: string;
  where?: string;
}
export interface Watch {
  id: string;
  card: string;
  print: string;
  above?: number;
  below?: number;
  cur: string;
  added: string;
  was?: number;
  /** The day the person was told, until the price goes back. */ hit?: string;
}
/** What everything was worth on one day, in US dollars. */
export interface DayTotal {
  id: string;
  value: number;
  paid: number;
  cards: number;
}
/** A card being looked for. */
export interface Want {
  id: string;
  card: string;
  print: string;
  added: string;
  /** Part of the sample collection, so it goes when that does. */ sample?: boolean;
}
export interface Scan {
  card: string;
  print: string;
  at: number;
}

export interface Settings {
  currency: string;
  prefer: Prefer;
  theme: 'system' | 'light' | 'dark';
  cond: Record<Condition, number>;
  sound: boolean;
  buzz: boolean;
  hide: boolean;
  tradeRate: number;
  region: 'au' | 'us' | 'uk' | 'ca' | 'de';
  box: string;
  notify: boolean;
  rate: Record<string, number>;
  saveScans: boolean;
  /** Sort mode: what goes on the pile to keep. */
  sort: {
    /** The least a card must be worth, and the currency that was set in. */ min: number;
    cur: string;
    wanted: boolean;
    dex: boolean;
    voice: boolean;
  };
  trainer: {
    name: string;
    /** The colour of the picture's shell. */ shell: string;
    /** Whether the picture says what the cards are worth. */ worth: boolean;
    /** Cards by place, once the owner has chosen any. Empty: the six dearest. */ team: string[];
  };
}
export const DEFAULTS: Settings = {
  currency: 'AUD',
  prefer: 'tcgplayer',
  theme: 'system',
  cond: { NM: 100, LP: 85, MP: 65, HP: 45, DMG: 30 },
  sound: false,
  buzz: true,
  hide: false,
  tradeRate: 100,
  region: 'au',
  box: 'main',
  notify: true,
  rate: {},
  saveScans: true,
  sort: { min: 2, cur: 'AUD', wanted: true, dex: false, voice: true },
  trainer: { name: '', shell: 'red', worth: false, team: [] },
};
export const uid = () =>
  (
    crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  )
    .replace(/-/g, '')
    .slice(0, 16);
export const gradeText = (g: Grade) => `${g.by} ${g.score}`;
