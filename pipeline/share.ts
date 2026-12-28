// Puts a day's files on the branch `data`, as all there is on it. Phones read manifest.json there, which names the commit
// with the rest, so they never mix the files of two days.
//   node pipeline/share.ts <folder with the new files> <git folder that has the branch as it was> [where to send it]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Catalog, type RawCatalog } from '../src/lib/catalog.ts';
import type { Manifest } from '../src/lib/manifest.ts';
import type { PricePack } from '../src/lib/prices.ts';

const [folder, repo, to = 'origin'] = process.argv.slice(2);
if (!folder || !repo) throw new Error('usage: share.ts <new files> <git folder> [remote]');
const out = resolve(folder),
  env: NodeJS.ProcessEnv = { ...process.env, GIT_DIR: join(resolve(repo), '.git'), GIT_WORK_TREE: out },
  who = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };
for (const k of ['AUTHOR', 'COMMITTER'])
  Object.assign(env, { [`GIT_${k}_NAME`]: who.name, [`GIT_${k}_EMAIL`]: who.email });
// Through the environment, so that the key is on no command line.
if (process.env.TOKEN)
  Object.assign(env, {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${process.env.TOKEN}`).toString('base64')}`,
  });
const git = (...args: string[]) => execFileSync('git', args, { cwd: out, env, encoding: 'utf8' }).trim(),
  read = <T>(f: string) => JSON.parse(readFileSync(join(out, f), 'utf8')) as T;

const cat = new Catalog(read<RawCatalog>('catalog.json')),
  prices = read<PricePack>('prices.json'),
  manifest = read<Manifest>('manifest.json'),
  long = (d: string) =>
    new Date(`${d.padEnd(10, '-01')}T00:00Z`).toLocaleDateString('en-AU', {
      timeZone: 'UTC',
      day: d.length > 7 ? 'numeric' : undefined,
      month: 'long',
      year: 'numeric',
    }),
  number = (n: number) => n.toLocaleString('en-AU'),
  sets = cat.sets.filter((s) => !s.boxOf && s.size),
  found = sets.filter((s) => s.since).sort((a, b) => b.since.localeCompare(a.since)),
  title = `Cards and prices of ${long(prices.day)}`;
writeFileSync(
  join(out, 'README.md'),
  `# ${title}

Made by the daily update on the [main branch](../../tree/main), where everything is explained. There is only ever one day here.

| File | What's in it |
|---|---|
| \`manifest.json\` | What there is, from when, and the commit to read it from |
| \`catalog.json\` | ${number(cat.cards)} cards in ${number(sets.length)} sets, and ${number(cat.size - cat.cards)} sealed products |
| \`prices.json\` | ${number(prices.tcg.id.length)} prices from TCGplayer and ${number(prices.cm.id.length)} from Cardmarket |
| \`market.json\`, \`days/\` | TCGplayer's market prices alone, of this day and the last seven |
| \`history/\` | The market prices of each set over time, renewed every seven days |
| \`index.bin\`, \`looks/\`, \`looks.json\` | 128 numbers for each card's picture, for the scanner: all together, by set, and their fingerprints |

${
  found.length
    ? `Sets that came in by themselves:\n\n${found
        .slice(0, 20)
        .map((s) => `- ${long(s.since)}: ${s.name} (${s.lang === 'ja' ? 'Japanese, ' : ''}${number(s.size)} cards)`)
        .join('\n')}\n`
    : 'No set has come in by itself yet.\n'
}`,
);

git('read-tree', '--empty');
git('add', '--all', '.');
const first = git('commit-tree', git('write-tree'), '-m', title);
manifest.commit = first;
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest));
git('add', 'manifest.json');
const last = git('commit-tree', git('write-tree'), '-p', first, '-m', `Say where to read them: ${first.slice(0, 7)}`);
for (let i = 1; ; i++)
  try {
    git('push', '--quiet', '--force', to, `${last}:refs/heads/data`);
    break;
  } catch (e) {
    if (i === 4) throw e;
    await new Promise((r) => setTimeout(r, 15000 * i));
  }
console.log(`${title} are on the branch "data", in ${first}`);
