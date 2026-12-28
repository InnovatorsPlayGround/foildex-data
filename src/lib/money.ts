export interface Rates {
  on: string;
  usd: Record<string, number>;
} // how much one US dollar buys

const LOCALE: Record<string, string> = {
  AUD: 'en-AU',
  USD: 'en-US',
  EUR: 'en-IE',
  GBP: 'en-GB',
  NZD: 'en-NZ',
  CAD: 'en-CA',
  JPY: 'ja-JP',
  SGD: 'en-SG',
  CHF: 'de-CH',
  SEK: 'sv-SE',
  BRL: 'pt-BR',
  MXN: 'es-MX',
};
export const CURRENCIES = Object.keys(LOCALE);
/** The way of writing amounts that goes with a currency: "en-AU". */
export const localeOf = (cur: string) => LOCALE[cur] ?? 'en-AU';
const cache = new Map<string, Intl.NumberFormat>();
function formatter(cur: string, digits: number, sign: boolean) {
  const key = cur + digits + sign;
  let f = cache.get(key);
  if (!f)
    cache.set(
      key,
      (f = new Intl.NumberFormat(localeOf(cur), {
        style: 'currency',
        currency: cur,
        currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        signDisplay: sign ? 'exceptZero' : 'auto',
      })),
    );
  return f;
}
/** `round` drops cents on big amounts so tiles stay readable. */
export function money(v: number | null | undefined, cur: string, o: { sign?: boolean; round?: boolean } = {}): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '–';
  const digits = cur === 'JPY' || (o.round && Math.abs(v) >= 1000) ? 0 : 2;
  return formatter(cur, digits, !!o.sign).format(v);
}
export const percent = (v: number, digits = 1) => `${(Math.abs(v) * 100).toFixed(Math.abs(v) >= 1 ? 0 : digits)}%`;
export function convert(v: number, from: string, to: string, r: Rates): number {
  return from === to ? v : (v / (r.usd[from] ?? 1)) * (r.usd[to] ?? 1);
}

/** Reads what a person types: "$1,250.50", "1250", "12,5". */
export function parseMoney(s: string): number | undefined {
  let t = s.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(t)) return undefined;
  const comma = t.lastIndexOf(','),
    dot = t.lastIndexOf('.');
  if (comma > dot && (dot >= 0 || t.length - comma - 1 !== 3)) t = t.replace(/\./g, '').replace(',', '.');
  const v = Number(t.replace(/,/g, ''));
  return Number.isFinite(v) ? v : undefined;
}

// Days are plain local calendar days; no time zones sneak in.
export const dayOf = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayNumber = (day: string) =>
  Math.round(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 864e5);
export const fromDayNumber = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10);
export function niceDay(day: string, year = true): string {
  if (/^\d{4}$/.test(day)) return day;
  if (!/^\d{4}-\d\d-\d\d/.test(day)) return '';
  return new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...(year ? { year: 'numeric' } : {}),
  });
}
/** A moment the way people say it: "today, 7:06 am", "28 Dec, 7:06 am". */
export function niceMoment(ms: number, now = new Date()): string {
  const day = dayOf(new Date(ms)),
    ago = dayNumber(dayOf(now)) - dayNumber(day),
    time = new Date(ms).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
  return `${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : niceDay(day, day.slice(0, 4) !== dayOf(now).slice(0, 4))}, ${time}`;
}
