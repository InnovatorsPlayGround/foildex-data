import type { Catalog } from '../../src/lib/catalog.ts';
import { packSeries, unpackSeries, type HistoryPack } from '../../src/lib/history.ts';
import type { Market } from '../../src/lib/manifest.ts';
import { dayNumber } from '../../src/lib/money.ts';
import { farFetched, type PricePack, type TcgRow } from '../../src/lib/prices.ts';

export interface MarketRow {
  idProduct: number;
  avg: number | null;
  low: number | null;
  trend: number | null;
  avg1: number | null;
  avg7: number | null;
  avg30: number | null;
  'low-holo'?: number | null;
  'trend-holo'?: number | null;
  'avg7-holo'?: number | null;
  'avg30-holo'?: number | null;
}
const cents = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.max(1, Math.round(v * 100)) : 0;
const gaps = (v: number[]) => v.map((x, i) => x - (i ? v[i - 1] : 0));

/** Cardmarket's price trend is nonsense now and then: €0.02 for a €300 card. Then the middle of its three numbers. */
export function steady(trend = 0, week = 0, month = 0): number {
  const all = [trend, week, month].filter((v) => v > 0).sort((x, y) => x - y),
    mid = all[all.length >> 1];
  if (!trend || all.length < 2) return trend;
  if (all.length === 2) return trend <= 0.02 && mid > 0.2 ? mid : trend;
  return trend > mid * 2.5 || trend < mid / 2.5 ? mid : trend;
}
/** Every product id the card list refers to. */
export function wanted(cat: Catalog): { tcg: Set<number>; cm: Set<number> } {
  const tcg = new Set<number>(),
    cm = new Set<number>(),
    c = cat.raw.cards;
  for (const v of c.vt) if (v) tcg.add(v);
  for (const v of c.vc) if (v) cm.add(v);
  return { tcg, cm };
}
/** Takes out asking prices that no sale in the set comes near. `euro` is what one is worth in dollars. */
export function dropFarFetched(cat: Catalog, rows: TcgRow[], guide: MarketRow[], euro: number): number {
  const us = new Map<number, number>(),
    eu = new Map<number, number>(),
    dearest = new Map<number, number>();
  for (let i = 0; i < cat.size; i++) {
    const c = cat.card(i);
    for (const p of c.prints) {
      if (p.tcg) us.set(p.tcg, c.set.i);
      if (p.cm) eu.set(p.cm, c.set.i);
    }
  }
  const sold = (s: number | undefined, v: number) =>
      s !== undefined && dearest.set(s, Math.max(dearest.get(s) ?? 0, v)),
    top = (s: number | undefined) => dearest.get(s ?? -1) ?? 0,
    trend = (g: MarketRow) => steady(g.trend ?? 0, g.avg7 ?? 0, g.avg30 ?? 0) || g.avg30 || g.avg7 || 0;
  for (const r of rows) sold(us.get(r.productId), r.marketPrice ?? 0);
  for (const g of guide) sold(eu.get(g.idProduct), trend(g) * euro);
  let n = 0;
  for (const r of rows)
    if (!r.marketPrice && farFetched(r.lowPrice ?? r.midPrice, top(us.get(r.productId)))) {
      r.lowPrice = r.midPrice = null;
      n++;
    }
  for (const g of guide)
    if (!trend(g) && farFetched((g.low ?? 0) * euro, top(eu.get(g.idProduct)))) {
      g.low = null;
      n++;
    }
  return n;
}
export function packPrices(
  day: string,
  rows: TcgRow[],
  guide: MarketRow[],
  cmDay: string,
  want: { tcg: Set<number>; cm: Set<number> },
): PricePack {
  const subs: string[] = [],
    seen = new Set<string>(),
    t = rows
      .filter((r) => want.tcg.has(r.productId) && (cents(r.marketPrice) || cents(r.lowPrice) || cents(r.midPrice)))
      .sort((a, b) => a.productId - b.productId || (a.subTypeName < b.subTypeName ? -1 : 1))
      .filter((r) => {
        const k = `${r.productId}:${r.subTypeName}`;
        return seen.has(k) ? false : !!seen.add(k);
      });
  const g = guide
    .filter(
      (r) =>
        want.cm.has(r.idProduct) &&
        (cents(r.trend) || cents(r.low) || cents(r.avg30) || cents(r['trend-holo']) || cents(r['low-holo'])),
    )
    .sort((a, b) => a.idProduct - b.idProduct);
  const sub = t.map((r) => {
    let i = subs.indexOf(r.subTypeName);
    if (i < 0) i = subs.push(r.subTypeName) - 1;
    return i;
  });
  return {
    v: 1,
    day,
    subs,
    tcg: {
      id: gaps(t.map((r) => r.productId)),
      sub,
      mk: t.map((r) => cents(r.marketPrice)),
      lo: t.map((r) => cents(r.lowPrice)),
      mi: t.map((r) => cents(r.midPrice)),
      hi: t.map((r) => cents(r.highPrice)),
    },
    cm: {
      day: cmDay,
      id: gaps(g.map((r) => r.idProduct)),
      tr: g.map((r) => cents(steady(r.trend ?? 0, r.avg7 ?? 0, r.avg30 ?? 0))),
      lo: g.map((r) => cents(r.low)),
      a7: g.map((r) => cents(r.avg7)),
      a30: g.map((r) => cents(r.avg30)),
      htr: g.map((r) => cents(steady(r['trend-holo'] ?? 0, r['avg7-holo'] ?? 0, r['avg30-holo'] ?? 0))),
      hlo: g.map((r) => cents(r['low-holo'])),
      ha7: g.map((r) => cents(r['avg7-holo'])),
      ha30: g.map((r) => cents(r['avg30-holo'])),
    },
  };
}

