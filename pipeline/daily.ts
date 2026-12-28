// Makes the day's files for the app from the ones before: the card list with any new sets, prices and their history,
// and how each card looks to the scanner. Nothing is written unless everything adds up.
//   node pipeline/daily.ts <tcgdex cards-database> <pokemon-tcg-data> <folder with the files before> <new folder> [cache]
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Catalog, SEALED, type Card, type RawCatalog } from '../src/lib/catalog.ts';
import type { HistoryPack } from '../src/lib/history.ts';
import { fileName, SHORT, type LookList, type Manifest, type Market } from '../src/lib/manifest.ts';
import { dayNumber } from '../src/lib/money.ts';
import type { PricePack } from '../src/lib/prices.ts';
import { fetchRates } from '../src/lib/rates.ts';
import { DIM } from '../src/scan/engine.ts';
import { ask, gather } from './lib/cards.ts';
import { doubts } from './lib/checks.ts';
import { likeness, Looks, photo } from './lib/look.ts';
import { pack } from './lib/pack.ts';
import {
  bySet,
  dayRows,
  dropFarFetched,
  mergeHistory,
  packPrices,
  regroup,
  rowsKnown,
  unpackDay,
  wanted,
  type DayRows,
} from './lib/packs.ts';
import { steady } from './lib/steady.ts';
import { Tcgcsv } from './lib/tcgcsv.ts';
import { each, getJson } from './lib/web.ts';

const [tcgdex, ptcg, before, out, cache = '.cache'] = process.argv.slice(2);
if (!tcgdex || !ptcg || !before || !out)
  throw new Error('usage: daily.ts <tcgdex dir> <pokemon-tcg-data dir> <files before> <new folder> [cache]');
const read = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T,
  filesIn = (dir: string) => (existsSync(`${before}/${dir}`) ? readdirSync(`${before}/${dir}`) : []),
  sha = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex'),
  warn = (s: string) => console.log(`::warning::${s}`),
  DAY = 864e5,
  /** How many new pictures to look at in one go. What is left waits for tomorrow. */
  MOST = 4000,
  /** The histories take the new days this often. Rewriting them all every day would make the repository huge. */
  WEEK = 7;

// ---- What there was, and what the shops say now ----
const old = new Catalog(read<RawCatalog>(`${before}/catalog.json`)),
  oldIndex = new Int8Array(readFileSync(`${before}/index.bin`)),
  oldPrices = read<PricePack>(`${before}/prices.json`),
  past = new Map(filesIn('history').map((f) => [f.slice(0, -5), read<HistoryPack>(`${before}/history/${f}`)]));
if (oldIndex.length !== old.size * DIM) throw new Error('The old index does not match the old card list');
const server = new Tcgcsv(cache),
  updated = await server.updated(),
  day = new Date(updated).toISOString().slice(0, 10),
  today = dayNumber(day),
  now = Date.now(),
  shops = await ask(server, day),
  euro = await fetchRates(getJson).then(
    (r) => 1 / r.usd.EUR,
    () => 1.1, // Only to tell a silly asking price from a real one.
  );
/** The days since the histories were renewed, each in the file it had then. */
const recent = new Map<number, DayRows>(),
  kept: string[] = [];
for (const f of filesIn('days')) {
  const d = dayNumber(f.slice(0, 10));
  if (d >= today || today - d > WEEK) continue;
  recent.set(d, unpackDay(read<Market>(`${before}/days/${f}`)));
  kept.push(f);
}
recent.set(today, dayRows(shops.rows));

