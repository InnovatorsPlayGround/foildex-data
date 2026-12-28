import { fold, ownNumber, type Lang } from '../../src/lib/catalog.ts';
import { isSpecial, parseKind, subTypes } from '../../src/lib/kinds.ts';
import {
  alike,
  fits,
  groupFor,
  isJapanese,
  isSealed,
  numberOf,
  pick,
  plain,
  type Group,
  type Product,
} from './match.ts';
import { JapaneseNames } from './japanese.ts';
import { byNumber, pokemonIn, rarityName, TYPES, type SourceCard, type SourceSet } from './sources.ts';

// The open card databases miss whole sets (most Japanese ones before 2016) and many special printings.
// TCGplayer lists them. This finds the listing of every printing already known, then turns what is
// left over into extra printings, extra cards, extra sets and shelves of sealed products.

/** One language's side of the shop: its groups, their listings, and which price rows each listing has. */
export interface Shop {
  lang: Lang;
  groups: Group[];
  listings: Map<number, Product[]>;
  rows: Map<number, string[]>;
  /** The day the lists were made. Groups without a release date carry it. */
  day: string;
}
/** A listing taken apart: "Umbreon V - 047/069 (Poke Ball Pattern)" is Umbreon V, number 047 of 069, with one mark. */
export interface Listing {
  id: number;
  name: string;
  num: string;
  of: string;
  /** What sets this printing apart from the plain card: "Poke Ball Pattern", "Staff". */
  marks: string[];
  rarity: string;
  type: string;
  hp: number;
}
const detail = (p: Product, name: RegExp) => p.extendedData?.find((e) => name.test(e.name))?.value ?? '';
/** Words that describe a printing. Anything else in brackets belongs to the card itself, such as "[Ghetsis]". */
const PRINTING =
  /holo|foil|pattern|stamp|staff|pre-?release|promo|league|championship|place|winner|jumbo|oversize|\bedition|print\b|no rarity|unnumbered|\bdeck\b|\bgym\b|celebration|(19|20)\d\d|battle|calendar|\bcup\b|challenge|worlds|\d(st|nd|rd|th)\b|campaign|magazine|center|organizer|exclusive|\bera\b|team up|set of|^(top|bottom) |^#?\d+$|series|carnival|^cl[bkl]$|participation|finalist|judge|error|tournament|gift|survey|training|copyright/i;
/** Written about a card whose name already says it, or that says nothing about it. */
const NOISE =
  /^(team plasma|supporter|special|item|stadium|trainer|basic|cl[bclv]|\w+ black star promos?|black star promos?|non-?holo)$/i;
/** Who a card such as "Boss's Orders" or "Professor's Research" shows. */
const PERSON = /^(professor \w+|giovanni|cyrus|lysandre|ghetsis|archie|maxie|guzma|corbeau|rose|volo)$/i;

