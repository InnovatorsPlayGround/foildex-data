// Says whether there are newer prices than the ones a folder holds. TCGCSV renews its prices once a day, and asks for one
// small file to be looked at first and for the rest to be fetched only once a day. GitHub can start a run hours late, so
// there are more runs than days, and most of them end here without asking anybody anything.
//   node pipeline/due.ts <folder with the files before>
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import type { Manifest } from '../src/lib/manifest.ts';
import { updated } from './lib/tcgcsv.ts';

const file = `${process.argv[2]}/manifest.json`,
  had = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Manifest).prices : 0,
  hours = (ms: number) => Math.round(ms / 36e5);
let there = 0;
if (Date.now() - had > 23 * 36e5)
  try {
    there = await updated();
  } catch (e) {
    console.log(`::warning::${(e as Error).message}`);
  }
const due = there > had || process.env.FORCE === 'true';
console.log(
  had ? `The files here are ${hours(Date.now() - had)} hours old.` : 'There are no files yet.',
  there ? `The shop's prices are ${hours(Date.now() - there)} hours old.` : '',
  due ? 'Time for an update.' : 'Nothing to do.',
);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\n`);
// A day without news is nothing special. After a few, somebody should have a look: a failed run sends an email.
if (!due && had && Date.now() - had > 4 * 864e5) {
  console.log('::error::There has been nothing new for four days');
  process.exitCode = 1;
}
