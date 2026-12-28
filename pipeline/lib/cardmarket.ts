// Points every card at its own Cardmarket product. The open database links some cards to another card's
// product, which would give them its price, and most Japanese cards to none. Cardmarket publishes the names of
// all its products with their attacks, nearly always in card order: enough to put both right. Where the versions of
// one card (rare, full art, gold) are listed in another order, what they cost gives them away.
import { edits, fold } from '../../src/lib/catalog.ts';
import type { SourceCard, SourceSet } from './sources.ts';

export interface Product {
  idProduct: number;
  name: string;
  idExpansion: number;
}
/** "[FB]", "[4]", "[GRW]" and "[M]" are part of a name; "[Ram]" and "[Pump Up | Shadow Ball]" are attacks. */
const TAG = /\[([A-Z0-9!?]{1,3})\]/g;
const ENERGY: Record<string, string> = {
  C: 'Colorless',
  D: 'Darkness',
  F: 'Fighting',
  G: 'Grass',
  L: 'Lightning',
  M: 'Metal',
  N: 'Dragon',
  P: 'Psychic',
  R: 'Fire',
  W: 'Water',
  Y: 'Fairy',
};
/** A name both sides agree on: "Drifblim [FB] Lv.50 [Pump Up | Shadow Ball]" is our "Drifblim FB". */
export const nameKey = (s: string) =>
  fold(
    s
      .replace(/\bLv\.? ?\d+\b/gi, ' ')
      .replace(/δ? ?\bDelta Species\b|δ/gi, ' delta ')
      .replace(/\bGold Star\b|[★☆]/g, ' star ')
      .replace(/◇/g, ' prism ')
      .replace(/\b(Nidoran) ?(?:♂|\[M\]|M\b)/, '$1 male ')
      .replace(/\b(Nidoran) ?(?:♀|\[F\]|F\b)/, '$1 female ')
      .replace(/\[([A-Z])\](?= Energy)/, (_, e: string) => ENERGY[e] ?? e)
      .replace(/^(Unown) ?[[(]?!.*/, '$1 exclamation')
      .replace(/^(Unown) ?[[(]?\?.*/, '$1 question')
      .replace(TAG, ' $1 ')
      .replace(/\[.*$/, ' ')
      .replace(/\((.)\)/g, ' $1 ')
      .replace(/\(.*?\)| - .*$/g, ' ')
      .replace(/^(Basic|Special) (?=.*Energy)/, '')
      .replace(/^M(?=[A-Z][a-z])/, 'M '),
  )
    .replace(/\be4\b/g, '4')
    .replace(/^m (?=.* ex\b)/, 'mega ')
    .replace(/ /g, '');
const plain = (k: string) => k.replace(/delta|star$|prism|lvx$/g, '');
const moveKey = (s: string) => fold(s).replace(/ /g, '');
/** The attacks in a product's name. */
export const movesIn = (s: string) => {
  const m = /\[([^\]]*)\]\s*$/.exec(s);
  return !m || /^([A-Z0-9!?]{1,3}|Top|Bottom|Left|Right)$/.test(m[1])
    ? []
    : m[1].split('|').map(moveKey).filter(Boolean);
};
const POKEMON = 0;

interface Side {
  key: string;
  loose: string;
  moves: string[];
}
const sideOf = (name: string, moves: string[]): Side => ({ key: nameKey(name), loose: plain(nameKey(name)), moves });
/** The letter of an Unown is sometimes only in its number. */
const fullName = (c: SourceCard) =>
  c.name === 'Unown' && /^([A-Z!?]|%3F)$/.test(c.num) ? `Unown ${c.num.replace('%3F', '?')}` : c.name;
/** 0 when they cannot be the same card, up to 4 when the name and all the attacks agree. */
function likeness(a: Side, b: Side, cat: number): number {
  let name = 0;
  if (a.key === b.key) name = 2;
  else if (a.loose === b.loose) name = 1.5;
  else if (cat !== POKEMON && a.key.length > 5 && edits(a.key, b.key, 2) < 3) name = 1;
  if (!name || !a.moves.length || !b.moves.length) return name;
  const same = a.moves.filter((m) => b.moves.some((n) => m === n || (m.length > 6 && edits(m, n, 2) < 3))).length;
  // Attack names are spelt a little differently now and then, so none in common is a doubt, not a proof.
  return name + (2 * same) / Math.max(a.moves.length, b.moves.length) - (same ? 0 : 0.9);
}

/** The best way to lay two lists beside each other without changing either's order. */
function align(n: number, m: number, score: (i: number, j: number) => number): number[] {
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)),
    out = Array<number>(n).fill(-1);
  const s = Array.from({ length: n }, (_, i) => Float64Array.from({ length: m }, (_, j) => score(i, j)));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], s[i][j] > 0 ? s[i][j] + best[i + 1][j + 1] : 0);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (s[i][j] > 0 && best[i][j] === s[i][j] + best[i + 1][j + 1]) out[i++] = j++;
    else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  return out;
}