// ---- The card list ----
interface List {
  cat: Catalog;
  /** Where a card was in the old list. */
  was(c: Card): number | undefined;
  note: string;
}
const same: List = { cat: old, was: (c) => c.i, note: 'The card list stays as it was.' };
async function newList(): Promise<List> {
  const legacy = existsSync(join(ptcg, 'sets/en.json')),
    known = rowsKnown(shops.rows, past.values(), oldPrices, today),
    { all, boxes } = await gather(tcgdex, ptcg, shops, known, cache);
  if (!legacy) console.log('The second card database is not there. What it said before is kept.');
  const s = steady(old, all, boxes, {
      at: now,
      today: day,
      legacy,
      rows: (id) => known.get(id) ?? [],
      products: new Set(shops.europe!.products.map((p) => p.idProduct)),
    }),
    raw = pack([...all, ...boxes], [...(old.raw.moved ?? []), ...s.moved], now),
    cat = new Catalog(raw),
    fresh = s.fresh.map((f) => `${f.name} (${f.cards.length})`).join(', ') || 'none';
  console.log(
    `${s.moved.length} moves, ${s.renumbered} numbers put back, ${s.carried.length} kept that are on no list any more, new sets: ${fresh}`,
  );
  if (process.env.NOTES)
    console.log([...s.moved.map((m) => `${m[1]} -> ${m[2]}`), ...s.carried.map((c) => `kept ${c}`)].join('\n'));
  /** The list without its dates, to see whether anything in it is different. */
  const said = (r: RawCatalog) => JSON.stringify({ ...r, built: '', at: 0 }),
    added = cat.size - s.was.size,
    better = [...s.was].filter(([id, i]) => {
      const a = cat.find(id)!,
        b = old.card(i);
      return a.pic !== b.pic || a.artist !== b.artist || a.rarity !== b.rarity || a.name !== b.name;
    }).length;
  // Phones fetch a new list when there is one. New cards are worth it at once, and so are many improvements. A few
  // corrections wait until the list is a week old.
  if (said(raw) === said(old.raw) || (!added && better <= 50 && now - (old.raw.at ?? 0) < 6.5 * DAY)) return same;
  return { cat, was: (c) => s.was.get(c.id), note: `A new card list: ${added} more, ${better} better` };
}

// ---- Everything that goes with a list ----
const looks = await Looks.open();
async function make({ cat, was }: List) {
  const changed = cat !== old,
    far = dropFarFetched(cat, shops.rows, shops.europe?.guide ?? [], euro),
    fresh = packPrices(day, shops.rows, shops.europe?.guide ?? [], shops.europe?.on ?? '', wanted(cat)),
    // Without an answer from Cardmarket its last prices stay, and keep their date.
    prices: PricePack = { ...fresh, cm: shops.europe ? fresh.cm : oldPrices.cm, at: updated },
    { subs, tcg } = prices,
    market: Market = { v: 1, at: updated, subs, id: tcg.id, sub: tcg.sub, mk: tcg.mk };

  // How new cards look to the scanner.
  const index = new Int8Array(cat.size * DIM),
    row = (i: number) => index.subarray(i * DIM, i * DIM + DIM),
    oldRow = (i: number) => oldIndex.subarray(i * DIM, i * DIM + DIM),
    todo: number[] = [];
  for (let i = 0; i < cat.size; i++) {
    const c = cat.card(i),
      w = was(c);
    if (w !== undefined) row(i).set(oldRow(w));
    if (c.cat === SEALED || !c.pic) continue;
    // The first database has the best scans. When it gets one of a card only the shop had a picture of, look again.
    if (!row(i).some(Boolean) || (w !== undefined && c.pic & 1 && !(old.card(w).pic & 1))) todo.push(i);
  }
  const seen = new Map<string, Set<string>>(),
    shown = new Map<number, [is: string, row: Int8Array]>();
  await each(
    todo.slice(0, MOST),
    async (i) => {
      const p = await photo(cat.card(i)),
        r = p && looks.of(p.pixels);
      if (!r) return;
      seen.set(p.is, (seen.get(p.is) ?? new Set()).add(cat.card(i).name));
      shown.set(i, [p.is, r]);
    },
    6,
  );
  // One picture for several different cards is a stand-in that says "no picture yet".
  let looked = 0;
  for (const [i, [is, r]] of shown)
    if (seen.get(is)!.size < 3) {
      row(i).set(r);
      looked++;
    }
  console.log(`${todo.length} pictures to look at, ${looked} recognised`);

  // Each set's prices over time.
  const products = new Map<string, Set<number>>();
  for (let i = 0; i < cat.size; i++) {
    const c = cat.card(i),
      name = fileName(c.set.file),
      s = products.get(name) ?? new Set<number>();
    for (const p of c.prints) if (p.tcg) s.add(p.tcg);
    products.set(name, s);
  }
  const reach = Math.max(0, ...[...past.values()].map((p) => p.from + (p.days.at(-1) ?? 0))),
    renew = today - reach >= WEEK,
    history = regroup(past, products),
    news = new Map<string, Map<number, DayRows>>();
  for (const [d, m] of recent)
    for (const [key, own] of bySet(cat, m)) {
      const name = fileName(key);
      if (renew || !history.has(name)) news.set(name, (news.get(name) ?? new Map<number, DayRows>()).set(d, own));
    }
  for (const [name, add] of news) history.set(name, mergeHistory(history.get(name) ?? null, add, today));

  console.log(
    `${day}: ${cat.cards} cards in ${cat.sets.filter((s) => !s.boxOf).length} sets, ${cat.size - cat.cards} sealed products, ${prices.tcg.id.length} TCGplayer and ${prices.cm.id.length} Cardmarket prices, ${far} silly asking prices left out, ${history.size} histories`,
  );
  const since = old.raw.at ?? 0,
    wrong = doubts({ old, cat, since, oldPrices, prices, oldIndex, index, alike, read: shops.read });
  return { cat, changed, prices, market, index, history, reach: renew ? today : reach, renew, wrong };
}
// The same picture must give the same numbers as always, or the scanner would no longer know its cards.
const known: number[] = [];
for (let k = 0; known.length < 12 && k < 400; k++) {
  const i = (k * 7919 + today) % old.cards;
  if (old.card(i).pic & 1 && oldIndex.subarray(i * DIM, i * DIM + DIM).some(Boolean)) known.push(i);
}
const alike = (
  await each(known, async (i) => {
    const p = await photo(old.card(i)),
      r = p && looks.of(p.pixels);
    return r ? likeness(r, oldIndex.subarray(i * DIM, i * DIM + DIM)) : null;
  })
).filter((v) => v !== null);
console.log(`${alike.length} known pictures are ${alike.length ? Math.min(...alike).toFixed(3) : '?'} alike`);

