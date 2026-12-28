# foildex-data

Every English and Japanese Pokémon card there is a list of, what it costs today, what it cost before, and how it looks to a scanner. A schedule on GitHub renews all of it once a day, and the FoilDex app reads it from here. That's how new sets and prices reach the app by themselves.

There is nothing in here about anybody's collection. The app only ever reads from this place. It sends nothing.

## Where the files are

On the [`data` branch](../../tree/data), which only ever holds the newest day. Start with

```
https://raw.githubusercontent.com/InnovatorsPlayGround/foildex-data/data/manifest.json
```

It says when the prices and the card list are from, and which commit to read the other files from, so that they always belong together:

```
https://raw.githubusercontent.com/InnovatorsPlayGround/foildex-data/<commit>/prices.json
```

`src/lib/manifest.ts`, `catalog.ts`, `prices.ts` and `history.ts` describe the files and read them. If you'd like prices for something of your own, please get them from [TCGCSV](https://tcgcsv.com) itself.

## What happens every day

GitHub starts [`daily.yml`](.github/workflows/daily.yml) every three hours, because it can be hours late or leave a run out. It has three small programs:

1. `pipeline/due.ts` asks whether there are newer prices, once the ones here are 23 hours old. If not, that was it for now.
2. `pipeline/daily.ts` reads the card databases and the shops' lists, and makes the new files from the ones before.
   - A set that is new gets its cards, its sealed products and its prices. Its pictures are looked at once, and turned into the 128 numbers a card that the scanner compares. The pictures themselves aren't kept.
   - A card keeps its id for good. If a card or a set has to move, the list says where it went, so a collection can follow.
   - The result is compared with the day before. If cards have gone missing or prices have jumped as a whole, the old files stay.
3. `pipeline/share.ts` puts the files on the `data` branch.

When a card database can't be reached, prices are renewed without it.

To try it at home, with Node 22.18 or newer:

```sh
npm ci --ignore-scripts
git clone --depth 1 https://github.com/tcgdex/cards-database db/tcgdex
git clone --depth 1 https://github.com/PokemonTCG/pokemon-tcg-data db/ptcg
mkdir new && node pipeline/daily.ts db/tcgdex db/ptcg seed new
```

`seed/` holds the files of 26 December 2026, the day before all this began. The scripts are copies from the app's own repository, so changes are made there first.

## Thanks

- [TCGCSV](https://tcgcsv.com) shares TCGplayer's lists and market prices every day, for free. It asks scripts to fetch them only once a day and to look at one small file first, and this one does.
- [TCGdex](https://tcgdex.dev) and everyone who adds to its [cards-database](https://github.com/tcgdex/cards-database): most of the card list, and most of the pictures. MIT License, see [licences/tcgdex-cards-database.txt](licences/tcgdex-cards-database.txt).
- [pokemon-tcg-data](https://github.com/PokemonTCG/pokemon-tcg-data): details of older English cards.
- [Cardmarket](https://www.cardmarket.com): its public price guide and product list, for European prices.
- [ExchangeRate-API](https://www.exchangerate-api.com), to notice when an asking price is nonsense. Its rates aren't passed on here.

This is a hobby project. Pokémon and all card names belong to their owners, and nothing here is affiliated with or endorsed by The Pokémon Company, Nintendo, TCGplayer or Cardmarket. If something here is yours and shouldn't be here, please open an issue.
