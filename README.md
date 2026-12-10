# Tim – Time is Money

Auktionshaus-Browser für **WoW Forever**, ohne Login. Wie bei TradeSkillMaster ruft nur der Server die Blizzard-API ab: Eine GitHub Action holt stündlich das Allianz- und das Horde-Auktionshaus des gewählten Spielstils, berechnet Marktwerte und Verlauf und veröffentlicht sie zusammen mit der Website unter https://tim.starbane.de. Besucher brauchen keinen eigenen API-Zugang.

## Funktionen

- Spielstile (Normal, PvP, Rollenspiel) mit je 15 Auktionshäusern (Allianz, Horde, Schwarzwasser), Auktionen und Handelswaren
- Suche nach Itemname oder ID, Sortierung, Favoriten, Anzeige des Datenalters; neue Daten werden automatisch nachgeladen
- Eigene Gruppen (im Browser gespeichert): anlegen, umbenennen, löschen, Import und Export im TSM-Format `i:123,i:456`; Favoriten und Gruppen wirken als Listenfilter in allen Ansichten
- Marktwert: aktueller Wert aus den günstigsten 15–30 % der Auktionen, gezählt nach Auktionen wie bei TSM (`market.js`) und 14-Tage-Wert (letzte 3 Tage zählen dreifach)
- Kategorien wie im WoW-Auktionshaus (Itemklasse, Unterklasse, Platz) mit Filtern für Qualität, Stufe, Platz, "in Rezepten verwendet" und Händlerware
- Berufe: pro Beruf Materialien, Muster im AH und lohnende Rezepte bis zum eigenen Skill
- Händler-Flips: Auktionen unter dem Händler-Ankaufspreis (keine AH-Gebühr)
- Händler → AH: beim Händler kaufen und im AH verkaufen, nach 5 % Gebühr
- Entzaubern: erwartete Ausbeute nach den Classic-Tabellen (`data/disenchant.json`), Materialwert nach 5 % Gebühr, gegen den Kaufpreis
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

Veröffentlichte Dateien unter `data/live/`: `index.json` (Spielstile, Häuser, Stand), `ah-<spielstil>-<fraktion>.json` (Preisstufen pro Item, Fraktion `alliance` oder `horde`), `hist-<spielstil>-<fraktion>.json` (24 Stunden stündlich, 14 Tage als Tagesmittel), `names-de_DE.json` und `names-en_US.json` (Itemnamen und Kategorien auf Deutsch und Englisch).

## Datenquellen

- Auktionen und deutsche Itemnamen: Blizzard Game Data API (`dynamic-forever-*`, `static-forever-*`, ersatzweise `static-classic1x-*`). Die Forever-Endpunkte sind von Blizzard noch nicht offiziell dokumentiert und können sich ändern.
- Händlerpreise, Rezepte, englische Itemnamen (`data/vendor.json`, `data/recipes.json`, `data/names-en.json`): aus den Spieldateien (DB2) des WoW-Forever-Builds über [wago.tools](https://wago.tools).
- Item-Eigenschaften (`data/items.json`: Klasse, Platz, Item-Level, Qualität, Stufe, entzauberbar): aus `Item`, `ItemSparse` und `ItemDisenchantLoot` des Forever-Builds; Werte, die `ItemSparse` nicht führt, aus `data/base-items.json`.
- Nötiger Rezept-Skill: Der Forever-Build führt ihn nicht (fast immer 1). Er stammt aus `data/base-items.json` (wow-classic-items); wo er fehlt, zeigt Tim `?`.
- Item-Werte im Tooltip: [Wowhead](https://www.wowhead.com/forever) (WoW-Forever-Datenbank) über den öffentlichen Tooltip-Dienst `nether.wowhead.com`, den auch Wowheads Einbett-Skript nutzt; der Browser lädt ihn erst beim Öffnen eines Items. Die Blizzard-API liefert für manche Items noch die alten Classic-Werte; sie bleibt Rückfallebene. Verkaufspreise kommen vom Forever-Server über die Blizzard-API (`data/live/sell.json`).
- Item-Level, Mindeststufe und Qualität: Forever hat einzelne Classic-Items angepasst (Stichprobe: rund 3 %), die Blizzard-API und die Spieldateien kennen das nicht. Der stündliche Lauf fragt deshalb jedes Item einmal bei Wowhead (Forever) ab, höchstens 1.500 pro Lauf, 4 pro Sekunde, und speichert die Werte in `data/live/wh.json`. Sie haben Vorrang für Filter, Qualitätsfarben und Entzaubern.
- Lückenfüller (`data/base-vendor.json`, `data/base-items.json`): [wow-classic-items](https://github.com/Nakroma/wow-classic-items) 2.0.1, MIT-Lizenz, Stand 2022, für Items, die im Forever-Build fehlen, und für die Liste, welche Items Händler verkaufen.

## Auktionshäuser in WoW Forever

Forever hat keine Realms: Pro Region und Spielstil gibt es genau drei Auktionshäuser (Allianz, Horde, neutral bei den Schwarzmeerräubern). Die Blizzard-API ignoriert den Spielstil im Pfad und liefert immer alle 15 Häuser der Region, ohne zu sagen, welches zu welchem Spielstil gehört. Tim nutzt die Zuordnung aus [housejester/wow-forever-market](https://github.com/housejester/wow-forever-market) (`houses.csv`, per Abgleich mit TSMs Dateien je Spielstil und Fraktion ermittelt):

| Spielstil | Allianz | Horde | Neutral |
|---|---|---|---|
| PvP (1) | 110 | 113 | 116 |
| Normal (2) | 111 | 114 | 117 |
| Rollenspiel (3) | 119 | 120 | 121 |
| Rollenspiel-PvP (15) | 123 | 124 | 125 |

112/115/118 sind leer. Die Zuordnung wurde für US ermittelt; für EU wird dieselbe angenommen. Abweichungen lassen sich mit der Variable `TIM_HOUSE_MAP` (JSON, z. B. `{"2":{"alliance":111,"horde":114}}`) korrigieren, ohne Code zu ändern.

## Sprache

Oben rechts schaltet DE/EN die ganze Seite um: Oberfläche, Itemnamen, Kategorien, Zahlen- und Datumsformat, Wowhead-Links. Die Wahl wird im Browser gespeichert; ohne Wahl gilt die Browsersprache (Deutsch, sonst Englisch). Preis-Ausdrücke verstehen deutsche und englische Quellennamen (`markt14` = `market14`, `haendler` = `vendorsell`, `herstellung` = `crafting`).
