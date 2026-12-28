// Keeps card ids for good. A collection remembers its cards by id, so a card whose number is put right, or whose set gets
// its proper place in the databases, has to be recognised as the same card. One that disappears from them has to stay.
import {
  fold,
  ownNumber,
  POKEMON,
  type Card,
  type CardSet,
  type Catalog,
  type Lang,
  type Move,
} from '../../src/lib/catalog.ts';
import { isSpecial, parseKind } from '../../src/lib/kinds.ts';
import { dayNumber } from '../../src/lib/money.ts';
import { plain } from './match.ts';
import { byNumber, suffixed, type SourceCard, type SourceSet } from './sources.ts';

interface Place {
  set: SourceSet;
  card: SourceCard;
}
export interface Steadied {
  /** What to add to the list of moves. */
  moved: Move[];
  /** Where each card's look can be copied from: its position in the old list, by new id. */
  was: Map<string, number>;
  /** Sets nobody had before. */
  fresh: SourceSet[];
  /** Old cards that are on no list any more and were kept as they were. */
  carried: string[];
  renumbered: number;
}
const keyOf = (s: { lang: Lang; id: string }) => `${s.lang}:${s.id}`,
  idOf = (p: Place) => `${keyOf(p.set)}-${p.card.num}`,
  slot = (key: string, num: string) => `${key}|${ownNumber(num)}`;
const into = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
};
const most = <T>(votes: Map<T, number>) => [...votes].sort((a, b) => b[1] - a[1])[0];

/** How much of what is for sale is the same: a stamped printing's listing proves less than the ordinary card's. */
function shared(c: Card, p: SourceCard): number {
  let n = 0;
  for (const q of c.prints) {
    if (q.tcg && p.prints.some((r) => r.tcg === q.tcg)) n += isSpecial(q.kind) ? 1 : 3;
    if (q.cm && p.prints.some((r) => r.cm === q.cm)) n++;
  }
  return n;
}
const named = (c: Card, p: SourceCard) => fold(c.name) === fold(p.name) || (!!c.native && c.native === p.native);
/** The databases and pokemontcg.io file their pictures by number, so such a card can't be given another. */
const bound = (c: SourceCard) => c.pics[0] || c.pics[1];

export const asCard = (c: Card): SourceCard => ({
  num: c.num,
  as: c.as || undefined,
  name: c.name,
  native: c.native,
  rarity: c.rarity,
  artist: c.artist,
  cat: c.cat,
  type: c.type,
  dex: c.dex,
  hp: c.hp,
  prints: c.prints.map(({ kind, tcg, cm }) => ({ kind, tcg, cm })),
  pics: [!!(c.pic & 1), !!(c.pic & 2), c.pic >> 2],
});
export const asSet = (s: CardSet): SourceSet => ({
  id: s.id,
  lang: s.lang,
  name: s.name,
  native: s.native,
  series: s.series,
  seriesId: s.seriesId,
  date: s.date,
  printed: s.printed,
  code: s.code,
  group: s.group,
  ptcg: s.ptcg,
  boxOf: s.boxOf || undefined,
  cards: [],
});

