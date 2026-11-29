# PGT – Poliisi Golf Tour, ranking

Policy Golf ry:n kilpailujen SCR- ja HCP-ranking. Toteutettu samalla mallilla kuin Silver Games:
staattinen, puhelimeen asennettava web-sovellus (PWA) GitHub Pagesissa, yhteisen salasanan takana.
Tulokset haetaan suoraan Golf GameBookista – erillistä palvelinta tai tietokantaa ei ole.

Osoite: https://terogolfclimb.github.io/pgt-ranking/

## Rakenne

- **Etusivu**: painikkeet *Säännöt ja pisteytys*, *Osakilpailut*, *Ranking* + sarjojen kärkikolmikot.
- `config.json`: kaudet, pistetaulukko, laskettavien kisojen määrä ja kauden kilpailut (GameBook-numerot).
- `app.js`: tulosten haku, viivalaskenta ja ranking. `index.html`: ulkoasu. `sw.js` + `manifest.webmanifest`: asennettava sovellus.

## Uuden kilpailun lisääminen

Lisää kilpailun GameBook-numero kauden `events`-listaan tiedostossa `config.json`.
Numero on tuloslinkin lopussa: `https://tournament-site.golfgamebook.com/tournament/93256` → `93256`.

```json
"events": [
  { "id": 93256, "name": "PGT 2026 Finaali" }
]
```

## Pisteytys

- Sijoituspisteet: 100, 80, 70, 60, 55, 50, 46, 42, 39, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 5, 4, 3, 2, 1.
- Tasasijoilla pisteet jaetaan keskiarvona. Kauden `bestN` parasta tulosta lasketaan (oletus 4).
- **SCR**: lyöntimäärä GameBookin tuloskortista, viiva = 2 × par + 2 (par 3 = 8, par 4 = 10, par 5 = 12). Sijat lyöntimäärän mukaan.
- **HCP**: GameBookin tasoituksellisen tuloslistan sijat.

## Salasana

Koodissa on vain salasanan SHA-256-tiiviste (`PASS` tiedostossa `app.js`). Vaihto:

```
printf '%s' 'uusi-salasana' | sha256sum
```

Korvaa `PASS`-arvo tulosteella. Suojaus on kevyt (estää satunnaiset kävijät), koska tiiviste on julkisessa koodissa.

## Päivitykset

Kun muutat `index.html`- tai `app.js`-tiedostoa, kasvata `sw.js`:n `CACHE`-nimeä (`pgt-v2` …) ja `app.js?v=`-numeroa, jotta puhelimet saavat uuden version.
