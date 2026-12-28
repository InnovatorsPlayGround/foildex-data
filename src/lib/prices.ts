import type { Card, Print } from './catalog.ts';
import { isSpecial, parseKind, subTypes } from './kinds.ts';
import { convert, type Rates } from './money.ts';

/** Column-packed prices for every product, in cents; 0 means "no price". Ids are stored as gaps. */
export interface PricePack {
  v: number;
  day: string;
  /** When the American prices were renewed, to the millisecond. */
  at?: number;
  subs: string[];
  /** Exchange rates, only in the file a build carries. The daily one has none: their source may not be passed on. */
  rates?: Rates;
  tcg: Record<'id' | 'sub' | 'mk' | 'lo' | 'mi' | 'hi', number[]>;
  cm: Record<'id' | 'tr' | 'lo' | 'a7' | 'a30' | 'htr' | 'hlo' | 'ha7' | 'ha30', number[]> & { day: string };
}
export interface Quote {
  src: Source;
  cur: string;
  market: number | null;
  low: number | null;
  mid: number | null;
  high: number | null;
  week?: number | null;
  month?: number | null;
  on: string;
  sub?: string;
}
export interface Quotes {
  tcg?: Quote;
  cm?: Quote;
}
export type Source = 'tcgplayer' | 'cardmarket';
export type Prefer = Source | 'average';
export const SOURCE: Record<Source, string> = { tcgplayer: 'TCGplayer', cardmarket: 'Cardmarket' };

/** One group of TCGplayer rows as TCGCSV serves them. */
export interface TcgRow {
  productId: number;
  subTypeName: string;
  marketPrice: number | null;
  lowPrice: number | null;
  midPrice: number | null;
  highPrice: number | null;
}
export interface LiveGroup {
  group: number;
  on: string;
  at: number;
  rows: [number, string, number | null, number | null, number | null, number | null][];
}

const c = (v: number) => (v ? v / 100 : null);
/** Anyone can ask €95,000 for a Croagunk. When nobody has bought one, an asking price only counts if it is in the
 *  region of what the dearest card of its set has sold for. */
export const farFetched = (ask: number | null, dearest: number) => !!ask && ask > 50 && ask > dearest * 5;

export class Prices {
  day: string;
  rates: Rates;
  version = 0;
  private tcg = new Map<number, Map<string, number>>();
  private cm = new Map<number, number>();
  private live = new Map<number, Map<string, Quote>>();
  groups = new Map<number, { on: string; at: number }>();

  private pack: PricePack;

  constructor(pack: PricePack) {
    this.pack = pack;
    this.day = pack.day;
    this.rates = pack.rates;
    let id = 0;
    pack.tcg.id.forEach((d, i) => {
      id += d;
      let m = this.tcg.get(id);
      if (!m) this.tcg.set(id, (m = new Map()));
      m.set(pack.subs[pack.tcg.sub[i]], i);
    });
    id = 0;
    pack.cm.id.forEach((d, i) => {
      id += d;
      this.cm.set(id, i);
    });
  }
  /** Newer rows fetched by the phone win over the bundled ones. */
  apply(g: LiveGroup) {
    if (g.on < this.day) return;
    this.groups.set(g.group, { on: g.on, at: g.at });
    this.version++;
    const dearest = Math.max(0, ...g.rows.map((r) => r[2] ?? 0));
    for (const [id, sub, market, ask, mid, high] of g.rows) {
      const low = !market && farFetched(ask, dearest) ? null : ask;
      let m = this.live.get(id);
      if (!m) this.live.set(id, (m = new Map()));
      m.set(sub, { src: 'tcgplayer', cur: 'USD', market, low, mid: low === ask ? mid : null, high, on: g.on, sub });
    }
  }
  product(id: number, sub: string): Quote | undefined {
    const now = this.live.get(id)?.get(sub);
    if (now) return now;
    const i = this.tcg.get(id)?.get(sub);
    if (i === undefined) return undefined;
    const t = this.pack.tcg;
    return {
      src: 'tcgplayer',
      cur: 'USD',
      market: c(t.mk[i]),
      low: c(t.lo[i]),
      mid: c(t.mi[i]),
      high: c(t.hi[i]),
      on: this.day,
      sub,
    };
  }
  private subsOf(id: number): string[] {
    return [...new Set([...(this.live.get(id)?.keys() ?? []), ...(this.tcg.get(id)?.keys() ?? [])])];
  }

