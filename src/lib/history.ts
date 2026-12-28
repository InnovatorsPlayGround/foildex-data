import type { Card } from './catalog.ts';
import { dayNumber } from './money.ts';
import { best, type Prices } from './prices.ts';
import { subTypes } from './kinds.ts';
import type { Copy, DayTotal } from './types.ts';
import { priceOf, printOf, ratesOf, type Context } from './value.ts';

/** One set's price history: sample days, then each product and printing's prices, packed by packSeries. */
export interface HistoryPack {
  from: number;
  days: number[];
  s: Record<string, string>;
}
/**
 * Prices in cents as changes from one sample day to the next: "+215-19b+3" is 215, 196, 196, 196, 199.
 * A letter counts unchanged days (a = 1), or z and a number for more than 25. 0 means no price that day.
 */
export function packSeries(v: number[]): string {
  let out = '',
    still = 0,
    was = 0;
  const rest = () => {
    if (still) out += still < 26 ? String.fromCharCode(96 + still) : `z${still}`;
    still = 0;
  };
  for (const x of v) {
    if (x === was) still++;
    else {
      rest();
      out += (x > was ? '+' : '') + (x - was);
      was = x;
    }
  }
  rest();
  return out;
}
export function unpackSeries(s: string): number[] {
  const out: number[] = [];
  let v = 0;
  for (const [, step, letter, count] of s.matchAll(/([+-]\d+)|([a-y])|z(\d+)/g))
    if (step) out.push((v += Number(step)));
    else for (let n = letter ? letter.charCodeAt(0) - 96 : Number(count); n > 0; n--) out.push(v);
  return out;
}
export interface Point {
  day: number;
  v: number;
}
/** What this phone has seen since: `${product}:${sub}` to [day, cents] pairs. */
export type Trail = Record<string, [number, number][]>;

export const RANGES = { '7D': 7, '30D': 30, '90D': 90, '1Y': 365, All: 0 } as const;
export type Range = keyof typeof RANGES;

export class History {
  private packs = new Map<string, HistoryPack | null>();
  private wait = new Map<string, Promise<void>>();
  version = 0;
  private load: (key: string) => Promise<HistoryPack | null>;
  trail: Trail;
  constructor(load: (key: string) => Promise<HistoryPack | null>, trail: Trail = {}) {
    this.load = load;
    this.trail = trail;
  }
  has(set: string) {
    return this.packs.has(set);
  }
  /** A longer history of a set has come. */
  put(set: string, pack: HistoryPack) {
    this.packs.set(set, pack);
    this.version++;
  }
  need(sets: Iterable<string>): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const s of new Set(sets))
      if (!this.packs.has(s)) {
        let j = this.wait.get(s);
        if (!j)
          this.wait.set(
            s,
            (j = this.load(s)
              .catch(() => null)
              .then((p) => {
                this.packs.set(s, p);
                this.version++;
              })),
          );
        jobs.push(j);
      }
    return Promise.all(jobs).then(() => undefined);
  }
  /** Daily prices in US dollars, oldest first, ending with today's quote. */
  usd(card: Card, kind: string, prices: Prices): Point[] {
    const print = printOf(card, kind),
      q = prices.quotes(card, print).tcg;
    if (!print.tcg || !q) return [];
    const key = `${print.tcg}:${q.sub ?? subTypes(kind)[0]}`,
      out = new Map<number, number>(),
      pack = this.packs.get(card.set.file);
    if (pack?.s[key])
      unpackSeries(pack.s[key]).forEach((v, i) => {
        if (v) out.set(pack.from + pack.days[i], v / 100);
      });
    for (const [d, v] of this.trail[key] ?? []) out.set(d, v / 100);
    const now = best(q);
    if (now && prices.day) out.set(dayNumber(prices.day), now.amount);
    return [...out].map(([day, v]) => ({ day: day + prices.ahead, v })).sort((a, b) => a.day - b.day);
  }
  series(card: Card, kind: string, x: Context): Point[] {
    const r = ratesOf(x).usd[x.settings.currency] ?? 1;
    return this.usd(card, kind, x.prices).map((p) => ({ day: p.day, v: p.v * r }));
  }
}

