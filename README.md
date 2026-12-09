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
- Itemnamen werden im Browser zwischengespeichert

## Hinweise

- Blizzard aktualisiert die Auktionsdaten etwa einmal pro Stunde.
- Client ID und Secret werden nur an `oauth.battle.net` und `*.api.blizzard.com` gesendet. Das Secret wird im `localStorage` des Browsers gespeichert, sofern „Secret speichern“ aktiv ist.
- WoW Forever hat keine Realms. Die API-Endpunkte (`dynamic-forever-*`, `/data/wow/ruleset/...`) sind von Blizzard noch nicht offiziell dokumentiert und können sich ändern.
- Fehlen Items in `static-forever-*`, nimmt Tim Namen aus den Classic-Era-Daten.
