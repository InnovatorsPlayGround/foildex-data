import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Polite fetching: one named client, a pause between requests, patient retries, and
// nothing is asked for twice. TCGCSV is a free service run by one person.
const AGENT = 'card-collection-app/1.0';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** TCGCSV asks for a tenth of a second between requests. Hosts of pictures are made for more. */
const GAP: Record<string, number> = { 'tcgcsv.com': 100 },
  next = new Map<string, number>();
async function turn(url: string) {
  const { host } = new URL(url),
    at = Math.max(Date.now(), next.get(host) ?? 0);
  next.set(host, at + (GAP[host] ?? 20));
  await sleep(at - Date.now());
}
export async function get(url: string, tries = 4): Promise<Response> {
  for (let i = 1; ; i++) {
    await turn(url);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(60000) });
      if (r.ok) return r;
      if (r.status === 404 || r.status === 403 || i >= tries)
        throw Object.assign(new Error(`${url}: ${r.status}`), { status: r.status, final: true });
      await sleep(Math.max(Number(r.headers.get('retry-after')) * 1000 || 0, 1000 * 3 ** i));
    } catch (e) {
      if ((e as { final?: boolean }).final || i >= tries) throw e;
      await sleep(1000 * 2 ** i);
    }
  }
}
export const getJson = async <T>(url: string) => (await (await get(url)).json()) as T;
/** Runs `job` over a list, a few at a time. */
export async function each<T, R>(list: T[], job: (t: T, i: number) => Promise<R>, atOnce = 4): Promise<R[]> {
  const out = new Array<R>(list.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (let i = next++; i < list.length; i = next++) out[i] = await job(list[i], i);
    }),
  );
  return out;
}
/** Keeps an answer on disk, so a re-run on the same day asks for nothing twice. */
export async function kept<T>(file: string, make: () => Promise<T>): Promise<T> {
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as T;
  const v = await make();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(v));
  return v;
}