export function clip(s: Point[], range: Range): Point[] {
  const n = RANGES[range];
  if (!n || !s.length) return s;
  const from = s[s.length - 1].day - n,
    i = s.findIndex((p) => p.day >= from);
  // Keep the last point before the window so a sparse series still starts at the right level.
  return i > 0 && s[i].day > from ? [{ day: from, v: s[i - 1].v }, ...s.slice(i)] : s.slice(Math.max(0, i));
}
export function change(s: Point[]): { abs: number; pct: number } | null {
  if (s.length < 2) return null;
  const a = s[0].v,
    b = s[s.length - 1].v;
  return { abs: b - a, pct: a ? b / a - 1 : 0 };
}
export const at = (s: Point[], day: number): number | null => {
  let v: number | null = null;
  for (const p of s) {
    if (p.day > day) break;
    v = p.v;
  }
  return v ?? s[0]?.v ?? null;
};

/**
 * What the cards owned today were worth on each past day. It measures the market, not
 * your shopping: buying a card never shows up as a "gain".
 */
export function portfolio(
  copies: readonly Pick<Copy, 'card' | 'print' | 'cond' | 'qty' | 'grade' | 'value'>[],
  h: History,
  x: Context,
  range: Range,
): Point[] {
  const lines: { s: Point[]; k: number }[] = [];
  let flat = 0;
  const days = new Set<number>(),
    r = ratesOf(x).usd;
  for (const c of copies) {
    const card = x.catalog.find(c.card);
    if (!card) continue;
    if (c.value) {
      flat += (c.value.amount / (r[c.value.cur] ?? 1)) * (r[x.settings.currency] ?? 1) * c.qty;
      continue;
    }
    const s = clip(h.series(card, c.print, x), range),
      k = c.qty * (c.grade ? 1 : x.settings.cond[c.cond] / 100);
    if (s.length) {
      lines.push({ s, k });
      for (const p of s) days.add(p.day);
    }
  }
  const order = [...days].sort((a, b) => a - b),
    total = new Float64Array(order.length).fill(flat);
  for (const { s, k } of lines) {
    let j = 0;
    order.forEach((d, i) => {
      while (j + 1 < s.length && s[j + 1].day <= d) j++;
      total[i] += s[j].v * k;
    });
  }
  return order.map((day, i) => ({ day, v: total[i] }));
}

/** The value over time: from price history, or where there is none yet from what the phone wrote down each day. */
export function valueLine(copies: Copy[], h: History, days: DayTotal[], x: Context, range: Range): Point[] {
  const s = portfolio(copies, h, x, range);
  if (s.length > 2) return s;
  const r = ratesOf(x).usd[x.settings.currency] ?? 1,
    n = RANGES[range],
    d = days.map((k) => ({ day: dayNumber(k.id), v: k.value * r }));
  return n && d.length ? d.filter((p) => p.day >= d[d.length - 1].day - n) : d;
}

export interface Mover {
  card: Card;
  print: string;
  qty: number;
  now: number;
  abs: number;
  pct: number;
  s: Point[];
}
/** Cards whose price moved most, biggest change in what you own first. */
export function movers(copies: Copy[], h: History, x: Context, range: Range): Mover[] {
  const lines = new Map<string, Copy[]>();
  for (const c of copies)
    if (!c.value) {
      const id = `${c.card}|${c.print}`;
      lines.set(id, [...(lines.get(id) ?? []), c]);
    }
  const out: Mover[] = [];
  for (const same of lines.values()) {
    const card = x.catalog.find(same[0].card);
    // One mistyped sale is not a crash.
    if (!card || priceOf(card, same[0].print, x)?.doubt) continue;
    const s = clip(h.series(card, same[0].print, x), range),
      c = change(s);
    if (!c || Math.abs(c.pct) < 0.005) continue;
    const qty = same.reduce((n, k) => n + k.qty, 0);
    out.push({ card, print: same[0].print, qty, now: s[s.length - 1].v, abs: c.abs * qty, pct: c.pct, s });
  }
  return out.sort((a, b) => Math.abs(b.abs) - Math.abs(a.abs));
}
