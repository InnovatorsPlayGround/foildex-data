import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Lang } from '../../src/lib/catalog.ts';
import { englishFromJapanese } from './japanese.ts';
import { readDataFile } from './tsdata.ts';

// Reads the two open card databases into one plain list of sets, cards and printings.
export interface SourcePrint {
  kind: string;
  tcg: number;
  cm: number;
}
export interface SourceCard {
  num: string;
  /** The number printed on it, when that is not the set's own. */
  as?: string;
  name: string;
  /** The name as printed, when that is not English. */
  native: string;
  rarity: string;
  artist: string;
  cat: number;
  type: string;
  dex: number;
  hp: number;
  /** English names of its abilities and attacks, which tell apart cards of one name. */
  moves?: string[];
  prints: SourcePrint[];
  /** Whether each picture host has it: TCGdex, pokemontcg.io, and TCGplayer (which printing's listing, from 1). */
  pics: [tcgdex: boolean, ptcg: boolean, tcgplayer: number];
}
export interface SourceSet {
  id: string;
  lang: Lang;
  name: string;
  native: string;
  series: string;
  seriesId: string;
  date: string;
  printed: number;
  code: string;
  group: number;
  ptcg: string;
  cards: SourceCard[];
  /** Only on a shelf of sealed products: the key of the card set they belong to. */
  boxOf?: string;
  /** The day the daily update found it. */
  since?: string;
}

const SKIP_SERIES = new Set(['Pokémon TCG Pocket']); // digital only, nothing to scan
const CATS = ['Pokemon', 'Trainer', 'Energy'];
export const TYPES = [
  '',
  'Colorless',
  'Darkness',
  'Dragon',
  'Fairy',
  'Fighting',
  'Fire',
  'Grass',
  'Lightning',
  'Metal',
  'Psychic',
  'Water',
];
// Japanese eras under the names English speakers know them by.
const JA_SERIES: Record<string, string> = {
  misc: 'Other',
  PMCG: 'Original',
  neo: 'Neo',
  VS: 'VS',
  web: 'Web',
  e: 'e-Card',
  ADV: 'ADV',
  PCG: 'PCG',
  DP: 'Diamond & Pearl',
  DPt: 'Platinum',
  L: 'LEGEND',
  BW: 'Black & White',
  XY: 'XY',
  SM: 'Sun & Moon',
  S: 'Sword & Shield',
  SV: 'Scarlet & Violet',
  M: 'Mega Evolution',
};
// One spelling per rarity: the sources disagree on word order and capitals.
const RARITY: Record<string, string> = {
  None: '',
  'Rare Holo': 'Holo Rare',
  'Rare Holo LV.X': 'Holo Rare LV.X',
  'Rare PRIME': 'Prime',
  'Rare Shining': 'Shining',
  'Art Rare': 'Illustration Rare',
  'Special Art Rare': 'Special Illustration Rare',
  'Super Rare Holo': 'Super Rare',
  'Rare Holo LEGEND': 'LEGEND',
  'Common Holo': 'Holo Common',
  Kagayaku: 'Radiant Rare',
  Unconfirmed: '',
};
export const rarityName = (s: string) => RARITY[s] ?? s.replace(/\b[a-z]/g, (m) => m.toUpperCase());

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory();
function splitNumber(s: string): [string, number, string] {
  const m = /^([^0-9]*)(\d+)?(.*)$/.exec(s)!;
  return [m[1], m[2] ? +m[2] : 1e9, m[3]];
}
/** Puts "TG2" before "TG10", and plain numbers before lettered ones. */
export const byNumber = (a: string, b: string) => {
  const [pa, na, sa] = splitNumber(a),
    [pb, nb, sb] = splitNumber(b);
  return pa.localeCompare(pb) || na - nb || sa.localeCompare(sb);
};