/** In a line of reprints (`line`), whatever is in brackets or after a dash says which reprint it is. */
export function read(p: Product, line = false): Listing {
  const said = numberOf(p)
      .replace(/\(.*?\)/g, ' ')
      .split(' / ')[0]
      .trim(),
    inName = / - (?!(?:19|20)\d\d(?: |$))([A-Z]{0,5}\d+[a-z]?)(?:\/([A-Z\d-]+))?(?= |$)/.exec(p.name),
    m = /^([A-Z]{0,5}\s?\d+[a-z]?|[A-Z]{3})(?:\/([\w-]+))?$/.exec(said) ?? inName,
    num = (m?.[1] ?? '').replace(/\s/g, ''),
    of = m?.[2] ?? '',
    marks: string[] = [];
  let own = '';
  const rest = p.name
    .replace(/ (- )+- /g, ' - ')
    .replace(/\s*(?:\(([^)]*)\)|\[([^\]]*)\])/g, (_, a?: string, b?: string) => {
      const s = (a ?? b ?? '').trim();
      if (!s || NOISE.test(s) || /^\d+\/\d+$/.test(s)) return ' ';
      if (/^delta species$/i.test(s)) own += ' δ';
      else if (/^lv\.?\s?\w+$/i.test(s)) own += ` ${s.replace(/^lv\.?\s?/i, 'LV.')}`;
      else if (PRINTING.test(s) || (line && !PERSON.test(s))) marks.push(s);
      else own += ` ${b === undefined ? `(${s})` : `[${s}]`}`;
      return ' ';
    });
  // "Boss's Orders - 132/172 - Darkrai Deck": the number is dropped, any other tail is a mark or part of the name.
  const [head, ...tails] = rest.split(' - ').map((x) => x.trim());
  for (const t of tails)
    if (t && !/^[A-Z]{0,5}\s?\d+[a-z]?(\/[\w-]+)?$/.test(t) && plain(t) !== plain(num)) {
      if (PRINTING.test(t) || line) marks.push(t);
      else own += ` ${t}`;
    } else if (/^(19|20)\d\d$/.test(t) && t !== num) marks.unshift(t);
  return {
    id: p.productId,
    name: styled(`${head} ${own}`),
    num,
    of,
    marks,
    rarity: detail(p, /^Rarity$/),
    type: detail(p, /^Card ?Type$/),
    hp: parseInt(detail(p, /^HP$/)) || 0,
  };
}
/** TCGplayer leaves out accents and has a few slips of its own. */
export const tidy = (s: string) =>
  s
    .replace(/\{\{(?:[^|}]*\|)*([^|}]*)\}\}/g, '$1')
    .replace(/\bPokemon\b/g, 'Pokémon')
    .replace(/\bPoke (?=(Ball|Dolls?|Blower|Drawer|Healer|Radar|Vital|Pad|Kid|Maniac|Nav|Turn|Card)\b)/g, 'Poké ')
    .replace(/\bPoke(?=(gear|Nav|Park|Kyun|Stop)\b)/g, 'Poké')
    .replace(/\bPok[eé] ?dex\b/gi, 'Pokédex')
    .replace(/\bNidoran ?f\b/gi, 'Nidoran♀')
    .replace(/\bNidoran ?m\b/gi, 'Nidoran♂')
    .replace(/\bDarkess\b/g, 'Darkness')
    .replace(/[\u00ad\u200b-\u200f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** A card name the way the cards themselves are written: "Raichu-GX", "M Gengar-EX", "Mewtwo ★". */
const styled = (s: string) =>
  tidy(s.replace(/\s*-?\s*\d+\/\d+\s*$|\s+-\s?\d[\d ]*\/[A-Z-]+\s*$/, ''))
    .replace(/ -?(GX|E[Xx])\b(?=$| )/, (_, x: string) => `-${x.toUpperCase()}`)
    .replace(/^Mega (.*-EX)$/, 'M $1')
    .replace(/ Prism Star$/, ' ◇')
    .replace(/(?<!Tag Team|Neo) Star$/, ' ★');

/** TCGplayer's price rows, and the printing each one stands for. */
const ROWS: Record<string, string> = {
  Normal: 'normal',
  Holofoil: 'holo',
  'Reverse Holofoil': 'reverse',
  '1st Edition': 'normal~1st-edition',
  '1st Edition Normal': 'normal~1st-edition',
  '1st Edition Holofoil': 'holo~1st-edition',
  Unlimited: 'normal^unlimited',
  'Unlimited Holofoil': 'holo^unlimited',
};
const SHINY =
  /holo|ultra|secret|double|triple|super|hyper|art|illustration|shiny|radiant|amazing|prism|character|ace|legend/i;
/** Marks the app already has a word for. */
const KNOWN: [RegExp, string][] = [
  [/^pok[eé] ?ball pattern$/i, 'reverse+pokeball'],
  [/^master ?ball pattern$/i, 'reverse+masterball'],
  [/^energy symbol pattern$/i, 'reverse+energy'],
  [/^(dusk|love|friend|quick) ?ball pattern$/i, 'reverse+$1ball'],
  [/^team rocket pattern$/i, 'reverse+team-rocket'],
  [/^(mirror|reverse) holo(foil)?$/i, 'reverse'],
  [/^cosmos holo(foil)?$/i, 'holo+cosmos'],
  [/^cracked ice holo(foil)?$/i, 'holo+cracked-ice'],
  [/^non-?holo(foil)?$/i, 'normal'],
  [/^w[- ]stamped$/i, 'normal~w-promo'],
];
const BIG = /^(jumbo|oversized?)( card)?s?$/i;
/** What a line of reprints is called on one card, or the stamp it carries. */
const LINES: [RegExp, string][] = [
  [/^Prize Pack Series$/, '~player-rewards-program'],
  [/^World Championship Decks$/, 'World Championship deck'],
  [/^League & Championship$/, 'League promo'],
  [/^(.*) Exclusives$/, '$1 exclusive'],
  [/^(.*) Promos$/, '$1 promo'],
  [/^Miscellaneous.*$/, ''],
];
/** The printings a listing stands for, one for each of its price rows. `line` names the line of reprints it came from. */
export function kindsOf(l: Listing, rows: string[], line = ''): string[] {
  const types = rows.map((r) => ROWS[r]).filter(Boolean),
    base = [...new Set(types.length ? types : [SHINY.test(l.rarity) ? 'holo' : 'normal'])],
    named = LINES.find(([re]) => re.test(line)),
    called = named ? line.replace(named[0], named[1]) : line,
    big = BIG.test(called) || l.marks.some((m) => BIG.test(m)) ? '!jumbo' : '',
    stamp = called.startsWith('~') ? called : '',
    marks = l.marks.filter((m) => !BIG.test(m)).sort((a, b) => +/^(19|20)\d\d$/.test(b) - +/^(19|20)\d\d$/.test(a)),
    said = fold(marks.join(' ')),
    // "League promo" says nothing more once the listing itself says "League Challenge, 1st Place".
    lead = stamp || BIG.test(called) || (/^League/.test(called) && /league|championship|cup/.test(said)) ? '' : called;
  const make = (tail: (b: string) => string) => [...new Set(base.map((b) => tail(b) + big))];
  if (!marks.length && !lead) return stamp || big ? make((b) => parseKind(b).type + stamp) : base;
  if (marks.length === 1 && !lead)
    for (const [re, k] of KNOWN) {
      const m = re.exec(marks[0]);
      if (m) return [k.replace('$1', (m[1] ?? '').toLowerCase()) + stamp + big];
    }
  if (!lead && marks.every((w) => /^(pre-?release|staff)$/i.test(w)))
    return make(
      (b) => parseKind(b).type + (/pre/.test(said) ? '~pre-release' : '') + (/staff/.test(said) ? '~staff' : ''),
    );
  const text = tidy(
    [lead, ...marks]
      .filter(Boolean)
      .join(', ')
      .replace(/[+~^!"]/g, ''),
  );
  return make((b) => `${parseKind(b).type}${stamp}^${text}`);
}

const ERAS: [from: string, code: RegExp, name: string, id: string][] = [
  ['1996-01-01', /^PMCG/, 'Original', 'PMCG'],
  ['2000-01-01', /^neo/, 'Neo', 'neo'],
  ['2001-07-01', /^VS/, 'VS', 'VS'],
  ['2001-10-01', /^web/, 'Web', 'web'],
  ['2001-12-01', /^E\d/, 'e-Card', 'e'],
  ['2003-01-01', /^ADV/, 'ADV', 'ADV'],
  ['2004-03-01', /^PCG/, 'PCG', 'PCG'],
  ['2006-11-01', /^DP(?!t)/, 'Diamond & Pearl', 'DP'],
  ['2008-10-01', /^(Pt|DPt)/, 'Platinum', 'DPt'],
  ['2009-10-01', /^(L\d|LL|L-P|CS1)/, 'LEGEND', 'L'],
  ['2010-12-01', /^(BW|BK|HS)/, 'Black & White', 'BW'],
  ['2013-10-01', /^(XY|CP\d)/, 'XY', 'XY'],
  ['2016-11-01', /^(SM|sm)/, 'Sun & Moon', 'SM'],
  ['2019-11-01', /^[Ss]([^VvMm]|$)/, 'Sword & Shield', 'S'],
  ['2023-01-01', /^SV/, 'Scarlet & Violet', 'SV'],
  ['2025-08-01', /^[Mm]/, 'Mega Evolution', 'M'],
];
/** The era of a Japanese group: the one its name starts with, or its code's when that is next to its date's, or its date's. */
function eraOf(name: string, code: string, date: string) {
  const at = ERAS.findLastIndex(([from]) => from <= date),
    byName = ERAS.find((e) => name.startsWith(`${e[2]} Era`)),
    byCode = code ? ERAS.findIndex((e) => e[1].test(code)) : -1;
  return byName ?? (byCode >= 0 && Math.abs(byCode - at) <= 1 ? ERAS[byCode] : ERAS[at]);
}
const letters = (s: string) => /^[a-z]+(?=\d)/i.exec(s)?.[0].toLowerCase(),
  codeOf = (g: Group) => /^([A-Za-z0-9+&-]{1,9}):\s+(.+)$/.exec(g.name);
/** The latest known set numbered like this English group: "ME07: …" follows me06. */
const kinOf = (g: Group, known: SourceSet[]) => {
  const l = letters(codeOf(g)?.[1] ?? '');
  return l ? known.findLast((s) => s.lang === 'en' && s.seriesId && letters(s.id) === l) : undefined;
};
/**
 * An empty set for a group no known set stands for: its code, name and era are read from the group's name. A new English
 * set joins the era of the sets numbered like it, under the id the databases will most likely give it: "ME07" is me07.
 */
export function newSet(
  g: Group,
  lang: Lang,
  list: Listing[],
  taken: Set<string>,
  today = '',
  known: SourceSet[] = [],
): SourceSet {
  const published = (g.publishedOn ?? '').slice(0, 10),
    date = published && published !== today ? published : /^Vending Machine/.test(g.name) ? '1998' : '',
    promo = lang === 'ja' ? /^([A-Za-z]{1,4}(?:-P)?)(?: Promotional cards|-P\b:?\s*(.*))$/i.exec(g.name) : null,
    m = codeOf(g),
    code = promo ? (/^([A-Za-z]{1,4}-P)\b/.exec(g.name)?.[1] ?? promo[1]) : (m?.[1] ?? ''),
    era = lang === 'ja' && date ? eraOf(g.name, code, date) : null,
    kin = lang === 'en' ? kinOf(g, known) : undefined,
    totals = new Map<number, number>();
  for (const l of list) if (/^\d+$/.test(l.of) && /^\d/.test(l.num)) totals.set(+l.of, (totals.get(+l.of) ?? 0) + 1);
  const [printed, times] = [...totals].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  let id = kin ? code.toLowerCase() : code ? code.replace(/\+/g, 'p').replace(/[^\w.-]/g, '') : `g${g.groupId}`;
  if (taken.has(id)) id = `g${g.groupId}`;
  taken.add(id);
  return {
    id,
    lang,
    name: promo ? `${/-P$/.test(code) && era ? era[2] : code} Promos` : tidy(m?.[2] ?? g.name),
    native: '',
    series: era?.[2] ?? kin?.series ?? 'Other',
    seriesId: era?.[3] ?? kin?.seriesId ?? '',
    date,
    printed: times > list.length * 0.3 ? printed : 0,
    code: (kin && g.abbreviation) || code,
    group: g.groupId,
    ptcg: '',
    cards: [],
  };
}

/** Finds the card a listing is another printing of, by its number, total and name. */
class Shelves {
  private by = new Map<string, [SourceSet, SourceCard][]>();
  constructor(sets: SourceSet[]) {
    sets.forEach((s) => this.add(s));
  }
  add(s: SourceSet) {
    for (const c of s.cards) {
      const n = plain(c.num);
      if (!/\d/.test(n)) continue;
      const k = /[A-Z]/.test(n) ? n : `${n}/${s.printed}`,
        l = this.by.get(k);
      if (l) l.push([s, c]);
      else this.by.set(k, [[s, c]]);
    }
  }
  find(l: Listing, date: string): [SourceSet, SourceCard] | undefined {
    const n = plain(l.num);
    if (!/\d/.test(n)) return undefined;
    const near = (this.by.get(/[A-Z]/.test(n) ? n : `${n}/${Number(l.of)}`) ?? []).filter(
        ([, c]) => !isJapanese(c.name) && fits(l.name, c.name),
      ),
      day = Date.parse(date) || 0,
      away = (s: SourceSet) => Math.abs((Date.parse(s.date) || 0) - day);
    return near.sort((a, b) => away(a[0]) - away(b[0]))[0];
  }
}
/** How much of a set can be found among some listings, by number and name. */
function overlap(cards: SourceCard[], list: Listing[]): number {
  const by = new Map<string, Listing[]>();
  for (const l of list) if (l.num) by.set(plain(l.num), [...(by.get(plain(l.num)) ?? []), l]);
  const named = cards.filter((c) => !isJapanese(c.name));
  if (named.length < 5) return 0;
  return named.filter((c) => by.get(plain(c.num))?.some((l) => alike(l.name, c.name) >= 0.5)).length / named.length;
}

/** Makes a card's ordinary printings agree with the price rows of its listing: adds a missing reverse holo, calls a holo
 *  a holo, and puts it ahead of a "normal" one that nobody sells. The first printing is the one people are offered. */
export function squareUp(c: SourceCard, rows: (id: number) => string[]): number {
  let n = 0;
  const plainPrints = c.prints.filter((p) => p.tcg && !isSpecial(p.kind));
  for (const id of new Set(plainPrints.map((p) => p.tcg))) {
    const have = rows(id),
      mine = plainPrints.filter((p) => p.tcg === id);
    for (const r of have) {
      const kind = ROWS[r];
      if (!kind || mine.some((p) => subTypes(p.kind).includes(r)) || c.prints.some((p) => p.kind === kind)) continue;
      const wrong = mine.find((p) => /^(normal|holo)$/.test(p.kind) && !subTypes(p.kind).some((s) => have.includes(s)));
      if (wrong) wrong.kind = kind;
      else {
        const p = { kind, tcg: id, cm: mine[0].cm };
        mine.push(p);
        c.prints.splice(c.prints.indexOf(mine[0]) + mine.length - 1, 0, p);
      }
      n++;
    }
  }
  const [first] = c.prints,
    sold = (p: { kind: string; tcg: number }) => subTypes(p.kind).some((s) => rows(p.tcg).includes(s)),
    same = c.prints.filter((p) => p.tcg && p.tcg === first?.tcg && !isSpecial(p.kind));
  if (first?.kind === 'normal' && !sold(first) && same.some((p) => p.kind === 'holo' && sold(p))) {
    const end = c.prints.indexOf(same.at(-1)!);
    c.prints.splice(end, 0, c.prints.shift()!);
    n++;
  }
  return n;
}
/** Sets whose cards print a number but no total, whatever the databases count. */
const NO_TOTAL = /Black Star Promos$| Energy$/;
/**
 * Checks a set's printed total against its listings. Corrects it when most agree on another, and notes the number on
 * cards that carry their own, as reprints of older cards do: "4/102" in Celebrations.
 */
export function asPrinted(s: SourceSet, numberOn: (c: SourceCard) => string): number {
  if (NO_TOTAL.test(s.name)) {
    s.printed = 0;
    return 0;
  }
  const said = new Map<SourceCard, [num: string, total: number]>(),
    totals = new Map<number, number>();
  for (const c of s.cards) {
    const m = /^([A-Z!?]{0,5}\d{0,3}[a-z]?)\/(\d{1,3})$/.exec(numberOn(c));
    if (!m) continue;
    said.set(c, [m[1], Number(m[2])]);
    totals.set(Number(m[2]), (totals.get(Number(m[2])) ?? 0) + 1);
  }
  const [total, times] = [...totals].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  if (s.printed > 0 && total !== s.printed && times >= 5 && times > s.cards.length * 0.6 && totals.size < 4)
    s.printed = total;
  const own = [...said].filter(
    ([c, [n, t]]) => t !== s.printed || plain(n) !== plain(ownNumber(c.num)) || !/\d/.test(n), // "A/28"
  );
  // One or two that differ in a whole set are the shop's slips.
  if (s.printed < 0 || (s.printed > 0 && own.length < 3)) return 0;
  for (const [c, [n, t]] of own) c.as = `${n.replace(/^0+(?=\d)/, '')}/${t}`;
  return own.length;
}
const slug = (s: string) => fold(s).replace(/ /g, '-');
/** Adds a listing to a card as one more printing, or gives it to a printing that had no listing. */
function addPrints(c: SourceCard, l: Listing, rows: string[], line = ''): number {
  let n = 0;
  const own = c.prints.find((p) => !p.tcg && parseKind(p.kind).stamps.some((s) => l.marks.some((m) => slug(m) === s)));
  if (own) {
    own.tcg = l.id;
    return 1;
  }
  for (const k of kindsOf(l, rows, line)) {
    const same = c.prints.find((p) => p.kind === k);
    if (!same) c.prints.push({ kind: k, tcg: l.id, cm: 0 });
    else if (!same.tcg) same.tcg = l.id;
    else continue;
    n++;
  }
  return n;
}
/** Makes cards of listings: those with the same number and name are printings of one card. */
export function toCards(
  list: Listing[],
  rows: (id: number) => string[],
  taken: Set<string>,
  dexOf: (name: string) => number,
): SourceCard[] {
  const cards = new Map<string, SourceCard>();
  // Plain listings first, so a card is named and described by its ordinary printing.
  for (const l of [...list].sort((a, b) => a.marks.length - b.marks.length || a.id - b.id)) {
    const key = `${plain(l.num)}|${fold(l.name)}`,
      c = cards.get(key);
    if (c) {
      addPrints(c, l, rows(l.id));
      continue;
    }
    let num = l.num || `_${l.id}`;
    for (let k = 2; taken.has(num); k++) num = `${l.num}_${k}`;
    taken.add(num);
    const type = TYPES.includes(l.type) ? l.type : '',
      energy = /energy/i.test(l.type) || (!l.hp && !l.type && /\bEnergy$/.test(l.name)),
      cat = type || l.hp ? 0 : energy ? 2 : 1;
    cards.set(key, {
      num,
      name: l.name,
      native: '',
      rarity: rarityName(l.rarity),
      artist: '',
      cat,
      type,
      dex: cat ? 0 : dexOf(l.name),
      hp: l.hp,
      prints: kindsOf(l, rows(l.id)).map((kind) => ({ kind, tcg: l.id, cm: 0 })),
      pics: [false, false, 0],
    });
  }
  return [...cards.values()];
}

export interface Report {
  [k: string]: number | string[];
}
/** Finds listings for every printing in `sets` and adds what the databases lack. Returns the added sets and what happened. */
export function extend(
  sets: SourceSet[],
  shop: Shop,
  species: Map<number, string>,
): { added: SourceSet[]; boxes: SourceSet[]; report: Report } {
  const home = new Map<number, Product>(),
    rows = (id: number) => shop.rows.get(id) ?? [],
    isCard = (p: Product) => !isSealed(p) && !/\bcode card\b/i.test(p.name),
    cardsIn = new Map([...shop.listings].map(([g, l]) => [g, l.filter(isCard)])),
    report: Record<string, number> = {},
    count = (k: string, n = 1) => (report[k] = (report[k] ?? 0) + n),
    notes: string[] = [],
    dex = new Map([...species].map(([d, n]) => [fold(n), d])),
    dexOf = (n: string) => dex.get(fold(pokemonIn(n))) ?? 0;
  for (const l of shop.listings.values()) for (const p of l) home.set(p.productId, p);

  // Which group holds each set.
  const groupOf = new Map([...home].map(([id, p]) => [id, p.groupId])),
    used = new Set<number>(),
    free = () => shop.groups.filter((g) => !used.has(g.groupId) && cardsIn.get(g.groupId)?.length);
  for (const s of sets) {
    const known = [...new Set(s.cards.flatMap((c) => c.prints.map((p) => p.tcg)))].filter((id) => home.has(id));
    s.group = groupFor(s, known, groupOf, shop.groups) ?? (shop.listings.has(s.group) ? s.group : 0);
    if (s.group) used.add(s.group);
  }
  for (const s of sets.filter((x) => !x.group)) {
    const [best] = free()
      .map((g) => ({
        g,
        share: overlap(
          s.cards,
          cardsIn.get(g.groupId)!.map((p) => read(p)),
        ),
      }))
      .sort((a, b) => b.share - a.share);
    if (best && best.share >= 0.6) {
      s.group = best.g.groupId;
      used.add(s.group);
      notes.push(`${s.lang}:${s.id} is "${best.g.name}" (${Math.round(best.share * 100)}% of its cards)`);
    } else notes.push(`${s.lang}:${s.id} has no group`);
  }
  // A group can hold part of a set, such as a Radiant Collection numbered RC1 to RC25 inside a larger one.
  const parts = new Map<SourceSet, number[]>(),
    before = new Shelves(sets);
  for (const g of free()) {
    const list = cardsIn.get(g.groupId)!,
      hits = new Map<SourceSet, number>();
    for (const p of list) {
      const s = before.find(read(p), g.publishedOn ?? '')?.[0];
      if (s) hits.set(s, (hits.get(s) ?? 0) + 1);
    }
    const [top] = [...hits].sort((a, b) => b[1] - a[1]);
    if (!top || top[1] < Math.max(5, list.length * 0.9)) continue;
    parts.set(top[0], [...(parts.get(top[0]) ?? []), g.groupId]);
    used.add(g.groupId);
    notes.push(`"${g.name}" is part of ${top[0].lang}:${top[0].id}`);
  }

  // The databases' oldest Japanese sets were translated by machine and back: no artists, no ids, and names like
  // "growl" for Growlithe. Where the shop lists the whole set, its listings make better cards.
  for (const s of sets) {
    const list = cardsIn.get(s.group) ?? [];
    if (
      s.lang !== 'ja' ||
      s.cards.length < 5 ||
      list.length < s.cards.length * 0.95 ||
      s.cards.some((c) => c.artist || c.prints.some((p) => p.cm))
    )
      continue;
    s.cards = toCards(
      list.map((p) => read(p)),
      rows,
      new Set(),
      dexOf,
    ).sort((a, b) => byNumber(a.num, b.num));
    // Cards older than the e-Card era carry no collector number.
    if (s.cards.filter((c) => /^\d/.test(c.num)).length < s.cards.length / 2) s.printed = -1;
    count('sets rebuilt from listings');
    notes.push(`${s.lang}:${s.id} ${s.name} rebuilt: ${s.cards.length} cards`);
  }

  // Which listing each printing is. A source id is dropped when its listing is plainly another card.
  const claimed = new Set<number>();
  for (const s of sets) {
    const list = [s.group, ...(parts.get(s) ?? [])].flatMap((g) => cardsIn.get(g) ?? []),
      by = new Map<string, Product[]>();
    for (const p of list) {
      const n = plain(numberOf(p));
      if (n) by.set(n, [...(by.get(n) ?? []), p]);
    }
    for (const c of s.cards) {
      const ordinary = new Set(c.prints.filter((p) => !isSpecial(p.kind)).map((p) => p.tcg));
      for (const p of c.prints) {
        const at = home.get(p.tcg);
        if (!at) {
          if (p.tcg) count('ids no longer listed');
          p.tcg = 0;
          continue;
        }
        const n = plain(read(at).num);
        if (!fits(at.cleanName ?? at.name, c.name) && !fits(read(at).name, c.name)) {
          count('ids of another card');
          notes.push(`${s.lang}:${s.id}-${c.num} ${c.name} ≠ ${at.name}`);
          p.tcg = 0;
        } else if (
          n &&
          n !== plain(c.num) &&
          !isJapanese(c.name) &&
          by.get(plain(c.num))?.some((x) => fits(x.cleanName ?? x.name, c.name))
        ) {
          count('ids of another number');
          p.tcg = 0;
        } else if (isSpecial(p.kind) && ordinary.has(p.tcg)) p.tcg = 0; // borrowed from the plain card
      }
      if (c.prints.some((p) => !p.tcg) && list.length) {
        const hits = pick(c, list);
        for (const p of c.prints)
          if (!p.tcg && hits.has(p.kind) && !(isSpecial(p.kind) && ordinary.has(hits.get(p.kind)!))) {
            p.tcg = hits.get(p.kind)!;
            count('listings found');
          }
      }
      for (const p of c.prints) if (p.tcg) claimed.add(p.tcg);
      count('printings squared with their price rows', squareUp(c, rows));
      const named = shop.lang === 'ja' && c.prints.map((p) => home.get(p.tcg)).find((p) => p);
      if (named) {
        // What the shop calls a Japanese card beats a name worked out from its Pokédex number.
        const name = read(named).name.replace(/ \((C|U|R|HR)\)$/, '');
        if (isJapanese(c.name)) c.native = c.name;
        if (fold(name) !== fold(c.name)) count('names from listings');
        c.name = name;
      }
    }
  }

  // Listings nothing claimed. In a group that is mostly one set they are its other printings, or cards the databases
  // lack. In mixed groups, reprints of known cards become printings of those and the rest becomes a set of its own.
  const left = (g: number) => cardsIn.get(g)?.filter((p) => !claimed.has(p.productId)) ?? [],
    added: SourceSet[] = [],
    ids = new Set(sets.map((s) => s.id)),
    lineOf = (g: Group) => tidy(g.name.replace(/ (Cards|Products)$/i, '')),
    print = (c: SourceCard, l: Listing, line: string, what: string) => {
      const k = addPrints(c, l, rows(l.id), line);
      count(k ? what : 'the same printing twice', k || 1);
      if (!k) notes.push(`twice: ${c.name} ${c.num}, listing ${l.id} ${home.get(l.id)!.name}`);
    };
  const mixed: Group[] = free(),
    /** Listings numbered out of another total than their set's, kept until every set is known. */
    strays: [SourceSet, Group, Product][] = [],
    owners = new Map<number, SourceSet[]>();
  for (const s of sets)
    for (const g of [s.group, ...(parts.get(s) ?? [])]) if (g) owners.set(g, [...(owners.get(g) ?? []), s]);
  for (const g of shop.groups) {
    const mine = (owners.get(g.groupId) ?? []).sort((a, b) => b.cards.length - a.cards.length),
      rest = new Map<SourceSet, Listing[]>();
    if (!mine.length) continue;
    if (mine.reduce((n, s) => n + s.cards.length, 0) < cardsIn.get(g.groupId)!.length * 0.3) {
      mixed.push(g);
      continue;
    }
    for (const p of left(g.groupId)) {
      const l = read(p),
        n = plain(l.num),
        c = mine.flatMap((s) =>
          s.cards.filter((x) => (n ? plain(x.num) === n && fits(l.name, x.name) : fold(x.name) === fold(l.name))),
        )[0];
      if (c) print(c, l, '', 'other printings');
      else if (l.of && before.find(l, g.publishedOn ?? ''))
        print(before.find(l, g.publishedOn ?? '')![1], l, '', 'reprints');
      else {
        const s = mine.find((x) => x.printed === Number(l.of)) ?? mine[0];
        if (/^\d+$/.test(l.of) && s.printed && Number(l.of) !== s.printed) strays.push([s, g, p]);
        else rest.set(s, [...(rest.get(s) ?? []), l]);
      }
    }
    for (const [s, list] of rest) {
      const more = toCards(list, rows, new Set(s.cards.map((c) => c.num)), dexOf);
      count('cards added to known sets', more.length);
      s.cards = [...s.cards, ...more].sort((a, b) => byNumber(a.num, b.num));
    }
  }
  const shelves = new Shelves(sets),
    /** The newest sets go first: reprints and promos of their cards are in the other groups. */
    next = (g: Group) => shop.lang === 'en' && !!kinOf(g, sets);
  for (const g of mixed.sort((a, b) => Number(next(b)) - Number(next(a)) || a.groupId - b.groupId)) {
    const list = left(g.groupId);
    if (!list.length) continue;
    const twins = list.map((p) => shelves.find(read(p, true), g.publishedOn ?? '')?.[1]),
      // A Japanese deck may repeat a set's cards, but one or two look-alikes are only chance.
      reprints = twins.filter(Boolean).length / list.length > (shop.lang === 'en' ? 0.1 : 0.5),
      own = (reprints ? list.filter((_, i) => !twins[i]) : list).map((p) => read(p, reprints));
    if (reprints) list.forEach((p, i) => twins[i] && print(twins[i], read(p, true), lineOf(g), 'reprints'));
    if (!own.length) continue;
    const s = newSet(g, shop.lang, own, ids, shop.day, sets);
    s.cards = toCards(own, rows, new Set(), dexOf).sort((a, b) => byNumber(a.num, b.num));
    if (next(g)) shelves.add(s);
    added.push(s);
    count('new sets');
    count('cards in new sets', s.cards.length);
  }

  const last = new Shelves([...sets, ...added]),
    lost = new Map<SourceSet, Listing[]>();
  for (const [s, g, p] of strays) {
    const l = read(p),
      twin = last.find(l, g.publishedOn ?? '')?.[1];
    if (twin) print(twin, l, '', 'reprints');
    else lost.set(s, [...(lost.get(s) ?? []), l]);
  }
  for (const [s, list] of lost) {
    const more = toCards(list, rows, new Set(s.cards.map((c) => c.num)), dexOf);
    count('cards added to known sets', more.length);
    s.cards = [...s.cards, ...more].sort((a, b) => byNumber(a.num, b.num));
  }

  // Everything else a group lists is a sealed product. Where sets share a group, the largest gets them.
  const owner = new Map<number, SourceSet>(),
    every = [...sets, ...added];
  for (const s of [...every].sort((a, b) => a.cards.length - b.cards.length))
    for (const g of [s.group, ...(parts.get(s) ?? [])]) if (g) owner.set(g, s);
  const boxes = new Map<string, SourceSet>();
  for (const g of shop.groups)
    for (const p of shop.listings.get(g.groupId) ?? []) {
      if (!isSealed(p)) continue;
      const s = owner.get(g.groupId),
        key = s ? `${s.lang}:${s.id}` : `${shop.lang}:other`;
      let shelf = boxes.get(key);
      if (!shelf)
        boxes.set(
          key,
          (shelf = {
            ...(s ?? {
              lang: shop.lang,
              name: 'Other sealed products',
              series: 'Sealed',
              seriesId: '',
              date: '1996-01-01',
              code: '',
              group: 0,
            }),
            id: s ? `box-${s.id}` : 'box-other',
            native: '',
            printed: 0,
            ptcg: '',
            boxOf: key,
            cards: [],
          }),
        );
      shelf.cards.push({
        num: String(p.productId),
        name: p.name,
        native: '',
        rarity: '',
        artist: '',
        cat: 3,
        type: '',
        dex: 0,
        hp: 0,
        prints: [{ kind: 'sealed', tcg: p.productId, cm: 0 }],
        pics: [false, false, 1],
      });
      count('sealed products');
    }
  if (shop.lang === 'ja') {
    // Cards of sets that name most artists were typed in from the real thing, so both their names can be trusted.
    const names = new JapaneseNames(
      sets
        .filter((s) => s.cards.filter((c) => c.artist).length > s.cards.length / 2)
        .flatMap((s) => s.cards.filter((c) => c.native && !isJapanese(c.name))),
      species.values(),
      fold,
    );
    for (const s of every)
      for (const c of s.cards) {
        const english = isJapanese(c.name) ? names.english(c.name) : '';
        if (english) {
          c.native = c.name;
          c.name = english;
          count('names from cards called the same');
        } else if (!c.native && !isJapanese(c.name) && (c.native = names.of(c.name)))
          count('Japanese names worked out');
      }
  }
  for (const s of every)
    count(
      'cards with a number of their own',
      asPrinted(s, (c) => {
        const p = home.get(
          (c.prints.find((x) => x.tcg && !isSpecial(x.kind)) ?? c.prints.find((x) => x.tcg))?.tcg ?? 0,
        );
        return p ? numberOf(p).replace(/\s*\(.*?\)/g, '') : '';
      }),
    );
  // The first printing whose listing has a picture can stand in for the card's own.
  for (const s of every)
    for (const c of s.cards) c.pics[2] = c.prints.findIndex((p) => (home.get(p.tcg)?.pictures ?? 0) > 0) + 1;
  return { added, boxes: [...boxes.values()], report: { ...report, notes } };
}
