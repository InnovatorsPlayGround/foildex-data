// A printing is written `type[+foil][~stamp…][^variant][!size]`, for example
// `normal~w-promo` or `holo~1st-edition^shadowless`. This turns it into words.
// A variant with capitals is the shop's own description, shown as it is.
export interface Kind {
  type: string;
  foil: string;
  stamps: string[];
  variant: string;
  size: string;
}

export function parseKind(k: string): Kind {
  const m = /^([a-z0-9-]+)(?:\+([^~^!]+))?((?:~[^~^!]+)*)(?:\^([^!]+))?(?:!(.+))?$/.exec(k);
  return m
    ? {
        type: m[1],
        foil: m[2] ?? '',
        stamps: m[3] ? m[3].slice(1).split('~') : [],
        variant: m[4] ?? '',
        size: m[5] ?? '',
      }
    : { type: 'normal', foil: '', stamps: [], variant: '', size: '' };
}

const TYPE: Record<string, string> = {
  normal: 'Normal',
  holo: 'Holo',
  reverse: 'Reverse holo',
  lenticular: 'Lenticular',
  metal: 'Metal',
  sealed: 'Sealed',
};
const WORDS: Record<string, string> = {
  '1st-edition': '1st Edition',
  'w-promo': 'W stamp',
  wotc: 'WotC stamp',
  'pre-release': 'Prerelease',
  staff: 'Staff',
  winner: 'Winner',
  unlimited: 'Unlimited',
  shadowless: 'Shadowless',
  'no-rarity': 'No rarity symbol',
  'no-e-reader': 'No e-Reader strip',
  '1999-2000-copyright': '1999–2000 UK print',
  '1st-movie': 'First Movie stamp',
  '1st-movie-inverted': 'Inverted First Movie stamp',
  pokeball: 'Poké Ball foil',
  masterball: 'Master Ball foil',
  loveball: 'Love Ball foil',
  friendball: 'Friend Ball foil',
  quickball: 'Quick Ball foil',
  duskball: 'Dusk Ball foil',
  'team-rocket': 'Team Rocket foil',
  cosmos: 'Cosmos foil',
  'pokemon-center': 'Pokémon Center stamp',
  'pokemon-center-ny': 'Pokémon Center NY stamp',
  'set-logo': 'Set logo stamp',
  'play-pokemon': 'Play! Pokémon stamp',
  'player-rewards-program': 'Prize Pack stamp',
  mcdonalds: 'McDonald’s stamp',
  'eb-games': 'EB Games stamp',
  gamestop: 'GameStop stamp',
  'toys-r-us': 'Toys “R” Us stamp',
};
const say = (s: string) => {
  const t = /[A-Z]/.test(s) ? s : s.replace(/-/g, ' '); // the shop's own words keep their hyphens
  return t[0].toUpperCase() + t.slice(1);
};
const title = (s: string) =>
  s
    .replace(/^pokemon|(?<=-)pokemon/g, 'pokémon')
    .split('-')
    .map((w) => (w === 'or' ? w : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
/** World Championship decks are reprints signed by the player whose deck it was. */
const PLAYERS = new Set(
  'jason-klaczynski david-cohen michael-pramawat tsubasa-nakamura chris-fulop dylan-lefavour yuta-komatsuda takashi-yoneda jimmy-ballard michael-gonzalez stephen-silvestro reed-weichler miska-saari jeremy-scharff-kim jun-hasebe mychael-bryan kevin-nguyen jason-martinez tsuguyoshi-yamato hiroki-yano tom-roos yuka-furusawa jeremy-maron akira-miyazaki paul-atanassov ross-cawthon tristan-robinson gustavo-wada curran-hill christopher-kan igor-costa zachary-bokhari shuto-itagaki chase-moloney'.split(
    ' ',
  ),
);

export function kindLabel(k: string): string {
  const p = parseKind(k),
    out: string[] = [];
  for (const s of p.stamps)
    out.push(
      WORDS[s] ??
        (PLAYERS.has(s) ? `${title(s)} deck` : /error|edition|stamp|promo$/.test(s) ? say(s) : `${title(s)} stamp`),
    );
  if (p.variant) out.push(WORDS[p.variant] ?? say(p.variant));
  if (p.foil) out.push(WORDS[p.foil] ?? `${say(p.foil)} foil`);
  if (p.size) out.push(p.size === 'jumbo' ? 'Jumbo' : say(p.size));
  if (p.type !== 'normal' && !(p.foil && p.type === 'holo') && !/holo$/i.test(p.variant))
    out.push(out.length ? (TYPE[p.type]?.toLowerCase() ?? p.type) : (TYPE[p.type] ?? say(p.type)));
  return (
    out
      .join(', ')
      .replace(', holo', ' holo')
      .replace(', reverse holo', ' reverse holo')
      .replace(' foil reverse', ' reverse') || 'Normal'
  );
}

/** The TCGplayer price rows that can describe this printing, best first. */
export function subTypes(k: string): string[] {
  const p = parseKind(k),
    first = p.stamps.includes('1st-edition');
  if (p.type === 'sealed') return ['Normal', 'Holofoil', 'Unlimited'];
  if (p.type === 'reverse') return ['Reverse Holofoil'];
  if (p.type !== 'normal') return first ? ['1st Edition Holofoil'] : ['Holofoil', 'Unlimited Holofoil'];
  return first ? ['1st Edition'] : ['Normal', 'Unlimited'];
}

/** Stamps and errors that make a printing its own product, so the plain card's price must not be used for it. */
export const isSpecial = (k: string) => {
  const p = parseKind(k);
  return p.stamps.some((s) => s !== '1st-edition') || !!p.size || !!p.foil || /error|missing|[A-Z]/.test(p.variant);
};
export const isFoil = (k: string) => !/^(normal|sealed)/.test(k);
