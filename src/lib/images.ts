import { SEALED, type Card } from './catalog.ts';
/** Places a card's picture can come from, best first. Only those known to have it. */
export function pictures(c: Card, size: 'small' | 'large'): string[] {
  const s = c.set,
    big = size === 'large',
    out: string[] = [],
    listing = c.cat === SEALED ? c.prints[0] : c.prints[(c.pic >> 2) - 1];
  if (c.pic & 1)
    out.push(
      `https://assets.tcgdex.net/${s.lang}/${encodeURIComponent(s.seriesId)}/${encodeURIComponent(s.id)}/${encodeURIComponent(c.num)}/${big ? 'high' : 'low'}.webp`,
    );
  if (c.pic & 2)
    out.push(`https://images.pokemontcg.io/${s.ptcg}/${c.num.replace(/^0+(?=\d)/, '')}${big ? '_hires' : ''}.png`);
  if (listing)
    out.push(`https://tcgplayer-cdn.tcgplayer.com/product/${listing.tcg}_${big ? 'in_1000x1000' : '200w'}.jpg`);
  return out;
}
