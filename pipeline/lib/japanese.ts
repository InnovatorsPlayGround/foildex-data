// English names for Japanese cards. TCGdex only carries the printed Japanese
// name, so we rebuild the English one from the Pokédex number plus the owner,
// form and rule-box words printed around it.
const OWNERS: Record<string, string> = {
  ロケット団の: "Team Rocket's",
  カスミの: "Misty's",
  タケシの: "Brock's",
  マチスの: "Lt. Surge's",
  エリカの: "Erika's",
  キョウの: "Koga's",
  ナツメの: "Sabrina's",
  カツラの: "Blaine's",
  サカキの: "Giovanni's",
  マグマ団の: "Team Magma's",
  アクア団の: "Team Aqua's",
  Nの: "N's",
  リーリエの: "Lillie's",
  ホップの: "Hop's",
  ナンジャモの: "Iono's",
  ヒビキの: "Ethan's",
  シロナの: "Cynthia's",
  ダイゴの: "Steven's",
  マリィの: "Marnie's",
  オーキド博士の: "Professor Oak's",
  ワタルの: "Lance's",
  イブキの: "Clair's",
  ツクシの: "Bugsy's",
  アカネの: "Whitney's",
  マツバの: "Morty's",
  シジマの: "Chuck's",
  ミカンの: "Jasmine's",
  ヤナギの: "Pryce's",
  ハヤトの: "Falkner's",
  イツキの: "Will's",
  カリンの: "Karen's",
  キクコの: "Agatha's",
  カンナの: "Lorelei's",
  シバの: "Bruno's",
  アンズの: "Janine's",
  レッドの: "Red's",
  グリーンの: "Blue's",
  ホロンの: "Holon's",
  クラベルの: "Clavell's",
  ペパーの: "Arven's",
  オモダカの: "Geeta's",
  ムサシの: "Jessie's",
  コジロウの: "James's",
};
const PREFIX: Record<string, string> = {
  わるい: 'Dark',
  やさしい: 'Light',
  ひかる: 'Shining',
  かがやく: 'Radiant',
  メガ: 'Mega',
  アローラ: 'Alolan',
  ガラル: 'Galarian',
  ヒスイ: 'Hisuian',
  パルデア: 'Paldean',
  クリスタルの: 'Crystal',
  ゲンシ: 'Primal',
  ブラック: 'Black',
  ホワイト: 'White',
  ウルトラ: 'Ultra',
};
const SUFFIX: [RegExp, string][] = [
  [/VMAX$/, ' VMAX'],
  [/VSTAR$/, ' VSTAR'],
  [/V-UNION$/, ' V-UNION'],
  [/GX$/, '-GX'],
  [/BREAK$/, ' BREAK'],
  [/EX$/, '-EX'],
  [/ex$/, ' ex'],
  [/V$/, ' V'],
  [/☆$|★$/, ' ★'],
  [/◇$/, ' ◇'],
  [/(\s*δ)(-?デルタ種)?$/, ' δ'],
  [/LV\.?X$/i, ' LV.X'],
];

export function englishFromJapanese(
  ja: string,
  dex: number[] | undefined,
  species: Map<number, string>,
): string | null {
  const names = (dex ?? []).map((d) => species.get(d));
  if (!names.length || names.some((n) => !n)) return null;
  let rest = ja.normalize('NFKC').trim();
  let tail = '';
  for (const [re, label] of SUFFIX) {
    if (re.test(rest)) {
      rest = rest.replace(re, '').trim();
      tail = label;
      break;
    }
  }
  const head: string[] = [];
  for (const [k, v] of Object.entries(OWNERS))
    if (rest.startsWith(k)) {
      head.push(v);
      rest = rest.slice(k.length);
      break;
    }
  for (let i = 0; i < 2; i++) {
    for (const [k, v] of Object.entries(PREFIX))
      if (rest.startsWith(k) && rest.length > k.length) {
        head.push(v);
        rest = rest.slice(k.length);
        break;
      }
  }
  if (/^M[ぁ-んァ-ヶ一-龠]/.test(rest)) head.push('M'); // XY-era "Mガブリアス EX"
  const tagTeam = names.length > 1 && /[&＆]/.test(ja);
  const body = tagTeam ? names.join(' & ') : names[0]!;
  return [...head, body].join(' ') + tail;
}

/** Works the other way: the Japanese name of a card known only by its English one, or '' when unsure. */
export class JapaneseNames {
  private whole = new Map<string, Map<string, number>>();
  private back = new Map<string, Map<string, number>>();
  private readonly species = new Map<string, string>();
  private readonly fold: (s: string) => string;
  /** `cards` are cards whose Japanese name can be trusted. */
  constructor(cards: { name: string; native: string }[], pokemon: Iterable<string>, fold: (s: string) => string) {
    this.fold = fold;
    for (const c of cards) {
      const k = fold(c.name),
        m = this.whole.get(k) ?? new Map<string, number>(),
        n = c.native.normalize('NFKC').trim();
      this.whole.set(k, m.set(n, (m.get(n) ?? 0) + 1));
      const b = this.back.get(n) ?? new Map<string, number>();
      this.back.set(n, b.set(c.name, (b.get(c.name) ?? 0) + 1));
    }
    for (const n of pokemon) {
      const own = this.exact(n);
      if (/^[ァ-ヶー♀♂・Ｚ:0-9 ]+$/.test(own)) this.species.set(fold(n), own);
    }
  }
  private exact(name: string): string {
    return [...(this.whole.get(this.fold(name)) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }
  /** The English name of other cards with this Japanese one. */
  english(native: string): string {
    return [...(this.back.get(native.normalize('NFKC').trim()) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }
  of(name: string): string {
    const plain = name.replace(/ LV\.\d+$/, '').trim(),
      whole = this.exact(plain);
    if (whole) return whole;
    const TAIL: [RegExp, string][] = [
        [/ VMAX$/, 'VMAX'],
        [/ VSTAR$/, 'VSTAR'],
        [/-GX$/, 'GX'],
        [/ BREAK$/, 'BREAK'],
        [/-EX$/, 'EX'],
        [/ ex$/, 'ex'],
        [/ V$/, 'V'],
        [/ ★$/, '☆'],
        [/ ◇$/, '◇'],
        [/ LV\.X$/, 'LV.X'],
      ],
      head: [string, string][] = [...Object.entries({ ...OWNERS, ...PREFIX }), ['ロケット団の', "Rocket's"]];
    let rest = plain,
      tail = '',
      front = '';
    if (rest.endsWith(' δ')) {
      rest = rest.slice(0, -2);
      tail = 'δ';
    }
    for (const [re, t] of TAIL)
      if (re.test(rest)) {
        rest = rest.replace(re, '');
        tail = t + tail;
        break;
      }
    if (/^M .*-EX$/.test(plain)) {
      rest = rest.slice(2);
      front = 'M';
    }
    for (let i = 0; i < 2; i++)
      for (const [ja, en] of head)
        if (rest.startsWith(`${en} `)) {
          rest = rest.slice(en.length + 1);
          front += ja;
          break;
        }
    const body = rest.split(' & ').map((x) => this.species.get(this.fold(x)));
    return body.every(Boolean) ? front + body.join('&') + tail : '';
  }
}