interface RawSet {
  id: string;
  lang: Lang;
  name: string;
  native: string;
  seriesId: string;
  series: string;
  date: string;
  printed: number;
  code: string;
  group: number;
  cards: { num: string; c: any }[];
}
function readTree(base: string, lang: Lang, english: Record<string, string>): RawSet[] {
  const sets: RawSet[] = [];
  for (const s of readdirSync(base).filter((d) => isDir(join(base, d)) && !SKIP_SERIES.has(d))) {
    const serie = readDataFile(join(base, `${s}.ts`));
    for (const f of readdirSync(join(base, s)).filter((x) => x.endsWith('.ts'))) {
      const dir = join(base, s, f.slice(0, -3));
      if (!isDir(dir)) continue;
      const set = readDataFile(join(base, s, f));
      const cards = readdirSync(dir)
        .filter((x) => x.endsWith('.ts'))
        .map((x) => ({ num: x.slice(0, -3), c: readDataFile(join(dir, x)) }))
        .filter((x) => x.c.name?.[lang])
        .sort((a, b) => byNumber(a.num, b.num));
      if (!cards.length) continue;
      const own: string = set.name[lang] ?? set.name.en ?? set.id,
        series: string = serie.name.en ?? serie.name[lang] ?? serie.id;
      sets.push({
        id: set.id,
        lang,
        seriesId: serie.id,
        series: lang === 'ja' ? (JA_SERIES[serie.id] ?? series) : series,
        date:
          typeof set.releaseDate === 'string'
            ? set.releaseDate
            : (set.releaseDate?.[lang] ?? Object.values(set.releaseDate ?? {})[0] ?? ''),
        name: english[set.id] ?? own,
        native: english[set.id] ? own : '',
        // Japanese cards had no collector number before 2001; the database numbers them itself.
        printed: serie.id === 'PMCG' ? -1 : (set.cardCount?.official ?? 0),
        code: lang === 'ja' ? set.id : (set.abbreviations?.official ?? set.tcgOnline ?? ''),
        group: set.thirdParty?.tcgplayer ?? 0,
        cards,
      });
    }
  }
  return sets.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** The Pokémon in a card's name: no owner, form or rule-box words. */
export const pokemonIn = (n: string) =>
  n
    .replace(
      /^(Dark|Light|Shining|Radiant|Mega|M|Primal|Alolan|Galarian|Hisuian|Paldean|Rocket's|Team Rocket's|[A-Z][\w. ]*'s)\s+/,
      '',
    )
    .replace(/(\s|-)(ex|EX|GX|V|VMAX|VSTAR|V-UNION|BREAK|LV\.X|LEGEND|Prime|★|☆|δ|◇|G|GL|FB|C|4|SP)$/g, '')
    .trim();
/** The most common plain English name printed for each Pokédex number. */
function speciesOf(en: RawSet[]): Map<number, string> {
  const votes = new Map<number, Map<string, number>>();
  for (const set of en)
    for (const { c } of set.cards)
      if (c.dexId?.length === 1) {
        const m = votes.get(c.dexId[0]) ?? new Map<string, number>(),
          n = pokemonIn(c.name.en);
        votes.set(c.dexId[0], m.set(n, (m.get(n) ?? 0) + 1));
      }
  return new Map(
    [...votes].map(([d, m]) => [d, [...m].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0]]),
  );
}

/** "holo", "reverse+pokeball", "normal~1st-edition", "holo~1st-edition^shadowless" */
function kindOf(v: any): string {
  // The source spells some of these several ways: "1st edition", "1st Edition", "1st-edition".
  const tidy = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace('nintedo', 'nintendo');
  let k: string = tidy(v.type ?? 'normal');
  if (v.foil) k += `+${tidy(v.foil)}`;
  if (v.stamp?.length) k += `~${[...new Set<string>(v.stamp.map(tidy))].sort().join('~')}`;
  if (v.subtype) k += `^${tidy(v.subtype)}`;
  if (v.size === 'jumbo') k += '!jumbo';
  return k;
}
/** Printings the open database has wrong. Base Set Machamp only came in the 2-Player Starter Set and always with the
 *  1st Edition stamp: without the shadow at first, with it later. There is no unlimited one. */
const CORRECTED: Record<string, object[]> = {
  'base1-8': [
    { type: 'holo', stamp: ['1st-edition'], thirdParty: { tcgplayer: 42425, cardmarket: 273703 } },
    {
      type: 'holo',
      stamp: ['1st-edition'],
      subtype: 'shadowless',
      thirdParty: { tcgplayer: 107004, cardmarket: 660220 },
    },
  ],
};
function printsOf(c: any, lang: Lang): SourcePrint[] {
  const tcg = c.thirdParty?.tcgplayer ?? 0,
    cm = c.thirdParty?.cardmarket ?? 0;
  let list: any[];
  if (Array.isArray(c.variants) && c.variants.length) {
    list = c.variants.filter((v: any) => !v.languages || v.languages.includes(lang));
    if (!list.length) list = c.variants;
  } else {
    const v = c.variants ?? {};
    list = [];
    if (v.normal ?? true) {
      list.push({ type: 'normal' });
      if (v.firstEdition) list.push({ type: 'normal', stamp: ['1st-edition'] });
      if (v.wPromo) list.push({ type: 'normal', stamp: ['w-promo'] });
    }
    if (v.reverse) list.push({ type: 'reverse' });
    if (v.holo) {
      list.push({ type: 'holo' });
      if (v.firstEdition) list.push({ type: 'holo', stamp: ['1st-edition'] });
    }
    if (!list.length) list.push({ type: 'normal' });
  }
  const seen = new Map<string, SourcePrint>();
  for (const v of list) {
    const p = { kind: kindOf(v), tcg: v.thirdParty?.tcgplayer ?? tcg, cm: v.thirdParty?.cardmarket ?? cm },
      twin = seen.get(p.kind);
    if (twin) {
      twin.tcg ||= p.tcg;
      twin.cm ||= p.cm;
    } else seen.set(p.kind, p);
  }
  return [...seen.values()];
}

// pokemon-tcg-data fills gaps (artist, rarity) and gives a second image host.
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/é/g, 'e')
    .replace(/[^a-z0-9]/g, '');
