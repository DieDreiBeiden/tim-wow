# Tim – Time is Money

Auktionshaus-Browser für World of Warcraft, ohne Login ins Spiel. Tim liest die Auktionsdaten direkt über die offizielle Blizzard-API und läuft komplett im Browser: keine Installation, kein Server.

## Starten

1. `index.html` im Browser öffnen (Doppelklick reicht).
2. Auf [develop.battle.net](https://develop.battle.net/access/clients) einen API-Client anlegen („Create Client“, Redirect-URL z. B. `http://localhost`).
3. Client ID und Secret in Tim unter „Einstellungen“ eintragen.
4. Realm wählen, „Auktionen laden“.

## Funktionen

- Retail (Realm-Auktionen und regionweite Handelswaren), Classic und Classic Era
- Regionen EU, US, KR, TW und mehrere Sprachen
- Suche nach Itemname oder ID, Sortierung nach Preis, Menge und Angeboten
- Preisstufen pro Item mit Kaufrechner („Was kosten 500 Stück?“)
- Favoriten, Preis der WoW-Marke, Anzeige des Datenalters
- Itemnamen werden im Browser zwischengespeichert

## Hinweise

- Blizzard aktualisiert die Auktionsdaten etwa einmal pro Stunde.
- Client ID und Secret werden nur an `oauth.battle.net` und `*.api.blizzard.com` gesendet. Das Secret wird im `localStorage` des Browsers gespeichert, sofern „Secret speichern“ aktiv ist.
