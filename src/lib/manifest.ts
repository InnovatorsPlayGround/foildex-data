// The list that comes with the card and price files: what there is, from when, and how to tell that a copy is whole.
// The daily update writes it (pipeline/daily.ts), every build carries the one its files came with, and a phone compares.
export interface Manifest {
  v: 1;
  /** When the American prices were renewed at their source. */
  prices: number;
  /** When the card list was made. Cards have the ids of that moment. */
  list: number;
  /** The day (see `dayNumber`) up to which the price histories go. They get the days since once a week. */
  history: number;
  /** Which network the looks are for: the first digits of its fingerprint. */
  net: string;
  cards: number;
  /** The commit that holds the files, so that all of them are from the same day. */
  commit?: string;
  files: Record<string, { size: number; sha: string }>;
}
/**
 * The day's market prices and nothing else, for the phone's checks while the app is closed (Market.java): products as
 * gaps from the one before, which row of the shop's it is, and US cents.
 */
export interface Market {
  v: 1;
  at: number;
  subs: string[];
  id: number[];
  sub: number[];
  mk: number[];
}
/** How each set looks to the scanner, by set: the first digits of the fingerprint of its part of the index. */
export type LookList = Record<string, string>;
/** File names can't hold a colon everywhere. */
export const fileName = (key: string) => key.replace(':', '-');
/** Fingerprints of sets are cut short: they only say whether to fetch, the whole index is checked at the end. */
export const SHORT = 12;
