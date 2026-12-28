// Gathers every English and Japanese Pokémon card and sealed product, their printings, and the marketplace ids needed to
// price each one, from the open card databases and the shops' own lists.
import type { Lang } from '../../src/lib/catalog.ts';
import { subTypes } from '../../src/lib/kinds.ts';
import type { TcgRow } from '../../src/lib/prices.ts';
import { relink, type Product } from './cardmarket.ts';
import { extend, type Shop } from './extend.ts';
import type { MarketRow } from './packs.ts';
import { readSources, type SourceSet } from './sources.ts';
import { categoryOf, Tcgcsv } from './tcgcsv.ts';
import { each, getJson, kept } from './web.ts';

const LANGS: Lang[] = ['en', 'ja'],
  CARDMARKET = 'https://downloads.s3.cardmarket.com/productCatalog';

/** What both shops say on one day. */
export interface Day {
  shops: Shop[];
  /** TCGplayer's prices. */
  rows: TcgRow[];
  /** Cardmarket's prices and its list of single cards. Nothing if they could not be had. */
  europe: { on: string; guide: MarketRow[]; products: Product[] } | null;
  /** How much there was to read, to notice when half of it is missing. */
  read: { groups: number; listings: number };
}
export async function ask(server: Tcgcsv, day: string): Promise<Day> {
  const out: Day = { shops: [], rows: [], europe: null, read: { groups: 0, listings: 0 } },
    { cache } = server;
  for (const lang of LANGS) {
    const c = categoryOf(lang),
      shop: Shop = { lang, day, groups: await server.groups(c), listings: new Map(), rows: new Map() };
    out.shops.push(shop);
    await each(shop.groups, async ({ groupId: g }) => {
      const list = await server.listings(c, g);
      shop.listings.set(g, list);
      out.read.groups++;
      out.read.listings += list.length;
      for (const r of await server.prices(day, c, g)) out.rows.push(r);
    });
  }
  try {
    const { products } = await kept(`${cache}/products/cardmarket-${day}.json`, () =>
        getJson<{ products: Product[] }>(`${CARDMARKET}/productList/products_singles_6.json`),
      ),
      { createdAt, priceGuides } = await kept(`${cache}/prices/${day}/cardmarket.json`, () =>
        getJson<{ createdAt: string; priceGuides: MarketRow[] }>(`${CARDMARKET}/priceGuide/price_guide_6.json`),
      );
    if (!products?.length || !priceGuides?.length) throw new Error('Cardmarket lists nothing');
    out.europe = { on: createdAt?.slice(0, 10) || day, guide: priceGuides, products };
  } catch (e) {
    console.log(`::warning::${(e as Error).message}`);
  }
  return out;
}

/**
 * The card sets, English ones first, oldest first, and a shelf of sealed products for each. `tcgdex` and `ptcg` are copies
 * of the two databases; the second may be missing. `rows` are the price rows each listing has or had.
 */
export async function gather(
  tcgdex: string,
  ptcg: string,
  day: Day,
  rows: Map<number, string[]>,
  cache: string,
): Promise<{ all: SourceSet[]; boxes: SourceSet[] }> {
  if (!day.europe) throw new Error('New cards wait until Cardmarket can be asked for them too');
  const pictured = new Set<string>();
  for (const lang of LANGS)
    for (const c of await kept(`${cache}/tcgdex-${lang}.json`, () =>
      getJson<{ id: string; image?: string }[]>(`https://api.tcgdex.net/v2/${lang}/cards`),
    ))
      if (c.image) pictured.add(`${lang}:${c.id}`);
  const { sets, species } = readSources(tcgdex, ptcg, pictured),
    all: SourceSet[] = [],
    boxes: SourceSet[] = [],
    sold = new Map<number, Map<string, number>>();
  for (const r of day.rows) {
    const m = sold.get(r.productId) ?? new Map<string, number>();
    sold.set(r.productId, m.set(r.subTypeName, r.marketPrice ?? r.lowPrice ?? 0));
  }
  for (const shop of day.shops) {
    const { lang } = shop,
      known = sets.filter((s) => s.lang === lang),
      { added, boxes: shelf, report } = extend(known, { ...shop, rows }, species);
    all.push(...[...known, ...added].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)));
    boxes.push(...shelf);
    const { notes, ...numbers } = report;
    console.log(lang === 'en' ? 'English:' : 'Japanese:', JSON.stringify(numbers));
    if (process.env.NOTES) console.log((notes as string[]).join('\n'));
  }
  const euros = new Map(day.europe.guide.map((g) => [g.idProduct, g.avg30 || g.trend || 0])),
    { notes, homes, ...links } = relink(all, day.europe.products, {
      card: ({ prints: [p] }) => {
        const m = sold.get(p.tcg);
        return m?.get(subTypes(p.kind).find((s) => m.has(s)) ?? [...m.keys()][0]) ?? 0;
      },
      product: (i) => euros.get(i) ?? 0,
    });
  console.log(`Cardmarket: ${homes.size} sets,`, JSON.stringify(links));
  if (process.env.NOTES) console.log(notes.join('\n'));
  return { all, boxes };
}