  /** Both markets' prices for one printing. A stamped or error printing never borrows the plain card's price. */
  quotes(card: Card, print: Print): Quotes {
    const out: Quotes = {},
      special = isSpecial(print.kind);
    const shared = (k: 'tcg' | 'cm') =>
      special && card.prints.some((p) => p !== print && p[k] === print[k] && !isSpecial(p.kind));
    if (print.tcg && !shared('tcg')) {
      const have = this.subsOf(print.tcg);
      const own = card.prints.filter((p) => p.tcg === print.tcg).length === 1;
      const sub =
        subTypes(print.kind).find((s) => have.includes(s)) ?? (own && have.length === 1 ? have[0] : undefined);
      if (sub) out.tcg = this.product(print.tcg, sub);
    }
    if (print.cm && !shared('cm')) {
      const i = this.cm.get(print.cm),
        k = parseKind(print.kind),
        m = this.pack.cm;
      // Cardmarket lists 1st Edition together with unlimited, so its price says nothing about a 1st Edition copy.
      const mixed = k.stamps.includes('1st-edition') && card.prints.some((p) => p !== print && p.cm === print.cm);
      const foil = k.type === 'reverse' && card.prints.some((p) => p !== print && p.cm === print.cm);
      if (i !== undefined && !mixed) {
        const q = foil ? [m.htr[i], m.hlo[i], m.ha7[i], m.ha30[i]] : [m.tr[i], m.lo[i], m.a7[i], m.a30[i]];
        if (q.some(Boolean))
          out.cm = {
            src: 'cardmarket',
            cur: 'EUR',
            market: c(q[0]),
            low: c(q[1]),
            mid: null,
            high: null,
            week: c(q[2]),
            month: c(q[3]),
            on: m.day,
          };
      }
    }
    return out;
  }
}

/** Several sales in a month say the same, so it is the one asking price that is silly. */
const backed = (q: Quote, m = q.market!) =>
  !!q.month && m < q.month * 2.5 && m > q.month * 0.4 && !(m === q.week && m === q.month);
/** Sales far below anything for sale now were mistyped or long ago: the 1st Edition Charizard has been $500. */
export const doubtful = (q: Quote | undefined) =>
  !!q?.market && !!q.low && q.market * 4 < q.low && q.low - q.market > 5 && !backed(q);
/** The one number a quote stands for: the market price, or the next best thing, and which it was. */
export function best(q: Quote | undefined): { amount: number; what: 'market' | 'average' | 'listing' } | null {
  if (!q) return null;
  if (q.market) return { amount: q.market, what: 'market' };
  const avg = q.week ?? q.month;
  if (avg) return { amount: avg, what: 'average' };
  const ask = q.low ?? q.mid;
  return ask ? { amount: ask, what: 'listing' } : null;
}
export interface Priced {
  amount: number;
  src: Source | 'average';
  what: 'market' | 'average' | 'listing';
  on: string;
  /** Probably too low: see `doubtful`. */
  doubt?: boolean;
}
export function price(q: Quotes, prefer: Prefer, cur: string, r: Rates): Priced | null {
  const one = (x?: Quote): Priced | null => {
    const b = best(x);
    if (!b || !x) return null;
    const p: Priced = { amount: convert(b.amount, x.cur, cur, r), src: x.src, what: b.what, on: x.on };
    return doubtful(x) ? { ...p, doubt: true } : p;
  };
  const a = one(q.tcg),
    b = one(q.cm);
  if (prefer === 'average' && a && b && [a, b].every((p) => p.what !== 'listing' && !p.doubt))
    return { ...a, amount: (a.amount + b.amount) / 2, src: 'average' };
  const [x, y] = prefer === 'cardmarket' ? [b, a] : [a, b];
  if (x && y && (x.what === 'listing' ? y.what !== 'listing' : x.doubt && !y.doubt && y.amount > x.amount * 3))
    return y;
  return x ?? y;
}

export type Verdict = 'agree' | 'close' | 'apart' | 'single' | 'asking' | 'doubtful' | 'none';
/** A second opinion: do the American and European markets tell the same story? */
export function opinion(q: Quotes, r: Rates): { verdict: Verdict; gap: number } {
  const a = best(q.tcg),
    b = best(q.cm);
  if (!a && !b) return { verdict: 'none', gap: 0 };
  if ((!a || a.what === 'listing') && (!b || b.what === 'listing')) return { verdict: 'asking', gap: 0 };
  if (!a || !b || a.what === 'listing' || b.what === 'listing')
    return { verdict: doubtful(q.tcg) || doubtful(q.cm) ? 'doubtful' : 'single', gap: 0 };
  const y = convert(b.amount, 'EUR', 'USD', r),
    gap = Math.max(a.amount, y) / Math.min(a.amount, y) - 1;
  // Small change is noisy: 20c against 40c is not a disagreement worth raising.
  return { verdict: gap <= 0.2 || Math.abs(a.amount - y) < 0.75 ? 'agree' : gap <= 0.5 ? 'close' : 'apart', gap };
}
export const EMPTY_PACK: PricePack = {
  v: 1,
  day: '',
  subs: [],
  rates: {
    on: '',
    usd: {
      USD: 1,
      AUD: 1.5,
      EUR: 0.86,
      GBP: 0.75,
      NZD: 1.72,
      CAD: 1.38,
      JPY: 153,
      SGD: 1.29,
      CHF: 0.8,
      SEK: 9.4,
      BRL: 5.4,
      MXN: 18.4,
    },
  },
  tcg: { id: [], sub: [], mk: [], lo: [], mi: [], hi: [] },
  cm: { day: '', id: [], tr: [], lo: [], a7: [], a30: [], htr: [], hlo: [], ha7: [], ha30: [] },
};