// ---- History: one small file per set ----
/** Which days to keep: every day for a month, every third day for a third of a year, weekly before that. */
export function keepDay(day: number, today: number): boolean {
  const age = today - day;
  return age <= 31 || (age <= 124 && day % 3 === 0) || day % 7 === 0;
}
/** Series follow their cards: takes those of `products` out of all files, and drops what else was in a set's own file. */
export function regroup(packs: Map<string, HistoryPack>, sets: Map<string, Set<number>>): Map<string, HistoryPack> {
  const at = new Map<number, string[]>(),
    product = (k: string) => Number(k.slice(0, k.indexOf(':')));
  for (const [name, p] of packs)
    for (const id of new Set(Object.keys(p.s).map(product))) {
      const l = at.get(id);
      if (l) l.push(name);
      else at.set(id, [name]);
    }
  const out = new Map<string, HistoryPack>();
  for (const [name, products] of sets) {
    const own = packs.get(name),
      strays = new Map<string, Set<number>>();
    for (const id of products) {
      const from = at.get(id);
      if (from && !from.includes(name)) strays.set(from[0], (strays.get(from[0]) ?? new Set()).add(id));
    }
    const mine = own && {
      ...own,
      s: Object.fromEntries(Object.entries(own.s).filter(([k]) => products.has(product(k)))),
    };
    if (!strays.size) {
      if (mine) out.set(name, mine);
      continue;
    }
    const add = new Map<number, DayRows>();
    for (const [from, ids] of strays) {
      const p = packs.get(from)!;
      for (const k in p.s)
        if (ids.has(product(k)))
          unpackSeries(p.s[k]).forEach((v, i) => {
            const d = p.from + p.days[i];
            if (v) add.set(d, (add.get(d) ?? new Map<string, number>()).set(k, v));
          });
    }
    out.set(
      name,
      mergeHistory(mine ?? null, add, Math.max(...[...packs.values()].map((p) => p.from + p.days.at(-1)!))),
    );
  }
  return out;
}
/** The shop's price rows, in the order printings are offered. */
const ORDER = [
  'Normal',
  'Holofoil',
  'Unlimited',
  'Unlimited Holofoil',
  '1st Edition',
  '1st Edition Normal',
  '1st Edition Holofoil',
  'Reverse Holofoil',
];
/** Normal and holo are two cards, and the reverse is another. Unlimited and 1st Edition are the same but for a stamp. */
const family = (sub: string) => (/^Reverse/.test(sub) ? sub : /Holofoil$/.test(sub) ? 'holo' : 'normal');
/**
 * Which price rows every listing has, by product. The shop's list only has a row while somebody sells that printing, so
 * today's are joined by those of the past year. The shop also corrects itself: a row of another kind counts only when
 * there is none today.
 */
