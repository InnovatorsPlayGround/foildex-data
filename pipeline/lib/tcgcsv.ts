import type { Lang } from '../../src/lib/catalog.ts';
import type { TcgRow } from '../../src/lib/prices.ts';
import type { Group, Product } from './match.ts';
import { get, getJson, kept } from './web.ts';

// TCGCSV's daily copy of TCGplayer: groups (sets), their listings, and prices.
// Every answer is kept in the cache folder, so a second run asks for nothing.
// It asks to be read by a script once a day, not by an app: https://tcgcsv.com/faq
const HOST = 'https://tcgcsv.com';
export const categoryOf = (lang: Lang) => (lang === 'ja' ? 85 : 3);
/** When the shop's prices were last renewed. */
export async function updated(): Promise<number> {
  const s = (await (await get(`${HOST}/last-updated.txt`)).text()).trim(),
    at = Date.parse(s);
  if (!at) throw new Error(`No time in "${s.slice(0, 60)}"`);
  return at;
}
export class Tcgcsv {
  readonly cache: string;
  constructor(cache: string) {
    this.cache = cache;
  }
  updated(): Promise<number> {
    return kept(`${this.cache}/updated.json`, updated);
  }
  groups(c: number): Promise<Group[]> {
    return kept(
      `${this.cache}/listings/${c}.json`,
      async () => (await getJson<{ results: Group[] }>(`${HOST}/tcgplayer/${c}/groups`)).results,
    );
  }
  listings(c: number, g: number): Promise<Product[]> {
    return kept(`${this.cache}/listings/${c}-${g}.json`, async () =>
      (
        await getJson<{ results: (Product & { imageCount?: number })[] }>(`${HOST}/tcgplayer/${c}/${g}/products`)
      ).results.map((p) => ({
        productId: p.productId,
        name: p.name,
        cleanName: p.cleanName,
        groupId: g,
        pictures: p.imageCount ?? 0,
        extendedData: (p.extendedData ?? [])
          .filter((e) => /^(Number|Rarity|HP|UPC|Card ?Type|Stage)$/.test(e.name))
          .map((e) => ({ name: e.name, value: e.value })),
      })),
    );
  }
  prices(day: string, c: number, g: number): Promise<TcgRow[]> {
    return kept(
      `${this.cache}/prices/${day}/${c}-${g}.json`,
      async () => (await getJson<{ results: TcgRow[] }>(`${HOST}/tcgplayer/${c}/${g}/prices`)).results,
    );
  }
}
