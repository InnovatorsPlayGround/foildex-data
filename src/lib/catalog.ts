import { kindLabel } from './kinds.ts';

export type Lang = 'en' | 'ja';
/** A card that goes by another id since a certain moment, or with "|holo" behind both ids one printing of it. */
export type Move = [at: number, from: string, to: string];
export interface RawCatalog {
  v: number;
  built: string;
  /** When the lists it was made from were read. */
  at?: number;
  /** Every card that ever got another id, so that a collection can follow. */
  moved?: Move[];
  names: string[];
  rarities: string[];
  artists: string[];
  kinds: string[];
  series: string[];
  types: string[];
  sets: {
    id: string;
    l: Lang;
    n: string;
    o?: string;
    s: number;
    sd: string;
    d: string;
    p: number;
    t: number;
    c?: string;
    g?: number;
    x?: string;
    /** Only on a shelf of sealed products: the key of the card set they belong to. */
    b?: string;
    /** The day the daily update found it. Sets that were there from the start have none. */
    f?: string;
  }[];
  /** Numbers as printed, by card, where they are not the set's own: a Celebrations Charizard still says "4/102". */
  as?: Record<string, string>;
  cards: Record<
    'set' | 'name' | 'alt' | 'rar' | 'art' | 'cat' | 'typ' | 'dex' | 'hp' | 'pic' | 'vn' | 'vk' | 'vt' | 'vc',
    number[]
  > & { num: string[] };
}
export interface CardSet {
  i: number;
  key: string;
  id: string;
  lang: Lang;
  name: string;
  native: string;
  series: string;
  seriesId: string;
  date: string;
  /** The total printed after the number, 0 when there is none, -1 when the cards carry no number at all. */
  printed: number;
  code: string;
  group: number;
  ptcg: string;
  first: number;
  size: number;
  /** The card set whose sealed products these are, or empty for a set of cards. */
  boxOf: string;
  /** Which history file holds the prices: sealed products share their card set's. */
  file: string;
  /** The day the daily update found it, or empty when it was there from the start. */
  since: string;
}
export interface Print {
  kind: string;
  label: string;
  tcg: number;
  cm: number;
}
export interface Card {
  i: number;
  id: string;
  set: CardSet;
  num: string;
  /** The number printed on it, when that is not the set's own; otherwise empty. */
  as: string;
  name: string;
  native: string;
  rarity: string;
  artist: string;
  cat: number;
  type: string;
  dex: number;
  hp: number;
  prints: Print[];
  /** Who has a picture: 1 for TCGdex, plus 2 for pokemontcg.io, plus 4 times the printing (from 1) whose TCGplayer listing has one. */
  pic: number;
}
export const POKEMON = 0,
  TRAINER = 1,
  ENERGY = 2,
  SEALED = 3;

/** Lower-case, no accents or punctuation, so "Pokémon-EX" and "pokemon ex" are the same thing. */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/** What people call the signs in card names. */
const SAID: [RegExp, string][] = [
  [/^M /, ' mega'],
  [/[★☆]/, ' gold star'],
  [/δ/, ' delta species'],
  [/◇/, ' prism star'],
  [/♀/, ' female'],
  [/♂/, ' male'],
];
/** The collector number as printed. Cards that share one, or have none, are told apart by an ending such as "025_2". */
export const ownNumber = (n: string) => n.replace(/_\d+$/, '');
const bare = (n: string) =>
  ownNumber(n)
    .toLowerCase()
    .replace(/^([a-z]*)0+(?=\d)/, '$1');

/**
 * Follows cards to the ids they have now. Give it a card's id, or a card and printing as "en:base1-4|holo", as they
 * were at the moment `since`. Null when nothing has moved.
 */