/** Every way to order n things. */
const orders = (n: number): number[][] =>
  n < 2
    ? [[...Array(n).keys()]]
    : orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, k) => o.toSpliced(k, 0, n - 1)));
const count = (keys: Iterable<string>) => {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
};
/** The product most of a card's printings share; a stamped one may have its own. */
const linkOf = (c: SourceCard) =>
  (c.prints.find((p) => p.cm && !p.kind.includes('~')) ?? c.prints.find((p) => p.cm))?.cm ?? 0;

export interface Relinked {
  kept: number;
  moved: number;
  added: number;
  dropped: number;
  none: number;
  notes: string[];
  homes: Map<string, number[]>;
}
/** What a card sells for in the American market, and a product in the European one; 0 when nobody knows. */
export interface Worths {
  card: (c: SourceCard) => number;
  product: (idProduct: number) => number;
}
export function relink(sets: SourceSet[], list: Product[], worth?: Worths): Relinked {
  const by = new Map(list.map((p) => [p.idProduct, p])),
    side = new Map(list.map((p) => [p.idProduct, sideOf(p.name, movesIn(p.name))])),
    shelves = new Map<number, Product[]>(),
    ours = new Map(sets.map((s) => [s, s.cards.map((c) => sideOf(fullName(c), (c.moves ?? []).map(moveKey)))]));
  for (const p of [...list].sort((a, b) => a.idProduct - b.idProduct)) {
    const l = shelves.get(p.idExpansion);
    if (l) l.push(p);
    else shelves.set(p.idExpansion, [p]);
  }

  // Which expansions belong to which set: where its links already point, and for the rest the one that holds
  // the same cards. A name that is in many expansions says little, so names count by how rare they are.
  const homes = new Map<string, number[]>(),
    id = (s: SourceSet) => `${s.lang}:${s.id}`,
    taken = new Set<number>();
  for (const s of sets) {
    const votes = new Map<number, number>();
    s.cards.forEach((c, i) => {
      const p = by.get(linkOf(c));
      if (p && likeness(ours.get(s)![i], side.get(p.idProduct)!, c.cat) >= 1.5)
        votes.set(p.idExpansion, (votes.get(p.idExpansion) ?? 0) + 1);
    });
    const all = [...votes.values()].reduce((a, b) => a + b, 0),
      mine = [...votes].filter(([, n]) => n >= Math.max(4, all * 0.1)).map(([e]) => e);
    if (all < s.cards.length * 0.2) continue;
    homes.set(id(s), mine);
    for (const e of mine) taken.add(e);
  }
  const keys = new Map([...shelves].map(([e, l]) => [e, count(l.map((p) => side.get(p.idProduct)!.key))])),
    spread = count([...keys.values()].flatMap((m) => [...m.keys()])),
    weight = (k: string) => Math.log(1 + shelves.size / (spread.get(k) ?? 0.5)),
    pairs: [number, SourceSet, number][] = [];
  for (const s of sets) {
    if (homes.has(id(s))) continue;
    const mine = count(ours.get(s)!.map((c) => c.key));
    let whole = 0;
    for (const [k, n] of mine) whole += weight(k) * n;
    for (const [e, theirs] of keys) {
      if (taken.has(e)) continue;
      let both = 0,
        other = 0;
      for (const [k, n] of theirs) {
        other += weight(k) * n;
        both += weight(k) * Math.min(n, mine.get(k) ?? 0);
      }
      const f = (2 * both) / (whole + other);
      if (f >= 0.6 && s.cards.length > 4) pairs.push([f, s, e]);
    }
  }
  for (const [, s, e] of pairs.sort((a, b) => b[0] - a[0]))
    if (!taken.has(e) && !homes.has(id(s))) {
      homes.set(id(s), [e]);
      taken.add(e);
    }

  const out: Relinked = { kept: 0, moved: 0, added: 0, dropped: 0, none: 0, notes: [], homes };
  for (const s of sets) {
    const mine = ours.get(s)!,
      shelf = (homes.get(id(s)) ?? []).flatMap((e) => shelves.get(e)!),
      theirs = shelf.map((p) => side.get(p.idProduct)!),
      now = Array<number>(s.cards.length).fill(0),
      was = s.cards.map(linkOf),
      uses = count(was.map(String)),
      claimed = new Set<number>();
    const like = (i: number, j: number) => likeness(mine[i], theirs[j], s.cards[i].cat);
    // A link that no other card shares, to a product as much like the card as any on the shelf, is right.
    // Trainers go by several English names, so theirs only has to be a name that nothing else here goes by.
    const names = new Set(mine.map((c) => c.key)),
      products = new Set(theirs.map((p) => p.key));
    s.cards.forEach((c, i) => {
      const p = side.get(was[i]);
      if (!p || uses.get(String(was[i]))! > 1) return;
      const l = likeness(mine[i], p, c.cat),
        other = c.cat !== POKEMON && !p.moves.length && !names.has(p.key) && !products.has(mine[i].key);
      if (other || (l > 1 && theirs.every((_, j) => like(i, j) <= l + 0.6))) claimed.add((now[i] = was[i]));
    });
    const give = (i: number, j: number) => {
      now[i] = shelf[j].idProduct;
      claimed.add(now[i]);
    };
    const free = (j: number) => !claimed.has(shelf[j].idProduct);
    // Names that one card and one product have between them, which also say how far along the shelf the rest should be.
    const lots = new Map<string, [number[], number[]]>();
    mine.forEach((_, i) => {
      if (now[i]) return;
      const best = theirs.reduce((m, _, j) => (free(j) ? Math.max(m, like(i, j)) : m), 0),
        js = best < 1.5 ? [] : theirs.flatMap((_, j) => (free(j) && like(i, j) === best ? [j] : [])),
        lot = lots.get(js.join()) ?? [[], js];
      if (js.length) lots.set(js.join(), [[...lot[0], i], js]);
    });
    for (const [is, js] of lots.values()) if (is.length === 1 && js.length === 1 && free(js[0])) give(is[0], js[0]);
    const at = new Map(shelf.map((p, j) => [p.idProduct, j])),
      sure = now.flatMap((n, i) => (at.has(n) ? [[i, at.get(n)!]] : [])),
      before = (x: number, side: 0 | 1) => sure.filter((p) => p[side] < x).length;
    for (const [is, all] of [...lots.values()].sort((a, b) => a[1].length - b[1].length)) {
      const cards = is.filter((i) => !now[i]),
        js = all.filter(free);
      if (!cards.length || !js.length) continue;
      const usd = cards.map((i) => worth?.card(s.cards[i]) ?? 0),
        eur = js.map((j) => (worth?.product(shelf[j].idProduct) ?? 0) * 1.16),
        /** How far apart the two markets would be on this card, in powers of e. */
        odds = (x: number, y: number) => (usd[x] && eur[y] ? Math.abs(Math.log(usd[x] / eur[y])) : 0),
        dear = (v: number[]) => v.map((_, k) => k).sort((x, y) => v[x] - v[y]);
      if (cards.length === js.length) {
        // As listed, unless the prices say loudly that the versions are listed in another order. They need to say it
        // less loudly when the products aren't where the cards' numbers would put them.
        const place = js.map((j) => before(j, 1)),
          near = cards.every((i, k) => Math.abs(before(i, 0) - place[k]) <= 2),
          same = place.every((v) => v === place[0]),
          listed = cards.map((_, k) => k),
          cost = (order: number[]) => order.reduce((n, y, x) => n + odds(x, y), 0);
        let fit = listed;
        if (cards.length < 7) for (const o of orders(cards.length)) if (cost(o) < cost(fit)) fit = o;
        const swap = cost(listed) - cost(fit) > (same ? 2 : near ? 3 : 0.5);
        cards.forEach((i, k) => give(i, js[(swap ? fit : listed)[k]]));
      } else if (usd.every(Boolean) && eur.every(Boolean)) {
        // More products than cards, or fewer: those whose prices agree.
        const a = dear(usd),
          b = dear(eur);
        align(a.length, b.length, (x, y) => 10 - odds(a[x], b[y])).forEach(
          (y, x) => y >= 0 && odds(a[x], b[y]) < 1.4 && give(cards[a[x]], js[b[y]]),
        );
      }
    }
    // One card and one product left between the same two neighbours, both not a Pokémon: one card, two spellings.
    mine.forEach((_, i) => {
      if (now[i] || s.cards[i].cat === POKEMON) return;
      const a = at.get(now[i - 1] ?? 0),
        b = at.get(now[i + 1] ?? 0);
      if (a !== undefined && b === a + 2 && free(a + 1) && !theirs[a + 1].moves.length) give(i, a + 1);
    });
    s.cards.forEach((c, i) => {
      out[!was[i] ? (now[i] ? 'added' : 'none') : !now[i] ? 'dropped' : now[i] === was[i] ? 'kept' : 'moved']++;
      if (now[i] !== was[i] && (was[i] || mine[i].key !== side.get(now[i])?.key))
        out.notes.push(
          `${id(s)} ${c.num} ${c.name} [${(c.moves ?? []).join(' | ')}]: ${by.get(was[i])?.name ?? was[i]} -> ${by.get(now[i])?.name ?? 'none'}`,
        );
      for (const p of c.prints) {
        const own = p.cm && p.cm !== was[i] ? side.get(p.cm) : undefined;
        if (!own || likeness(mine[i], own, c.cat) < 1.5) p.cm = now[i];
      }
    });
  }
  return out;
}
