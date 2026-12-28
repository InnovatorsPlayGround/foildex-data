import { fold, mover, type Catalog } from '../../src/lib/catalog.ts';
import type { PricePack } from '../../src/lib/prices.ts';

// Nobody watches the daily update, so it has to notice by itself when a source sends half an answer or nonsense.
export interface Outcome {
  old: Catalog;
  cat: Catalog;
  /** The moment the old list was made: its ids are from then. */
  since: number;
  oldPrices: PricePack | null;
  prices: PricePack;
  oldIndex: Int8Array;
  index: Int8Array;
  /** How alike pictures of known cards are to what is remembered of them. */
  alike: number[];
  read: { groups: number; listings: number };
}
/** Every reason not to use the new files. */
export function doubts(o: Outcome): string[] {
  const out: string[] = [],
    { old, cat } = o,
    go = mover(cat.raw.moved, o.since),
    ids = new Set<string>();
  for (let i = 0; i < cat.size; i++) ids.add(cat.card(i).id);
  if (ids.size !== cat.size) out.push(`${cat.size - ids.size} cards share their id with another`);
  let lost = 0,
    moved = 0,
    renamed = 0;
  for (let i = 0; i < old.size; i++) {
    const c = old.card(i),
      id = go?.(c.id) ?? c.id;
    if (!ids.has(id)) {
      lost++;
      continue;
    }
    if (id !== c.id) moved++;
    if (c.cat !== 3 && fold(cat.find(id)!.name) !== fold(c.name)) renamed++;
  }
  if (lost) out.push(`${lost} cards are gone`);
  if (moved > 3000) out.push(`${moved} cards have another id`);
  if (renamed > 600) out.push(`${renamed} cards have another name`);
  if (cat.cards < old.cards * 0.99) out.push(`only ${cat.cards} cards, there were ${old.cards}`);
  const links = (c: Catalog, k: 'vt' | 'vc') => c.raw.cards[k].reduce((n, v) => n + Number(v > 0), 0);
  for (const [k, name] of [
    ['vt', 'TCGplayer'],
    ['vc', 'Cardmarket'],
  ] as const) {
    const was = links(old, k),
      now = links(cat, k);
    if (now < was * 0.98) out.push(`only ${now} printings are linked to ${name}, there were ${was}`);
  }
  const n = { tcg: o.prices.tcg.id.length, cm: o.prices.cm.id.length };
  if (n.tcg < 20000 || n.cm < 10000) out.push(`too few prices: ${n.tcg} and ${n.cm}`);
  if (o.oldPrices) {
    const was = { tcg: o.oldPrices.tcg.id.length, cm: o.oldPrices.cm.id.length };
    if (n.tcg < was.tcg * 0.95 || n.cm < was.cm * 0.95)
      out.push(`too few prices: ${n.tcg} and ${n.cm}, there were ${was.tcg} and ${was.cm}`);
    for (const [name, a, b] of [
      ['TCGplayer', american(o.oldPrices), american(o.prices)],
      ['Cardmarket', european(o.oldPrices), european(o.prices)],
    ] as const) {
      const steps = [...b]
          .flatMap(([k, v]) => (a.has(k) && v >= 200 ? [Math.log(v / a.get(k)!)] : []))
          .sort((x, y) => x - y),
        middle = steps[steps.length >> 1] ?? 0;
      if (steps.length > 500 && Math.abs(middle) > 0.12)
        out.push(`${name} prices are ${Math.round((Math.exp(middle) - 1) * 100)}% off yesterday's as a whole`);
    }
  }
  const filled = (x: Int8Array) => {
      let k = 0;
      for (let i = 0; i < x.length; i += 128) if (x.subarray(i, i + 128).some(Boolean)) k++;
      return k;
    },
    was = filled(o.oldIndex),
    now = filled(o.index);
  if (now < was * 0.995) out.push(`the scanner would know ${now} cards by sight, it knew ${was}`);
  const mid = [...o.alike].sort((a, b) => a - b)[o.alike.length >> 1];
  if (o.alike.length > 3 && mid < 0.97) out.push(`known cards look different: ${mid.toFixed(3)}`);
  if (!o.read.groups || !o.read.listings) out.push('the shop lists nothing');
  return out;
}
/** Every price the file holds, by product and printing. */
function american(p: PricePack): Map<string, number> {
  const m = new Map<string, number>();
  let id = 0;
  p.tcg.id.forEach((gap, i) => {
    id += gap;
    if (p.tcg.mk[i]) m.set(`${id}:${p.subs[p.tcg.sub[i]]}`, p.tcg.mk[i]);
  });
  return m;
}
function european(p: PricePack): Map<string, number> {
  const m = new Map<string, number>();
  let id = 0;
  p.cm.id.forEach((gap, i) => {
    id += gap;
    if (p.cm.tr[i]) m.set(String(id), p.cm.tr[i]);
  });
  return m;
}