export function mover(moved: Move[] = [], since = 0): ((id: string) => string) | null {
  const steps = new Map<number, Map<string, string>>();
  for (const [at, from, to] of moved)
    if (at > since) {
      const m = steps.get(at) ?? new Map<string, string>();
      steps.set(at, m.set(from, to));
    }
  if (!steps.size) return null;
  // One step at a time: two cards may have swapped ids, or one card moved twice.
  const order = [...steps].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
  return (id) =>
    order.reduce((x, m) => {
      const k = x.indexOf('|');
      return m.get(x) ?? (k > 0 && m.has(x.slice(0, k)) ? m.get(x.slice(0, k)) + x.slice(k) : x);
    }, id);
}

export interface SearchOptions {
  lang?: Lang;
  set?: number;
  limit?: number;
  sort?: (i: number) => number;
  mask?: (i: number) => boolean;
}

export class Catalog {
  readonly sets: CardSet[];
  readonly size: number;
  /** How many entries are cards, not sealed products. */
  readonly cards: number;
  readonly built: string;
  private readonly at: Uint32Array;
  private readonly made: (Card | undefined)[] = [];
  private ids?: Map<string, number>;
  private tcg?: Map<number, number>;
  private words?: Record<'names' | 'said' | 'sets' | 'artists' | 'rarities' | 'kinds', string[]>;

  readonly raw: RawCatalog;

  constructor(raw: RawCatalog) {
    this.raw = raw;
    const c = raw.cards;
    this.size = c.num.length;
    this.built = raw.built;
    this.at = new Uint32Array(this.size + 1);
    for (let i = 0; i < this.size; i++) this.at[i + 1] = this.at[i] + c.vn[i];
    this.sets = raw.sets.map((s, i) => ({
      i,
      key: `${s.l}:${s.id}`,
      id: s.id,
      lang: s.l,
      name: s.n,
      native: s.o ?? '',
      series: raw.series[s.s],
      seriesId: s.sd,
      date: s.d,
      printed: s.p,
      code: s.c ?? '',
      group: s.g ?? 0,
      ptcg: s.x ?? '',
      first: -1,
      size: 0,
      boxOf: s.b ?? '',
      file: s.b ?? `${s.l}:${s.id}`,
      since: s.f ?? '',
    }));
    let cards = 0;
    for (let i = 0; i < this.size; i++) {
      const s = this.sets[c.set[i]];
      if (s.first < 0) s.first = i;
      s.size++;
      if (!s.boxOf) cards++;
    }
    this.cards = cards;
  }

  card(i: number): Card {
    const c = this.raw.cards,
      r = this.raw,
      set = this.sets[c.set[i]];
    return (this.made[i] ??= {
      i,
      id: `${set.key}-${c.num[i]}`,
      set,
      num: c.num[i],
      as: r.as?.[i] ?? '',
      name: r.names[c.name[i]],
      native: r.names[c.alt[i]] ?? '',
      rarity: r.rarities[c.rar[i]],
      artist: r.artists[c.art[i]] ?? '',
      cat: c.cat[i],
      type: r.types[c.typ[i]],
      dex: c.dex[i],
      hp: c.hp[i],
      pic: c.pic[i],
      prints: Array.from({ length: c.vn[i] }, (_, k) => {
        const p = this.at[i] + k,
          kind = r.kinds[c.vk[p]];
        return { kind, label: kindLabel(kind), tcg: c.vt[p], cm: c.vc[p] };
      }),
    });
  }
  find(id: string): Card | undefined {
    if (!this.ids) {
      this.ids = new Map();
      const c = this.raw.cards;
      for (let i = 0; i < this.size; i++) this.ids.set(`${this.sets[c.set[i]].key}-${c.num[i]}`, i);
    }
    // An old link may still say what the card was called before.
    const i = this.ids.get(id) ?? this.ids.get(mover(this.raw.moved)?.(id) ?? '');
    return i === undefined ? undefined : this.card(i);
  }
  /** Which card a TCGplayer product belongs to. */
  byProduct(id: number): Card | undefined {
    if (!this.tcg) {
      this.tcg = new Map();
      const { vt } = this.raw.cards;
      for (let i = 0; i < this.size; i++)
        for (let p = this.at[i]; p < this.at[i + 1]; p++) if (vt[p] && !this.tcg.has(vt[p])) this.tcg.set(vt[p], i);
    }
    const i = this.tcg.get(id);
    return i === undefined ? undefined : this.card(i);
  }
  /** The sealed products of a card set. */
  shelf(s: CardSet): CardSet | undefined {
    return this.sets.find((b) => b.boxOf === s.key);
  }
  inSet(s: CardSet): Card[] {
    return Array.from({ length: s.size }, (_, k) => this.card(s.first + k));
  }
  /** The same Pokémon or trainer in other sets. */
  sameName(card: Card): Card[] {
    const c = this.raw.cards,
      out: Card[] = [];
    for (let i = 0; i < this.size; i++) if (i !== card.i && c.name[i] === c.name[card.i]) out.push(this.card(i));
    return out;
  }