// Prices don't have to wait for a card list that can't be made, or one that looks wrong.
let list = await newList().catch((e: Error) => {
    warn(`There is no new card list: ${e.message}`);
    return same;
  }),
  made = await make(list);
if (made.wrong.length && list !== same) {
  made.wrong.forEach(warn);
  warn('The new card list is not fit to be used, so the old one stays');
  list = same;
  made = await make(list);
}
if (made.wrong.length) {
  for (const w of made.wrong) console.log(`::error::${w}`);
  throw new Error('These files are not fit to be used, so the old ones stay');
}

// ---- Write it down ----
const files: Manifest['files'] = {},
  { cat, index } = made,
  write = (name: string, body: string | Uint8Array) => {
    writeFileSync(join(out, name), body);
    files[name] = { size: Buffer.byteLength(body), sha: sha(body) };
  };
for (const d of ['history', 'looks', 'days']) mkdirSync(join(out, d), { recursive: true });
write('catalog.json', made.changed ? JSON.stringify(cat.raw) : readFileSync(`${before}/catalog.json`));
write('prices.json', JSON.stringify(made.prices));
write('market.json', JSON.stringify(made.market));
write('index.bin', new Uint8Array(index.buffer));
const parts: LookList = {};
for (const s of cat.sets) {
  if (s.boxOf || !s.size) continue;
  const part = new Uint8Array(index.buffer, s.first * DIM, s.size * DIM);
  parts[s.key] = sha(part).slice(0, SHORT);
  writeFileSync(join(out, 'looks', `${fileName(s.key)}.bin`), part);
}
write('looks.json', JSON.stringify(parts));
for (const [name, p] of made.history) writeFileSync(join(out, 'history', `${name}.json`), JSON.stringify(p));
for (const f of kept) copyFileSync(`${before}/days/${f}`, join(out, 'days', f));
writeFileSync(join(out, 'days', `${day}.json`), JSON.stringify(made.market));
const manifest: Manifest = {
  v: 1,
  prices: updated,
  list: cat.raw.at ?? 0,
  history: made.reach,
  net: sha(readFileSync('public/engine/embed.bbn')).slice(0, SHORT),
  cards: cat.cards,
  files,
};
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest));
console.log(list.note);
if (made.renew) console.log('The price histories have been renewed.');
