import { edits, fold } from '../../src/lib/catalog.ts';
import { isSpecial, parseKind } from '../../src/lib/kinds.ts';

// TCGCSV lists every TCGplayer product by group (a set). The card list knows most product
// ids already; this finds the rest by set, number and name.
export interface Group {
  groupId: number;
  name: string;
  abbreviation?: string | null;
  publishedOn?: string;
}
export interface Product {
  productId: number;
  name: string;
  cleanName?: string;
  groupId: number;
  pictures?: number;
  extendedData?: { name: string; value: string }[];
}

export const numberOf = (p: Product) => p.extendedData?.find((e) => e.name === 'Number')?.value ?? '';
/** The part of a collector number that identifies the card: "087/063" is 87, "TG01/TG30" is TG1. */
export const plain = (n: string) =>
  n
    .split('/')[0]
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/(^|[A-Z])0+(?=\d)/g, '$1');
const words = (s: string) =>
  new Set(
    fold(s.replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b\d+(\/\d+)?\b/g, ' '))
      .split(' ')
      .filter((w) => w.length > 1 || /[a-z]/.test(w)),
  );
/** How much of the shorter name is found in the other: 1 when one contains the other. */
export function alike(a: string, b: string): number {
  const x = words(a),
    y = words(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.min(x.size, y.size);
}
/** What sets this product apart from the plain card, such as "Master Ball Pattern". */
export const extra = (p: Product) =>
  [...p.name.matchAll(/[([]([^)\]]*)[)\]]/g)]
    .map((m) => fold(m[1]))
    .filter((s) => s && !/^\d+$/.test(s))
    .join(' ');

/** Booster boxes, tins and other products that are not a single card. Online code cards are left out. */
export const isSealed = (p: Product) =>
  !p.extendedData?.some((e) => /^(Number|Rarity|HP)$/.test(e.name)) && !/\bcode card\b/i.test(p.name);

/** Which group holds each set: the one most of its known products are in, else the one that shares its code or name. */
export function groupFor(
  set: { id: string; name: string; code: string; date: string },
  known: number[],
  home: Map<number, number>,
  groups: Group[],
): number | undefined {
  const votes = new Map<number, number>();
  for (const id of known) {
    const g = home.get(id);
    if (g) votes.set(g, (votes.get(g) ?? 0) + 1);
  }
  const top = [...votes].sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= Math.min(3, known.length)) return top[0];
  const code = fold(set.id).replace(/ /g, ''),
    named = groups.filter((g) => {
      const [head] = g.name.split(':');
      return (
        fold(g.abbreviation ?? '').replace(/ /g, '') === code ||
        (g.name.includes(':') && fold(head).replace(/ /g, '') === code)
      );
    });
  if (named.length === 1) return named[0].groupId;
  const day = Date.parse(set.date),
    near = groups.filter(
      (g) =>
        alike(g.name.replace(/^[^:]*:/, ''), set.name) === 1 &&
        (!g.publishedOn || !day || Math.abs(Date.parse(g.publishedOn) - day) < 120 * 864e5),
    );
  return near.length === 1 ? near[0].groupId : undefined;
}
/** The parts of a card that matching looks at. */
export interface Named {
  num: string;
  name: string;
  prints: { kind: string }[];
}
const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;
export const isJapanese = (s: string) => JAPANESE.test(s);
/** Whether a listing's name can be this card's: most words agree, or it is a slip of the keyboard away. */
export const fits = (name: string, card: string) =>
  isJapanese(card) || alike(name, card) >= 0.5 || edits(fold(name), fold(card), 3) < 3;
const STAMPS: [RegExp, RegExp][] = [
  [/poke ?ball/, /pokeball/],
  [/master ?ball/, /masterball/],
  [/energy symbol/, /\+energy/],
  [/love ball/, /loveball/],
  [/friend ball/, /friendball/],
  [/quick ball/, /quickball/],
  [/dusk ball/, /duskball/],
  [/team rocket pattern/, /\+team-rocket/],
  [/\bw stamped/, /w-promo/],
  [/1st edition/, /1st-edition/],
  [/shadowless/, /shadowless/],
  [/prerelease/, /pre-?release/],
  [/staff/, /staff/],
  [/cosmos|crosshatch|cracked/, /cosmos|crosshatch|cracked/],
  [/jumbo|oversize/, /jumbo/],
];
/** The product for each printing of a card, from products already known to be in its set. */
export function pick(card: Named, inSet: Product[]): Map<string, number> {
  const mine = plain(card.num),
    named = isJapanese(card.name) ? null : card.name,
    near = inSet
      .filter((p) => plain(numberOf(p)) === mine)
      .map((p) => ({ p, fit: named ? alike(p.cleanName ?? p.name, named) : 1 })),
    best = Math.max(0, ...near.map((n) => n.fit)),
    out = new Map<string, number>();
  let same = near.filter((n) => n.fit === best && best >= 0.5).map((n) => n.p);
  // Early Japanese sets have no collector numbers, so go by name when only one listing has it.
  if (!same.length && named)
    same = inSet.filter(
      (p) => !numberOf(p).includes('/') && fold(p.cleanName ?? p.name).replace(/ \d+$/, '') === fold(named),
    );
  if (!same.length) return out;
  const plainOnes = same.filter((p) => !extra(p)),
    base = plainOnes.length === 1 ? plainOnes[0] : same.length === 1 ? same[0] : undefined;
  for (const print of card.prints) {
    const k = parseKind(print.kind),
      marks = print.kind.toLowerCase(),
      want = STAMPS.filter(([, kind]) => kind.test(marks));
    if (want.length) {
      const hit = same.filter((p) => want.every(([text]) => text.test(extra(p))));
      if (hit.length === 1) out.set(print.kind, hit[0].productId);
      else if (base && k.stamps.length === 1 && k.stamps[0] === '1st-edition') out.set(print.kind, base.productId);
    } else if (base && (!isSpecial(print.kind) || card.prints.length === 1)) out.set(print.kind, base.productId);
  }
  return out;
}