const ptcgId = (set: RawSet, all: { id: string; name: string }[]): string => {
  if (set.lang !== 'en') return '';
  const guess = set.id
    .replace(/^(sv|me|swsh|sm)0?(\d)/, '$1$2')
    .replace(/\.5/, 'pt5')
    .replace(/^sm3pt5$/, 'sm35')
    .replace(/^sm7pt5$/, 'sm75')
    .replace(/^swsh3pt5$/, 'swsh35')
    .replace(/^swsh4pt5sv$/, 'swsh45sv')
    .replace(/^swsh4pt5$/, 'swsh45')
    .replace(/^lc$/, 'base6')
    .replace(/^cel25cc$/, 'cel25c');
  return (all.find((p) => p.id === guess) ?? all.find((p) => norm(p.name) === norm(set.name)))?.id ?? '';
};
const short = (n: string) => n.toLowerCase().replace(/^0+(?=\d)/, '');
/** The database leaves "LV.X" and "δ" off some names. */
export const suffixed = (own: string, twin = '') =>
  /^ (LV\.X|δ)$/.test(twin.slice(own.length)) && twin.startsWith(own) ? twin : own;
function movesOf(c: any, twin: any): string[] {
  const own = [...(c.abilities ?? []), ...(c.attacks ?? [])].map((m: any) => m.name?.en).filter(Boolean);
  return own.length ? own : [...(twin?.abilities ?? []), ...(twin?.attacks ?? [])].map((m: any) => m.name);
}

/**
 * `pictured` says which cards TCGdex has a picture of, as "en:bw7-141". The second database is no longer kept up, so
 * everything also works without it.
 */
export function readSources(
  tcgdex: string,
  ptcg: string,
  pictured: Set<string>,
): { sets: SourceSet[]; species: Map<number, string> } {
  const names = JSON.parse(
      readFileSync(join(dirname(new URL(import.meta.url).pathname), '../data/ja-sets.json'), 'utf8'),
    ) as Record<string, string>,
    en = readTree(join(tcgdex, 'data'), 'en', {}),
    ja = readTree(join(tcgdex, 'data-asia'), 'ja', names),
    species = speciesOf(en),
    second = (
      existsSync(join(ptcg, 'sets/en.json')) ? JSON.parse(readFileSync(join(ptcg, 'sets/en.json'), 'utf8')) : []
    ) as { id: string; name: string }[];
  const sets = [...en, ...ja].map((set): SourceSet => {
    const pid = ptcgId(set, second),
      more = new Map<string, any>();
    if (pid)
      for (const c of JSON.parse(readFileSync(join(ptcg, `cards/en/${pid}.json`), 'utf8')))
        more.set(short(String(c.number)), c);
    return {
      ...set,
      ptcg: pid,
      cards: set.cards.map(({ num, c }): SourceCard => {
        const twin = more.get(short(num)),
          own: string = suffixed(c.name[set.lang], twin?.name),
          english = set.lang === 'ja' ? englishFromJapanese(own, c.dexId, species) : null;
        return {
          num,
          // Team Rocket's Pokémon were only "Rocket's" in the Gym sets.
          name: (set.seriesId === 'PMCG' && english?.replace(/^Team Rocket's/, "Rocket's")) || (english ?? own),
          native: english ? own : '',
          rarity: rarityName(c.rarity && c.rarity !== 'None' ? c.rarity : (twin?.rarity ?? '')),
          artist: c.illustrator ?? twin?.artist ?? '',
          cat: Math.max(0, CATS.indexOf(c.category)),
          type: TYPES.includes(c.types?.[0]) ? c.types[0] : '',
          dex: c.dexId?.[0] ?? 0,
          hp: +c.hp || 0,
          moves: movesOf(c, twin),
          prints: printsOf({ ...c, variants: CORRECTED[`${set.id}-${num}`] ?? c.variants }, set.lang),
          pics: [pictured.has(`${set.lang}:${set.id}-${num}`), !!twin, 0],
        };
      }),
    };
  });
  return { sets, species };
}
