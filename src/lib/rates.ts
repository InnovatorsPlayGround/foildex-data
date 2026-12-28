import { dayOf, type Rates } from './money.ts';

/** Today's exchange rates. ExchangeRate-API lets everyone use them, but not pass them on: each phone asks for its own. */
export async function fetchRates(json: <T>(u: string) => Promise<T>): Promise<Rates> {
  const r = await json<{ result: string; rates: Record<string, number>; time_last_update_unix: number }>(
    'https://open.er-api.com/v6/latest/USD',
  );
  if (r.result !== 'success' || !(r.rates?.AUD > 0)) throw new Error('No exchange rates');
  return { on: dayOf(new Date(r.time_last_update_unix * 1000)), usd: r.rates };
}
