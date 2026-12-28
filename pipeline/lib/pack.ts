import type { Move, RawCatalog } from '../../src/lib/catalog.ts';
import { TYPES, type SourceSet } from './sources.ts';

class Table {
  list: string[];
  private at = new Map<string, number>();
  constructor(...first: string[]) {
    this.list = first;
    first.forEach((s, i) => this.at.set(s, i));
  }
  add(s: string): number {
    let i = this.at.get(s);
    if (i === undefined) this.at.set(s, (i = this.list.push(s) - 1));
    return i;
  }
}

/** Packs the sets into the columns src/lib/catalog.ts reads. */
export function pack(sets: SourceSet[], moved: Move[] = [], at = Date.now()): RawCatalog {
  const names = new Table(''),
    rarities = new Table(''),
    artists = new Table(''),
    kinds = new Table(),
    series = new Table(),
    cards: RawCatalog['cards'] = {
      set: [],
      num: [],
      name: [],
      alt: [],
      rar: [],
      art: [],
      cat: [],
      typ: [],
      dex: [],
      hp: [],
      pic: [],
      vn: [],
      vk: [],
      vt: [],
      vc: [],
    };
  const as: Record<string, string> = {};
  const out: RawCatalog['sets'] = sets.map((s, i) => {
    for (const c of s.cards) {
      if (c.as) as[cards.set.length] = c.as;
      cards.set.push(i);
      cards.num.push(c.num);
      cards.name.push(names.add(c.name));
      cards.alt.push(names.add(c.native));
      cards.rar.push(rarities.add(c.rarity));
      cards.art.push(artists.add(c.artist));
      cards.cat.push(c.cat);
      cards.typ.push(Math.max(0, TYPES.indexOf(c.type)));
      cards.dex.push(c.dex);
      cards.hp.push(c.hp);
      cards.pic.push((c.pics[0] ? 1 : 0) + (c.pics[1] ? 2 : 0) + 4 * c.pics[2]);
      cards.vn.push(c.prints.length);
      for (const p of c.prints) {
        cards.vk.push(kinds.add(p.kind));
        cards.vt.push(p.tcg);
        cards.vc.push(p.cm);
      }
    }
    return {
      id: s.id,
      l: s.lang,
      n: s.name,
      o: s.native || undefined,
      s: series.add(s.series),
      sd: s.seriesId,
      d: s.date,
      p: s.printed,
      t: s.cards.length,
      c: s.code || undefined,
      g: s.group || undefined,
      x: s.ptcg || undefined,
      b: s.boxOf,
      f: s.since || undefined,
    };
  });
  return {
    v: 1,
    built: new Date(at).toISOString().slice(0, 10),
    at,
    moved: moved.length ? moved : undefined,
    names: names.list,
    rarities: rarities.list,
    artists: artists.list,
    kinds: kinds.list,
    series: series.list,
    types: TYPES,
    sets: out,
    as,
    cards,
  };
}