/** Finds every old card among the new ones. The answer has a place for each one that is still there. */
function findAll(old: Catalog, sets: SourceSet[]): { home: Map<number, Place>; next: Map<string, SourceSet> } {
  const setOf = new Map(sets.map((s) => [keyOf(s), s])),
    tcg = new Map<number, Place[]>(),
    cm = new Map<number, Place[]>(),
    now = new Map<string, Place[]>(),
    before = new Map<string, Card[]>(),
    home = new Map<number, Place>(),
    unsure: [Card, Place][] = [];
  for (const set of sets)
    for (const card of set.cards) {
      const p = { set, card };
      into(now, slot(keyOf(set), card.num), p);
      for (const q of card.prints) {
        if (q.tcg) into(tcg, q.tcg, p);
        if (q.cm) into(cm, q.cm, p);
      }
    }
  for (let i = 0; i < old.size; i++) {
    const c = old.card(i);
    into(before, slot(c.set.key, c.num), c);
  }
  // Cards that kept their set and number. Where several share a number, their listings and names tell which is which.
  for (const [k, cards] of before) {
    const here = now.get(k) ?? [],
      pairs = cards
        .flatMap((c) =>
          here.map((p) => {
            const n = shared(c, p.card) * 10 + (named(c, p.card) ? 5 : 0);
            return [n && n + Number(c.num === p.card.num), c, p] as const;
          }),
        )
        .filter(([n]) => n)
        .sort((a, b) => b[0] - a[0]),
      given = new Set<Place>();
    for (const [, c, p] of pairs)
      if (!home.has(c.i) && !given.has(p)) {
        home.set(c.i, p);
        given.add(p);
      }
    // Two cards that turned out to be printings of one.
    for (const [, c, p] of pairs) if (!home.has(c.i) && shared(c, p.card)) home.set(c.i, p);
    for (const c of cards) {
      const p = here.find((x) => x.card.num === c.num);
      if (!home.has(c.i) && p && !given.has(p)) unsure.push([c, p]);
    }
  }
  const elsewhere = (c: Card, strict: boolean): Place | undefined => {
    const near = new Set(c.prints.flatMap((p) => [...(tcg.get(p.tcg) ?? []), ...(cm.get(p.cm) ?? [])]));
    let best: Place | undefined,
      top = 0;
    for (const p of near) {
      const n = shared(c, p.card),
        same = named(c, p.card);
      if (strict ? !same || n < 3 : !same && n < 3) continue;
      const score =
        n * 10 + (same ? 5 : 0) + (plain(p.card.num) === plain(c.num) ? 3 : 0) + (keyOf(p.set) === c.set.key ? 2 : 0);
      if (score > top) {
        top = score;
        best = p;
      }
    }
    return best;
  };
  // The same id for a card with another name and other listings: another card, unless its own is nowhere else.
  for (const [c, p] of unsure) home.set(c.i, elsewhere(c, true) ?? p);
  for (let i = 0; i < old.size; i++) {
    if (home.has(i)) continue;
    const p = elsewhere(old.card(i), false);
    if (p) home.set(i, p);
  }
  // A set that is gone lives on in the one that holds most of its cards, or else in one of its name.
  const next = new Map<string, SourceSet>(),
    known = new Set(old.sets.map((s) => s.key));
  for (const s of old.sets) {
    if (setOf.has(s.key)) continue;
    const votes = new Map<SourceSet, number>();
    for (const c of old.inSet(s)) {
      const p = home.get(c.i);
      if (p) votes.set(p.set, (votes.get(p.set) ?? 0) + 1);
    }
    const top = most(votes);
    if (top && top[1] >= s.size / 2) next.set(s.key, top[0]);
    else {
      const twins = sets.filter(
        (x) =>
          x.lang === s.lang &&
          !x.boxOf === !s.boxOf &&
          !known.has(keyOf(x)) &&
          (fold(x.name) === fold(s.name) || (!!s.native && x.native === s.native)),
      );
      if (twins.length === 1) next.set(s.key, twins[0]);
    }
  }
  // What is left kept its name there, under a number written another way or, if there is just one, any number.
  const given = new Set([...home.values()].map((p) => p.card));
  for (let i = 0; i < old.size; i++) {
    if (home.has(i)) continue;
    const c = old.card(i),
      set = setOf.get(c.set.key) ?? next.get(c.set.key),
      same = set?.cards.filter((x) => !given.has(x) && named(c, x)) ?? [],
      exact = same.filter((x) => plain(x.num) === plain(c.num)),
      [card, other] = exact.length ? exact : same;
    if (set && card && !other) {
      home.set(i, { set, card });
      given.add(card);
    }
  }
  return { home, next };
}

