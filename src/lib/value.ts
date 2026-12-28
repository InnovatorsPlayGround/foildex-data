import type { Card, Catalog, Print } from './catalog.ts';
import { convert, type Rates } from './money.ts';
import { price, type Priced, type Prices } from './prices.ts';
import type { Condition, Copy, Settings } from './types.ts';

export interface Context {
  catalog: Catalog;
  prices: Prices;
  settings: Settings;
}
/** FX with the owner's own corrections laid over the published rates. */
export const ratesOf = (x: Context): Rates => ({
  on: x.prices.rates.on,
  usd: { ...x.prices.rates.usd, ...x.settings.rate },
});

export function printOf(card: Card, kind: string): Print {
  return (
    card.prints.find((p) => p.kind === kind) ?? card.prints[0] ?? { kind: 'normal', label: 'Normal', tcg: 0, cm: 0 }
  );
}
export function priceOf(card: Card, kind: string, x: Context): Priced | null {
  return price(x.prices.quotes(card, printOf(card, kind)), x.settings.prefer, x.settings.currency, ratesOf(x));
}

/** What one copy of something is worth in the condition it is in, or nothing if there is no price for it. */
export function eachOf(k: { card: string; print: string; cond: Condition }, x: Context): number | null {
  const card = x.catalog.find(k.card),
    p = card && priceOf(card, k.print, x);
  return p ? (p.amount * x.settings.cond[k.cond]) / 100 : null;
}
/** What some cards are worth together. Those without a price count for nothing. */
export const sumOf = (l: readonly { card: string; print: string; cond: Condition; qty: number }[], x: Context) =>
  l.reduce((s, k) => s + (eachOf(k, x) ?? 0) * k.qty, 0);

/** The price that represents a card in lists, where no printing has been chosen: its first priced printing. */
export function headline(card: Card, x: Context): { print: Print; priced: Priced } | null {
  for (const print of card.prints) {
    const priced = priceOf(card, print.kind, x);
    if (priced) return { print, priced };
  }
  return null;
}

export type Basis = 'yours' | 'market' | 'condition' | 'raw' | 'none';
export interface Worth {
  each: number | null;
  total: number;
  basis: Basis;
  paid: number | null;
  priced?: Priced;
}
export function worth(copy: Copy, x: Context): Worth {
  const r = ratesOf(x),
    cur = x.settings.currency,
    card = x.catalog.find(copy.card);
  const paid = copy.paid ? convert(copy.paid.amount, copy.paid.cur, cur, r) : null;
  if (copy.value) {
    const each = convert(copy.value.amount, copy.value.cur, cur, r);
    return { each, total: each * copy.qty, basis: 'yours', paid };
  }
  const p = card && priceOf(card, copy.print, x);
  if (!p) return { each: null, total: 0, basis: 'none', paid };
  // A slab is worth more than the raw card, but there is no free feed of slab sales: show the raw price and say so.
  const each = copy.grade ? p.amount : (p.amount * x.settings.cond[copy.cond]) / 100;
  return {
    each,
    total: each * copy.qty,
    basis: copy.grade ? 'raw' : copy.cond === 'NM' ? 'market' : 'condition',
    paid,
    priced: p,
  };
}

export interface Totals {
  value: number;
  paid: number;
  gain: number;
  gainPct: number;
  cards: number;
  lines: number;
  unpriced: number;
  costed: number;
}
export function totals(copies: Iterable<Copy>, x: Context): Totals {
  const t: Totals = { value: 0, paid: 0, gain: 0, gainPct: 0, cards: 0, lines: 0, unpriced: 0, costed: 0 };
  let base = 0;
  for (const k of copies) {
    const w = worth(k, x);
    t.cards += k.qty;
    t.lines++;
    t.value += w.total;
    if (w.each === null) t.unpriced += k.qty;
    // Gain only counts cards that have both a price paid and a value, so it is never flattered by missing data.
    if (w.paid !== null) {
      t.paid += w.paid * k.qty;
      if (w.each !== null) {
        t.gain += w.total - w.paid * k.qty;
        base += w.paid * k.qty;
        t.costed += k.qty;
      }
    }
  }
  t.gainPct = base ? t.gain / base : 0;
  return t;
}
