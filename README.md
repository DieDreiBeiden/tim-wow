# Tim – Time is Money

Auktionshaus-Browser für **WoW Forever**, ohne Login ins Spiel. Tim liest die Auktionsdaten direkt über die offizielle Blizzard-API und läuft komplett im Browser: keine Installation, kein Server.

## Starten

1. `index.html` im Browser öffnen (Doppelklick reicht).
2. Auf [develop.battle.net](https://develop.battle.net/access/clients) einen API-Client anlegen („Create Client“, Redirect-URL z. B. `http://localhost`).
3. Client ID und Secret in Tim unter „Einstellungen“ eintragen.
4. Spielstil (Normal ist vorausgewählt) und Auktionshaus wählen, „Auktionen laden“.

## Funktionen

- WoW Forever: Spielstile (Normal, PvP, Rollenspiel) mit je 15 Auktionshäusern (Allianz, Horde, Schwarzwasser)
- Auktionen und Handelswaren pro Auktionshaus
- Regionen EU, US, KR, TW und mehrere Sprachen
- Suche nach Itemname oder ID, Sortierung nach Preis, Menge und Angeboten
- Preisstufen pro Item mit Kaufrechner („Was kosten 500 Stück?“)
- Favoriten, Anzeige des Datenalters
- Marktwert: aktueller Wert aus den günstigsten 15–30 % des Angebots und 14-Tage-Wert aus gespeicherten Abrufen (letzte 3 Tage zählen dreifach). Der Verlauf liegt im Browser (IndexedDB) und wächst mit jedem Abruf.
- Händler-Flips: Auktionen unter dem Händler-Ankaufspreis
- Schnäppchen: Angebote unter einem frei definierbaren Höchstpreis, z. B. `80% markt14`
- Handwerk: Materialkosten, Verkaufswert und Gewinn für alle Rezepte des Forever-Builds
- Detailansicht: alle Preisquellen, Preisverlauf, Einstellpreis-Empfehlung, Rezept mit Materialpreisen

## Stündlicher Preisverlauf (GitHub Action)

`.github/workflows/history.yml` ruft stündlich alle Auktionshäuser des Spielstils „Normal“ (EU) ab und speichert pro Item Marktwert, Mindestpreis und Menge: 48 Stunden stündlich, 14 Tage als Tagesmittel. Die Dateien liegen auf dem Branch `history` (immer nur ein Commit) und sind mit AES-256-GCM verschlüsselt. Der Schlüssel wird aus Blizzard Client ID und Secret abgeleitet, Tim kann den Verlauf also nur mit genau diesem Zugang lesen. Mit anderen Zugangsdaten nutzt Tim den Verlauf im Browser.

Einrichtung: unter Settings, Secrets and variables, Actions die Secrets `BLIZZARD_CLIENT_ID` und `BLIZZARD_CLIENT_SECRET` anlegen. Optional als Variablen: `TIM_REGION` (Standard `eu`), `TIM_RULESETS` (Standard `Normal`, mehrere mit Komma). Wird das Secret geändert, beginnt der Verlauf neu.

## Preis-Ausdrücke

Preisquellen: `minbuyout`, `markt`, `markt14`, `haendler` (Händler zahlt), `vendorbuy` (Händler verkauft), `herstellung`.
Funktionen: `min`, `max`, `avg`, `first`. Rechenzeichen `+ - * /`, Prozent (`80% markt14`) und Geldbeträge (`5g50s`).
Beispiele: `min(vendorbuy, markt14)`, `max(5g, 2 * haendler)`.
- Itemnamen werden im Browser zwischengespeichert

## Hinweise

- Blizzard aktualisiert die Auktionsdaten etwa einmal pro Stunde.
- Client ID und Secret werden nur an `oauth.battle.net` und `*.api.blizzard.com` gesendet. Das Secret wird im `localStorage` des Browsers gespeichert, sofern „Secret speichern“ aktiv ist.
- WoW Forever hat keine Realms. Die API-Endpunkte (`dynamic-forever-*`, `/data/wow/ruleset/...`) sind von Blizzard noch nicht offiziell dokumentiert und können sich ändern.
- Fehlen Items in `static-forever-*`, nimmt Tim Namen aus den Classic-Era-Daten, sonst den englischen Namen aus den Spieldateien.

## Datenquellen

- Auktionen, Itemnamen: Blizzard Game Data API (`dynamic-forever-*`, `static-forever-*`, ersatzweise `static-classic1x-*`)
- Händlerpreise, Rezepte, englische Itemnamen (`data/vendor.json`, `data/recipes.json`, `data/names-en.json`): aus den Spieldateien (DB2) des WoW-Forever-Builds über [wago.tools](https://wago.tools), erzeugt von `tools/gamedata.mjs`. Die Action `.github/workflows/gamedata.yml` prüft täglich um 05:23 UTC auf einen neuen Build und committet die neuen Daten auf `main`.
- Lückenfüller (`data/base-vendor.json`): [wow-classic-items](https://github.com/Nakroma/wow-classic-items) 2.0.1, MIT-Lizenz, Stand 2022, für Items, die im Forever-Build fehlen. Auch die Liste, welche Items Händler verkaufen, stammt von dort, weil die Spieldateien das nicht enthalten.