/** Gives cards this pipeline numbered itself ("025_2") the numbers they had before. Answers how many needed it. */
function keepNumbers(old: Catalog, home: Map<number, Place>): number {
  const wishes = new Map<SourceSet, Map<SourceCard, Set<string>>>();
  for (const [i, { set, card }] of home) {
    const c = old.card(i);
    if (c.set.key !== keyOf(set)) continue;
    const m = wishes.get(set) ?? new Map<SourceCard, Set<string>>();
    wishes.set(set, m.set(card, (m.get(card) ?? new Set()).add(c.num)));
  }
  let n = 0;
  for (const [set, m] of wishes) {
    if (![...m].some(([c, nums]) => !nums.has(c.num) && !bound(c))) continue;
    const taken = new Set<string>(),
      rest: SourceCard[] = [];
    for (const c of set.cards)
      if (bound(c) || m.get(c)?.has(c.num)) taken.add(c.num);
      else rest.push(c);
    const give = (c: SourceCard, num: string) => {
      if (c.num !== num) n++;
      c.num = num;
      taken.add(num);
    };
    const left = rest.filter((c) => {
      const num = [...(m.get(c) ?? [])].find((x) => !taken.has(x));
      if (num) give(c, num);
      return !num;
    });
    for (const c of left) {
      const own = ownNumber(c.num);
      let num = c.num;
      for (let k = 2; taken.has(num); k++) num = `${own}_${k}`;
      give(c, num);
    }
    set.cards.sort((a, b) => byNumber(a.num, b.num));
  }
  return n;
}

/** Unlimited and 1st Edition are only known from the shop's price rows. */
const byRow = (kind: string) => /\^unlimited|~1st-edition/.test(kind) && !isSpecial(kind);
/**
 * Keeps the printings a card is known to have. The shop forgets one while nobody sells it, and without any price row a
 * printing is only a guess. The ones people already know come first, in the order they know them.
 */
function keepPrints(c: Card, k: SourceCard, rows: (id: number) => string[], isListed: (id: number) => boolean) {
  for (const id of new Set(c.prints.map((p) => p.tcg))) {
    if (!id) continue;
    const was = c.prints.filter((p) => p.tcg === id),
      is = k.prints.filter((p) => p.tcg === id),
      add = (list: typeof was) => {
        for (const { kind, tcg, cm } of list)
          if (!k.prints.some((r) => r.kind === kind)) k.prints.push({ kind, tcg, cm });
      };
    if (!is.length) {
      if (!isListed(id)) add(was);
    } else if (!rows(id).length) {
      k.prints = k.prints.filter((p) => p.tcg !== id);
      add(was);
    } else add(was.filter((p) => byRow(p.kind)));
  }
  const rank = new Map(c.prints.map((p, i) => [p.kind, i]));
  k.prints.sort((a, b) => (rank.get(a.kind) ?? 99) - (rank.get(b.kind) ?? 99));
}
/**
 * Which European product a card is was worked out from names, order and prices, so look-alikes could trade places with
 * every price change. Once a set has settled down, its links stay as they are.
 */
function keepLinks(c: Card, k: SourceCard, products: Set<number>) {
  const usual = (c.prints.find((p) => p.cm && !isSpecial(p.kind)) ?? c.prints.find((p) => p.cm))?.cm ?? 0;
  for (const p of k.prints) {
    const cm = c.prints.find((q) => q.kind === p.kind)?.cm || usual;
    if (cm && products.has(cm)) p.cm = cm;
  }
}

/**
 * Settles new lists against the old one: cards keep the number they had where that can be, what the new sources no longer
 * say is remembered, and nothing is ever lost. Changes `all` and `boxes` in place. `legacy` says whether the second
 * database could be read, which knows about pictures the first one lacks.
 */
