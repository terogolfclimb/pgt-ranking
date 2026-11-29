# PGT – Poliisi Golf Tour, ranking

Policy Golf ry:n kilpailujen tulokset ja SCR/HCP-ranking web-sovelluksena.

- **Etusivu**: painikkeet *Säännöt ja pisteytys*, *Osakilpailut* ja *Ranking*.
- **Kaikki** näkevät rankingin ilman kirjautumista.
- **Ylläpito** (sivun alalaidan linkki) kirjautuu salasanalla ja lisää/muokkaa kilpailuja ja kauden sääntöjä.

## Pisteytys

- Sijoituspisteet: 100, 80, 70, 60, 55, 50, 46, 42, 39, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 5, 4, 3, 2, 1 (muokattavissa kausikohtaisesti).
- Tasasijoilla pisteet jaetaan keskiarvona.
- Kauden N parasta tulosta lasketaan (oletus 4).
- Lyöntipelisarjassa (SCR) viiva = 2 × par + 2 lyöntiä (par 3 = 8, par 4 = 10, par 5 = 12), sijat lyöntimäärän mukaan.

## Tulosten syöttö

Ylläpidossa liitetään kunkin sarjan tuloslista GameBookista, rivi per pelaaja, esim. `1 Matti Meikäläinen 72`.
Viivan vetänyt pelaaja SCR-sarjassa: `Erkki Esimerkki 80 V4 V5` tai reikä reiältä `Erkki Esimerkki 5 6 4 5 - 6 …` (anna silloin kentän par-luvut).

## Asetukset (ympäristömuuttujat)

| Muuttuja | Kuvaus |
|---|---|
| `ADMIN_PASSWORD` | Ylläpidon salasana (pakollinen) |
| `SESSION_SECRET` | Pitkä satunnainen merkkijono kirjautumisevästeiden allekirjoitukseen |
| `DATA_DIR` | Kansio, johon `data.json` tallennetaan. Tämän pitää olla pysyvä levy. |
| `PORT` | Portti (oletus 3000) |

Ensimmäisellä käynnistyskerralla tiedot luetaan tiedostosta `data/seed.json`.

## Käynnistys omalla koneella

```
ADMIN_PASSWORD=salasana node server.js
```
Avaa http://localhost:3000. Ulkoisia kirjastoja ei tarvita (Node 20+).

## Julkaisu Renderiin

1. https://dashboard.render.com → **New** → **Blueprint** → valitse tämä repo.
2. Render lukee `render.yaml`-tiedoston: Node-palvelu + 1 Gt pysyvä levy tiedoille.
3. Anna `ADMIN_PASSWORD` kysyttäessä → **Apply**.
4. Sovellus aukeaa osoitteessa `https://pgt-ranking.onrender.com` (tai vastaava).

Pysyvä levy vaatii Renderin maksullisen *Starter*-tason. Ilman levyä tiedot katoavat aina, kun palvelu käynnistyy uudelleen.

## Varmuuskopio

Kaikki tiedot ovat yhdessä tiedostossa `DATA_DIR/data.json`. Sen saa ladattua myös osoitteesta `/api/data`.
