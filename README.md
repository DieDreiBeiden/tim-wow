# Tim – Time is Money

Auktionshaus-Browser für **WoW Forever**, ohne Login. Wie bei TradeSkillMaster ruft nur der Server die Blizzard-API ab: Eine GitHub Action holt stündlich alle Auktionshäuser, fasst sie zu Allianz und Horde zusammen, berechnet Marktwerte und Verlauf und veröffentlicht sie zusammen mit der Website unter https://tim.starbane.de. Besucher brauchen keinen eigenen API-Zugang.

## Funktionen

- Spielstile (Normal, PvP, Rollenspiel) mit je 15 Auktionshäusern (Allianz, Horde, Schwarzwasser), Auktionen und Handelswaren
- Suche nach Itemname oder ID, Sortierung, Favoriten, Anzeige des Datenalters; neue Daten werden automatisch nachgeladen
- Marktwert: aktueller Wert aus den günstigsten 15–30 % des Angebots (`market.js`) und 14-Tage-Wert (letzte 3 Tage zählen dreifach)
- Händler-Flips: Auktionen unter dem Händler-Ankaufspreis
- Schnäppchen: Angebote unter einem frei definierbaren Höchstpreis, z. B. `80% markt14`
- Handwerk: Materialkosten, Verkaufswert und Gewinn für alle Rezepte des Forever-Builds
- Detailansicht: alle Preisquellen, Preisverlauf, Einstellpreis-Empfehlung, Rezept mit Materialpreisen, Kaufrechner

## Preis-Ausdrücke

Preisquellen: `minbuyout`, `markt`, `markt14`, `haendler` (Händler zahlt), `vendorbuy` (Händler verkauft), `herstellung`.
Funktionen: `min`, `max`, `avg`, `first`. Rechenzeichen `+ - * /`, Prozent (`80% markt14`) und Geldbeträge (`5g50s`).
Beispiele: `min(vendorbuy, markt14)`, `max(5g, 2 * haendler)`.

## Betrieb

| Workflow | Wann | Was |
|---|---|---|
| `.github/workflows/site.yml` | stündlich (Minute 17), bei Push auf `main`, manuell | `tools/collect.mjs` ruft die Auktionen ab und schreibt `data/live/`; danach wird die Website mit den Daten auf GitHub Pages veröffentlicht. Der bisherige Verlauf wird vorher von der veröffentlichten Website geladen. |
| `.github/workflows/gamedata.yml` | täglich 05:23 UTC, manuell | `tools/gamedata.mjs` erzeugt Händlerpreise, Rezepte und englische Namen aus einem neuen Forever-Build und committet sie. |

Einrichtung:
1. Settings, Pages, Source: **GitHub Actions**.
2. Settings, Secrets and variables, Actions: Secrets `BLIZZARD_CLIENT_ID` und `BLIZZARD_CLIENT_SECRET` (Zugang von https://develop.battle.net).
3. Optional als Variablen: `TIM_REGION` (Standard `eu`), `TIM_RULESETS` (Standard `Normal`, mehrere mit Komma), `TIM_SITE_URL` (Standard `https://tim.starbane.de`).

Veröffentlichte Dateien unter `data/live/`: `index.json` (Spielstile, Häuser, Stand), `ah-<spielstil>-<fraktion>.json` (Preisstufen pro Item, Fraktion `alliance` oder `horde`), `hist-<spielstil>-<fraktion>.json` (24 Stunden stündlich, 14 Tage als Tagesmittel), `names-de_DE.json` (Itemnamen).

## Datenquellen

- Auktionen und deutsche Itemnamen: Blizzard Game Data API (`dynamic-forever-*`, `static-forever-*`, ersatzweise `static-classic1x-*`). Die Forever-Endpunkte sind von Blizzard noch nicht offiziell dokumentiert und können sich ändern.
- Händlerpreise, Rezepte, englische Itemnamen (`data/vendor.json`, `data/recipes.json`, `data/names-en.json`): aus den Spieldateien (DB2) des WoW-Forever-Builds über [wago.tools](https://wago.tools).
- Lückenfüller (`data/base-vendor.json`): [wow-classic-items](https://github.com/Nakroma/wow-classic-items) 2.0.1, MIT-Lizenz, Stand 2022, für Items, die im Forever-Build fehlen, und für die Liste, welche Items Händler verkaufen.