export function steady(
  old: Catalog,
  all: SourceSet[],
  boxes: SourceSet[],
  o: {
    at: number;
    today: string;
    legacy: boolean;
    /** The price rows a listing has or had. */
    rows: (id: number) => string[];
    /** Every product on Cardmarket's list. */
    products: Set<number>;
  },
): Steadied {
  const sets = [...all, ...boxes],
    { home, next } = findAll(old, sets),
    renumbered = keepNumbers(old, home),
    setOf = new Map(sets.map((s) => [keyOf(s), s])),
    has = new Set(sets.flatMap((set) => set.cards.map((card) => idOf({ set, card })))),
    listed = new Set(sets.flatMap((s) => s.cards.flatMap((c) => c.prints.map((p) => p.tcg)))),
    settled = dayNumber(o.today) - 60,
    carried: string[] = [];
  for (const [i, { card: k }] of home) {
    const c = old.card(i);
    if (!named(c, k)) continue;
    k.name = suffixed(k.name, c.name);
    k.native ||= c.native;
    k.rarity ||= c.rarity;
    k.artist ||= c.artist;
    if (k.cat === POKEMON) {
      k.type ||= c.type;
      k.dex ||= c.dex;
      k.hp ||= c.hp;
    }
    if (!o.legacy) k.pics[1] = !!(c.pic & 2);
    keepPrints(c, k, o.rows, (id) => listed.has(id));
    if (!c.set.date || dayNumber(c.set.date.padEnd(10, '-01')) < settled) keepLinks(c, k, o.products);
  }
  for (const s of old.sets) {
    const now = setOf.get(s.key);
    if (!o.legacy && now) now.ptcg ||= s.ptcg;
  }
  // Cards that are on no list any more stay, in the set that took the place of theirs if there is one.
  for (let i = 0; i < old.size; i++) {
    if (home.has(i)) continue;
    const c = old.card(i),
      card = asCard(c);
    let set = setOf.get(c.set.key) ?? next.get(c.set.key);
    if (!set) {
      set = asSet(c.set);
      setOf.set(c.set.key, set);
      (c.set.boxOf ? boxes : all).push(set);
    }
    for (let k = 2; has.has(idOf({ set, card })); k++) card.num = `${ownNumber(c.num)}_${k}`;
    set.cards.push(card);
    set.cards.sort((a, b) => byNumber(a.num, b.num));
    has.add(idOf({ set, card }));
    home.set(i, { set, card });
    carried.push(`${c.id} ${c.name}`);
  }
  all.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  // English before Japanese, as ever.
  all.sort((a, b) => a.lang.localeCompare(b.lang));

  const moved: Move[] = [],
    was = new Map<string, number>();
  for (let i = 0; i < old.size; i++) {
    const c = old.card(i),
      p = home.get(i)!,
      to = idOf(p);
    if (!was.has(to) || c.id === to) was.set(to, i);
    if (to !== c.id) moved.push([o.at, c.id, to]);
    for (const q of c.prints) {
      if (p.card.prints.some((r) => r.kind === q.kind)) continue;
      const like = p.card.prints.filter((r) => (q.tcg && r.tcg === q.tcg) || (!q.tcg && q.cm && r.cm === q.cm)),
        r = like.find((x) => parseKind(x.kind).type === parseKind(q.kind).type) ?? like[0];
      if (r) moved.push([o.at, `${c.id}|${q.kind}`, `${to}|${r.kind}`]);
    }
  }
  const heirs = new Map([...next].map(([key, s]) => [s, key])),
    sinceOf = new Map(old.sets.map((s) => [s.key, s.since])),
    fresh: SourceSet[] = [];
  for (const s of all) {
    const key = sinceOf.has(keyOf(s)) ? keyOf(s) : heirs.get(s);
    if (key === undefined) {
      s.since = o.today;
      fresh.push(s);
    } else s.since = sinceOf.get(key) || undefined;
  }
  return { moved, was, fresh, carried, renumbered };
}