  /**
   * Every word must match something: a name, a set, an artist, a rarity, a printing or a
   * number ("087/063", "87", "tg12"). Name matches count most.
   */
  search(query: string, o: SearchOptions = {}): number[] {
    const r = this.raw,
      c = r.cards;
    const w = (this.words ??= {
      names: r.names.map(fold),
      said: r.names.map((n) => SAID.map(([sign, words]) => (sign.test(n) ? words : '')).join('')),
      sets: r.sets.map(
        (s) =>
          ` ${fold(`${s.n} ${s.o ?? ''} ${s.c ?? ''} ${s.b ? 'sealed' : s.id} ${r.series[s.s]}`)} ${s.d.slice(0, 4)}`,
      ),
      artists: r.artists.map((a) => ` ${fold(a)}`),
      rarities: r.rarities.map((a) => ` ${fold(a)}`),
      kinds: r.kinds.map((k) => ` ${fold(kindLabel(k))}`),
    });
    let lang = o.lang;
    const q = query.replace(/\b(japanese|jpn?|english)\b/gi, (m) => {
      lang = /^j/i.test(m) ? 'ja' : 'en';
      return ' ';
    });
    const slash = /([a-z]{0,4}\d{1,3}[a-z]?)\s*\/\s*([a-z]{0,2}\d{1,3})/i.exec(q);
    const whole = slash ? ([bare(slash[1]), Number(slash[2].replace(/\D/g, ''))] as const) : null;
    const latin = !lang && !/[^\u0000-\u024f]/.test(q);
    const words = fold(slash ? q.replace(slash[0], ' ') : q)
      .split(' ')
      .filter(Boolean);
    if (!words.length && !whole && !lang && o.set === undefined && !o.mask) return [];
    const tests = words.map((t) => {
      const lead = ` ${t}`;
      const n = bare(t);
      return {
        t: n,
        digits: /\d/.test(t),
        name: Uint8Array.from(w.names, (x, k) =>
          x === t
            ? 12
            : x.startsWith(t)
              ? 9
              : ` ${x}${w.said[k]}`.includes(lead)
                ? 7
                : t.length > 2 && x.includes(t)
                  ? 3
                  : 0,
        ),
        set: Uint8Array.from(w.sets, (x) => (x.includes(lead) ? 2 : 0)),
        artist: Uint8Array.from(w.artists, (x) => (t.length > 2 && x.includes(lead) ? 2 : 0)),
        rar: Uint8Array.from(w.rarities, (x) => (t.length > 1 && x.includes(lead) ? 1 : 0)),
        kind: Uint8Array.from(w.kinds, (x) => (t.length > 2 && x.includes(lead) ? 1 : 0)),
      };
    });
    const full = fold(words.join(' '));
    const hits: [number, number][] = [];
    for (let i = 0; i < this.size; i++) {
      const s = c.set[i];
      if ((o.set !== undefined && s !== o.set) || (lang && this.sets[s].lang !== lang) || (o.mask && !o.mask(i)))
        continue;
      let score = 0;
      if (whole) {
        const own = this.raw.as?.[i]?.split('/');
        if (
          own
            ? bare(own[0]) !== whole[0] || Number(own[1]) !== whole[1]
            : bare(c.num[i]) !== whole[0] || this.sets[s].printed !== whole[1]
        )
          continue;
        score += own ? 19 : 20; // the original before a reprint that kept its number
      }
      let ok = true;
      for (const t of tests) {
        let m = Math.max(
          t.name[c.name[i]],
          c.alt[i] ? t.name[c.alt[i]] : 0,
          t.set[s],
          t.artist[c.art[i]],
          t.rar[c.rar[i]],
        );
        if (t.digits && bare(this.raw.as?.[i]?.split('/')[0] ?? c.num[i]) === t.t) m = Math.max(m, 8);
        if (!m) for (let p = this.at[i]; p < this.at[i + 1] && !m; p++) m = t.kind[c.vk[p]];
        if (!m) {
          ok = false;
          break;
        }
        score += m;
      }
      if (!ok) continue;
      if (words.length > 1 && w.names[c.name[i]] === full) score += 14;
      if (c.cat[i] === SEALED) score -= 1; // a card before the box it came in
      if (latin && this.sets[s].lang === 'ja') score -= 0.5; // English first when nothing else decides
      hits.push([score, i]);
    }
    if (!hits.length && words.length && !whole) {
      const fixed = this.nearest(words, w.names);
      if (fixed && fixed !== full) return this.search(fixed, { ...o, lang });
    }
    const by = o.sort;
    hits.sort(
      (a, b) =>
        (by ? by(b[1]) - by(a[1]) : 0) ||
        b[0] - a[0] ||
        (this.sets[c.set[b[1]]].date < this.sets[c.set[a[1]]].date ? -1 : 1) ||
        a[1] - b[1],
    );
    return hits.slice(0, o.limit ?? hits.length).map((h) => h[1]);
  }
  /** Fixes small typing slips in card names: "charzard" finds Charizard. */
  private nearest(words: string[], names: string[]): string | null {
    const vocab = new Set<string>();
    for (const n of names) for (const x of n.split(' ')) if (x.length > 3) vocab.add(x);
    let changed = false;
    const out = words.map((t) => {
      if (t.length < 4 || /\d/.test(t) || vocab.has(t)) return t;
      let best = '',
        d = t.length > 6 ? 3 : 2;
      for (const v of vocab)
        if (Math.abs(v.length - t.length) < d) {
          const e = edits(t, v, d);
          if (e < d) {
            d = e;
            best = v;
          }
        }
      if (best) changed = true;
      return best || t;
    });
    return changed ? out.join(' ') : null;
  }
}

/** Edit distance with swapped neighbours counted once; gives up at `cap`. */
export function edits(a: string, b: string, cap = 9): number {
  let p2: number[] = [],
    p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const r = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      r.push(v);
      low = Math.min(low, v);
    }
    if (low >= cap) return cap;
    p2 = p;
    p = r;
  }
  return p[b.length];
}

/** The same without the total: "087", "SWSH039". */
export const shortNumber = (c: { num: string; as?: string }) => (c.as ? c.as.split('/')[0] : ownNumber(c.num));
/** How the collector number is printed on the card: "087/063", "32/82", "SWSH039". */
export function printedNumber(c: { num: string; as?: string; set: { printed: number; boxOf?: string } }): string {
  if (c.as) return c.as;
  const p = c.set.printed,
    n = ownNumber(c.num);
  if (c.set.boxOf || p < 0) return '';
  return /^\d+[a-z]?$/i.test(n) && p > 1
    ? `${n}/${/^0/.test(n) || n.length === 3 ? String(p).padStart(3, '0') : p}`
    : n;
}