export function rowsKnown(
  rows: TcgRow[],
  past: Iterable<HistoryPack>,
  prices: PricePack | null,
  today: number,
): Map<number, string[]> {
  const now = new Map<number, Set<string>>(),
    before = new Map<number, Map<string, number>>(),
    note = (id: number, sub: string, day: number) => {
      const m = before.get(id) ?? new Map<string, number>();
      before.set(id, m.set(sub, Math.max(day, m.get(sub) ?? 0)));
    };
  for (const r of rows) now.set(r.productId, (now.get(r.productId) ?? new Set()).add(r.subTypeName));
  for (const p of past)
    for (const k in p.s) {
      const at = k.indexOf(':'),
        v = unpackSeries(p.s[k]);
      let last = v.length - 1;
      while (last >= 0 && !v[last]) last--;
      if (last >= 0) note(Number(k.slice(0, at)), k.slice(at + 1), p.from + p.days[last]);
    }
  if (prices) {
    let id = 0;
    prices.tcg.id.forEach((gap, i) => note((id += gap), prices.subs[prices.tcg.sub[i]], dayNumber(prices.day)));
  }
  const out = new Map<number, string[]>();
  for (const id of new Set([...now.keys(), ...before.keys()])) {
    const have = now.get(id) ?? new Set<string>(),
      old = [...(before.get(id) ?? [])].filter(([s]) => ORDER.includes(s)),
      latest = Math.max(0, ...old.map(([, d]) => d)),
      all = new Set(have);
    for (const [s, d] of old)
      if (have.size ? today - d <= 365 && [...have].some((h) => family(h) === family(s)) : latest - d <= 31) all.add(s);
    out.set(
      id,
      [...all].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)),
    );
  }
  return out;
}
/** Market price in cents per `${product}:${sub}`, for one day. */
export type DayRows = Map<string, number>;
export const dayRows = (rows: TcgRow[]): DayRows =>
  new Map(
    rows.flatMap((r) => {
      const v = cents(r.marketPrice);
      return v ? [[`${r.productId}:${r.subTypeName}`, v] as const] : [];
    }),
  );
/** The same from the file the update wrote on an earlier day. */
export function unpackDay(m: Market): DayRows {
  const out: DayRows = new Map();
  let id = 0;
  m.id.forEach((gap, i) => {
    id += gap;
    if (m.mk[i]) out.set(`${id}:${m.subs[m.sub[i]]}`, m.mk[i]);
  });
  return out;
}
export function mergeHistory(old: HistoryPack | null, add: Map<number, DayRows>, today: number): HistoryPack {
  const days = new Map<number, DayRows>();
  old?.days.forEach((d) => days.set(old.from + d, new Map()));
  for (const k in old?.s)
    unpackSeries(old!.s[k]).forEach((v, i) => {
      if (v) days.get(old!.from + old!.days[i])!.set(k, v);
    });
  for (const [d, m] of add) {
    const have = days.get(d);
    if (have) for (const [k, v] of m) have.set(k, v);
    else if (m.size) days.set(d, new Map(m));
  }
  const list = [...days.keys()].filter((d) => keepDay(d, today)).sort((a, b) => a - b),
    from = list[0] ?? today,
    keys = new Set<string>();
  for (const d of list) for (const k of days.get(d)!.keys()) keys.add(k);
  return {
    from,
    days: list.map((d) => d - from),
    s: Object.fromEntries([...keys].sort().map((k) => [k, packSeries(list.map((d) => days.get(d)!.get(k) ?? 0))])),
  };
}
/** Splits one day's prices into the sets they belong to. */
export function bySet(cat: Catalog, day: DayRows): Map<string, DayRows> {
  const out = new Map<string, DayRows>();
  for (const [k, v] of day) {
    const file = cat.byProduct(Number(k.slice(0, k.indexOf(':'))))?.set.file;
    if (!file) continue;
    let m = out.get(file);
    if (!m) out.set(file, (m = new Map()));
    m.set(k, v);
  }
  return out;
}
