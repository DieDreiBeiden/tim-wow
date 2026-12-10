// Tim-Datenabruf (läuft stündlich als GitHub Action, siehe .github/workflows/site.yml).
// Wie bei TSM ruft nur der Server die Blizzard-API ab, mit dem Zugang aus den Repo-Secrets.
// Ergebnis in OUT_DIR (wird mit der Website veröffentlicht):
//   index.json                 Spielstile, Auktionshäuser, Stand
//   ah-<spielstil>-<fraktion>.json   Aktuelle Angebote pro Item als Preisstufen (alliance | horde, je ein Blizzard-Haus)
//   hist-<spielstil>-<fraktion>.json Verlauf: 24 Stunden stündlich, 14 Tage als Tagesmittel
//   names-de_DE.json, names-en_US.json  Itemnamen, Qualität, Kategorie auf Deutsch und Englisch
//   tt-<0..63>.json            Item-Tooltips (Deutsch und Englisch), verteilt nach Item-ID % 64
//   icons.json                 Icon-Namen pro Item (Bild von render.worldofwarcraft.com)
// Der bisherige Stand wird vor dem Lauf von der veröffentlichten Website geladen (PREV_URL).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import "../market.js";

const env = (k, d) => process.env[k] || d;
const ID = env("BLIZZARD_CLIENT_ID"), SECRET = env("BLIZZARD_CLIENT_SECRET");
const REGION = env("REGION", "eu"), RULESETS = env("RULESETS", "Normal"), LOCALE = env("LOCALE", "de_DE");
const OUT = env("OUT_DIR", "_site/data/live"), PREV = env("PREV_URL", "");
const API = env("API_BASE", `https://${REGION}.api.blizzard.com`), OAUTH = env("OAUTH_URL", "https://oauth.battle.net/token");
const NAME_LIMIT = +env("NAME_LIMIT", 4000), KEEP_DAYS = 14, KEEP_HOURS = 24, DAY = 86400000;
if (!ID || !SECRET) { console.error("BLIZZARD_CLIENT_ID und BLIZZARD_CLIENT_SECRET fehlen (Repo-Secrets)."); process.exit(1); }
const NS = { dyn: `dynamic-forever-${REGION}`, stat: `static-forever-${REGION}`, fallback: `static-classic1x-${REGION}` };
mkdirSync(OUT, { recursive: true });

// ---------- Blizzard-API ----------
let token;
async function getToken() {
  const r = await fetch(OAUTH, { method: "POST", body: "grant_type=client_credentials",
    headers: { Authorization: "Basic " + Buffer.from(`${ID}:${SECRET}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" } });
  if (!r.ok) throw new Error(`Anmeldung bei Blizzard: HTTP ${r.status}`);
  token = (await r.json()).access_token;
}
async function api(path, params = {}) {
  const u = new URL(API + path); for (const [k, v] of Object.entries({ namespace: NS.dyn, ...params })) u.searchParams.set(k, v);
  for (let a = 0; a < 5; a++) {
    const r = await fetch(u, { headers: { Authorization: "Bearer " + token } });
    if (r.status === 401 && a === 0) { await getToken(); continue; }
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 1500 * (a + 1))); continue; }
    if (!r.ok) { const e = new Error(`HTTP ${r.status} ${u.pathname}`); e.status = r.status; throw e; }
    return { data: await r.json(), lastMod: r.headers.get("last-modified") };
  }
  throw new Error(`Zu viele Versuche: ${u.pathname}`);
}
const arr = (o) => Array.isArray(o) ? o : Object.values(o || {}).find(Array.isArray) || [];
const loc = (n) => n == null ? "" : typeof n === "string" ? n : (n[LOCALE] ?? n.en_US ?? n.en_GB ?? "");
const nameEn = (n) => typeof n === "string" ? n : (n?.en_US ?? n?.en_GB ?? "");

// ---------- Vorheriger Stand ----------
async function prev(file) {
  if (existsSync(`${OUT}/${file}`)) return JSON.parse(readFileSync(`${OUT}/${file}`));
  if (!PREV) return null;
  try { const r = await fetch(`${PREV}/${file}`, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; }
}

// ---------- Angebote verdichten ----------
// items: { key: [quelle ("a" Auktion | "c" Handelsware), [[preisProStück|null, menge, anzahl, minGebot], ...]] }
function ladders(auctions, src, items) {
  for (const a of auctions) {
    const it = a.item || {}, key = it.pet_species_id ? "p" + it.pet_species_id : String(it.id), q = a.quantity || 1;
    const unit = a.unit_price != null ? a.unit_price : (a.buyout ? Math.round(a.buyout / q) : null);
    const e = (items[key] ||= [src, new Map()]);
    const lv = e[1].get(unit) || [unit, 0, 0, 0];
    lv[1] += q; lv[2]++; if (a.bid) lv[3] = lv[3] ? Math.min(lv[3], a.bid) : a.bid;
    e[1].set(unit, lv);
  }
}
function finish(items) {
  const out = {}, snap = {};
  for (const [k, [src, m]] of Object.entries(items)) {
    const lv = [...m.values()].sort((x, y) => (x[0] ?? Infinity) - (y[0] ?? Infinity));
    out[k] = [src, lv];
    const mkt = globalThis.timMarket(lv.map((l) => [l[0], l[2]])); // nach Auktionen gezählt, wie TSM
    const priced = lv.filter((l) => l[0] != null);
    if (mkt != null) snap[k] = [mkt, priced[0][0], lv.reduce((s, l) => s + l[1], 0)];
  }
  return { out, snap };
}

// Verlauf: { v, t, days: { "YYYY-MM-DD": { key: [summeMarkt, anzahl, min, summeMenge] } }, hours: [[t, { key: [markt, min, menge] }]] }
function update(state, t, snap) {
  state ||= { v: 3, t: 0, days: {}, hours: [] };
  if (t <= state.t) return state;
  const d = new Date(t).toISOString().slice(0, 10), day = (state.days[d] ||= {});
  for (const [k, [m, mn, q]] of Object.entries(snap)) {
    const x = day[k]; if (x) { x[0] += m; x[1]++; x[2] = Math.min(x[2], mn); x[3] += q; } else day[k] = [m, 1, mn, q];
  }
  state.hours.push([t, snap]);
  state.hours = state.hours.filter(([ht]) => ht > t - KEEP_HOURS * 3600000);
  const cut = new Date(t - KEEP_DAYS * DAY).toISOString().slice(0, 10);
  for (const k of Object.keys(state.days)) if (k < cut) delete state.days[k];
  state.t = t;
  return state;
}

// ---------- Tooltips ----------
// Aus preview_item der Item-API: Zeilen [links, farbe, rechts?] je Sprache, dazu Händlerpreis.
// farbe: "q:<QUALITÄT>" für den Namen, sonst Hex-Farbe ("ffffff" weiß, "1eff00" grün, "ffd100" gold, "9d9d9d" grau).
const TT_BUCKETS = 64;
const ttBucket = (k) => (k.startsWith("p") ? 0 : +k) % TT_BUCKETS;
const hex = (c) => c && c.r != null ? [c.r, c.g, c.b].map((x) => Math.round(+x).toString(16).padStart(2, "0")).join("") : "";
function tooltip(data, tr) {
  const p = data.preview_item || {}, L = [], ds = (o) => o == null ? "" : tr(o.display_string ?? o.display?.display_string ?? o);
  const add = (left, color = "ffffff", right = "") => { if (left) L.push(right ? [left, color, right] : [left, color]); };
  add(tr(p.name ?? data.name), "q:" + (p.quality?.type || data.quality?.type || "COMMON"));
  add(tr(p.binding?.name));
  if (p.unique_equipped) add(tr(p.unique_equipped));
  if (p.container_slots) add(ds(p.container_slots));
  if (p.inventory_type && p.inventory_type.type !== "NON_EQUIP")
    add(tr(p.inventory_type.name), "ffffff", p.is_subclass_hidden ? "" : tr(p.item_subclass?.name ?? data.item_subclass?.name));
  if (p.weapon) { add(ds(p.weapon.damage), "ffffff", ds(p.weapon.attack_speed)); add(ds(p.weapon.dps)); }
  if (p.armor) add(ds(p.armor));
  if (p.shield_block) add(ds(p.shield_block));
  for (const st of p.stats || []) add(ds(st), hex(st.display?.color) || (st.is_equip_bonus ? "1eff00" : "ffffff"));
  if (p.durability) add(ds(p.durability));
  for (const r of Object.values(p.requirements || {})) add(ds(r), hex(r?.display?.color) || "ffffff");
  for (const sp of p.spells || []) add(tr(sp.description), hex(sp.display_color) || "1eff00");
  if (p.charges) add(ds(p.charges));
  if (p.description) add(`"${tr(p.description)}"`, "ffd100");
  if (p.set) {
    add(ds(p.set), "ffd100");
    for (const it of p.set.items || []) add("  " + tr(it.item?.name), it.is_equipped ? "ffff98" : "9d9d9d");
    for (const ef of p.set.effects || []) add(ds(ef), ef.is_active ? "1eff00" : "9d9d9d");
  }
  return L;
}

// ---------- Icons ----------
// Zuerst aus data/base-icons.json (wow-classic-items), nur neue Forever-Items über die Medien-API.
const ICON_LIMIT = +env("ICON_LIMIT", 2000);
async function resolveIcons(keys, icons) {
  const f = new URL("../data/base-icons.json", import.meta.url);
  const base = existsSync(f) ? JSON.parse(readFileSync(f)).icons : {};
  let nb = 0, na = 0;
  const todo = [];
  for (const k of keys) {
    if (k.startsWith("p") || icons[k] !== undefined) continue;
    if (base[k]) { icons[k] = base[k]; nb++; } else todo.push(k);
  }
  let i = 0;
  const one = async (k) => {
    try {
      let data;
      try { data = (await api(`/data/wow/media/item/${k}`, { namespace: NS.stat })).data; }
      catch (e) { if (e.status !== 404) throw e; data = (await api(`/data/wow/media/item/${k}`, { namespace: NS.fallback })).data; }
      const url = (data.assets || []).find((a) => a.key === "icon")?.value || "";
      icons[k] = (url.match(/\/([^/]+)\.jpg$/) || [])[1] || "";
      na++;
    } catch (e) { if (e.status === 404) icons[k] = ""; }
  };
  const list = todo.slice(0, ICON_LIMIT);
  await Promise.all(Array.from({ length: 10 }, async () => { while (i < list.length) await one(list[i++]); }));
  return { base: nb, api: na, open: [...keys].filter((k) => !k.startsWith("p") && icons[k] === undefined).length };
}

// ---------- Itemnamen ----------
// Ohne locale-Parameter liefert Blizzard alle Sprachen auf einmal: ein Abruf füllt Deutsch und Englisch.
async function resolveNames(keys, names, namesEn, tt) {
  const enFile = new URL("../data/names-en.json", import.meta.url);
  const en = existsSync(enFile) ? JSON.parse(readFileSync(enFile)) : {};
  const Q = ["POOR", "COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY", "ARTIFACT", "HEIRLOOM"];
  const de = (n) => n == null ? "" : typeof n === "string" ? n : (n.de_DE ?? n.en_US ?? n.en_GB ?? "");
  const todo = [...keys].filter((k) => !names[k] || !namesEn[k] || (!k.startsWith("p") && !tt[ttBucket(k)][k])).slice(0, NAME_LIMIT);
  let sample = false;
  let i = 0, ok = 0;
  const one = async (k) => {
    const pet = k.startsWith("p"), id = pet ? k.slice(1) : k;
    try {
      let data;
      try { data = (await api(pet ? `/data/wow/pet/${id}` : `/data/wow/item/${id}`, { namespace: NS.stat })).data; }
      catch (e) { if (e.status !== 404 || pet) throw e; data = (await api(`/data/wow/item/${id}`, { namespace: NS.fallback })).data; }
      for (const [out, tr, petLabel] of [[names, de, "Haustier"], [namesEn, nameEn, "Battle Pet"]])
        out[k] = pet ? [tr(data.name), "COMMON", petLabel, tr(data.battle_pet_type?.name)]
          : [tr(data.name), data.quality?.type || "COMMON", tr(data.item_class?.name), tr(data.item_subclass?.name)];
      if (!pet) {
        tt[ttBucket(k)][k] = [tooltip(data, de), tooltip(data, nameEn), data.sell_price ?? data.preview_item?.sell_price?.value ?? 0, data.level ?? 0];
        if (!sample && data.preview_item?.stats) { sample = true; console.log("Beispiel preview_item:", JSON.stringify(data.preview_item).slice(0, 3000)); }
      }
      ok++;
    } catch (e) {
      if (e.status === 404) {
        names[k] = namesEn[k] = en[id] ? [en[id][0], Q[en[id][1]] || "COMMON", "", ""] : [`Item ${id}`, "POOR", "", ""];
        if (!pet) tt[ttBucket(k)][k] = 0; // nicht in der API: kein erneuter Versuch
      }
    }
  };
  await Promise.all(Array.from({ length: 10 }, async () => { while (i < todo.length) await one(todo[i++]); }));
  return { asked: todo.length, ok, open: [...keys].filter((k) => !names[k] || !namesEn[k]).length };
}

// ---------- Ablauf ----------
await getToken();
const wanted = RULESETS.split(",").map((s) => s.trim().toLowerCase());
// ohne locale: Namen kommen in allen Sprachen, damit "Normal" auch englisch passt
const rsIndex = (await api("/data/wow/ruleset/index")).data;
const allRs = arr(rsIndex.rulesets ?? rsIndex);
// Der Index liefert nur IDs: Namen aus /data/wow/ruleset/{id} nachladen
for (const r of allRs) {
  if (r.name) continue;
  try { Object.assign(r, (await api(`/data/wow/ruleset/${r.id}`)).data, { id: r.id }); }
  catch (e) { console.log(`Spielstil ${r.id}: ${e.message}`); }
}
const rsNames = (r) => [String(r.id), nameEn(r.name), loc(r.name), r.type?.type, nameEn(r.type?.name), loc(r.type?.name)]
  .filter(Boolean).map((x) => String(x).toLowerCase());
const rulesets = allRs.filter((r) => rsNames(r).some((n) => wanted.includes(n)));
console.log("Spielstile:", allRs.map((r) => `${r.id}=${nameEn(r.name) || loc(r.name) || "?"}`).join(", ") || "(keine)");
if (!rulesets.length) {
  console.log("Antwort ruleset/index:", JSON.stringify(rsIndex).slice(0, 2000));
  throw new Error(`Spielstil nicht gefunden: ${RULESETS}`);
}

const index = { region: REGION, locale: LOCALE, updated: new Date().toISOString(), rulesets: [] };
const names = (await prev("names-de_DE.json")) || {}, namesEn = (await prev("names-en_US.json")) || {};
const seen = new Set();
let failed = 0;
// Die API ignoriert den Spielstil im Pfad und liefert immer alle 15 Häuser der Region.
// Welches Haus zu welchem Spielstil gehört, sagt Blizzard nicht. Zuordnung wie bei
// housejester/wow-forever-market (houses.csv, per Abgleich mit den TSM-Dateien je Spielstil
// und Fraktion ermittelt). Pro Spielstil gibt es genau ein Allianz-, ein Horde- und ein
// neutrales Haus (Schwarzmeerräuber); 112/115/118 sind leer (vermutlich Hardcore).
// Überschreibbar mit HOUSE_MAP als JSON, z. B. {"2":{"alliance":111,"horde":114}}.
const HOUSE_MAP = JSON.parse(env("HOUSE_MAP", "null")) || {
  1: { alliance: 110, horde: 113 },  // PvP
  2: { alliance: 111, horde: 114 },  // Normal
  3: { alliance: 119, horde: 120 },  // Rollenspiel
  15: { alliance: 123, horde: 124 }, // Rollenspiel-PvP
};
const FACTIONS = [["alliance", "Allianz"], ["horde", "Horde"]];
for (const rs of rulesets) {
  const houses = arr((await api(`/data/wow/ruleset/${rs.id}/auctions/`)).data.auctions ?? []);
  const entry = { id: rs.id, name: loc(rs.name) || nameEn(rs.name) || `Spielstil ${rs.id}`, nameEn: nameEn(rs.name) || `Ruleset ${rs.id}`, houses: [] };
  for (const [fid, fname] of FACTIONS) {
    const hid0 = HOUSE_MAP[rs.id]?.[fid], parts = houses.some((h) => h.id === hid0) ? [hid0] : [];
    const tag = `${rs.id}-${fid}`;
    try {
      if (!parts.length) throw new Error(`Haus ${hid0 ?? "?"} für Spielstil ${rs.id} nicht in der Hausliste`);
      const items = {}; let na = 0, nc = 0, t = 0;
      for (const hid of parts) {
        const base = `/data/wow/ruleset/${rs.id}/auctions/${hid}`;
        const a = await api(base), list = a.data.auctions || [];
        ladders(list, "a", items); na += list.length;
        try { const c = (await api(base + "/commodities")).data.auctions || []; nc += c.length; ladders(c, "c", items); }
        catch (e) { if (e.status !== 404) throw e; }
        t = Math.max(t, Date.parse(a.lastMod) || Date.now());
        console.log(`${rs.id}-${hid}: ${list.length} Auktionen`);
      }
      const { out, snap } = finish(items);
      Object.keys(out).forEach((k) => seen.add(k));
      writeFileSync(`${OUT}/ah-${tag}.json`, JSON.stringify({ t, auctions: na, commodities: nc, parts, items: out }));
      const ph0 = await prev(`hist-${tag}.json`);
      const hist = update(ph0?.v === 3 ? ph0 : null, t, snap); // v3: Marktwert nach Auktionen; ältere Stände verwerfen
      writeFileSync(`${OUT}/hist-${tag}.json`, JSON.stringify(hist));
      entry.houses.push({ id: fid, name: fname, parts, t, auctions: na, commodities: nc, items: Object.keys(out).length, days: Object.keys(hist.days).length });
      console.log(`${tag} (${parts.join(", ")}): ${na} Auktionen, ${nc} Handelswaren, ${Object.keys(out).length} Items`);
    } catch (e) {
      // Letzten veröffentlichten Stand behalten (nicht den aus der früheren Zusammenlegung)
      failed++; console.error(`${tag}: ${e.message}`);
      const pa = await prev(`ah-${tag}.json`), ph = await prev(`hist-${tag}.json`);
      if (pa?.parts?.length === 1) {
        writeFileSync(`${OUT}/ah-${tag}.json`, JSON.stringify(pa)); if (ph) writeFileSync(`${OUT}/hist-${tag}.json`, JSON.stringify(ph));
        Object.keys(pa.items).forEach((k) => seen.add(k));
        entry.houses.push({ id: fid, name: fname, parts: pa.parts, t: pa.t, auctions: pa.auctions, commodities: pa.commodities, items: Object.keys(pa.items).length, days: ph ? Object.keys(ph.days).length : 0, stale: true });
      }
    }
  }
  index.rulesets.push(entry);
}
const tt = await Promise.all(Array.from({ length: TT_BUCKETS }, async (_, b) => (await prev(`tt-${b}.json`)) || {}));
const nr = await resolveNames(seen, names, namesEn, tt);
// Item-Level, Mindeststufe und Qualität aus der Forever-Datenbank von Wowhead.
// Forever hat einzelne Classic-Items angepasst; Blizzard-API und Spieldateien kennen die neuen Werte nicht.
// Jedes Item wird einmal abgefragt (gespeichert in wh.json), höchstens WH_LIMIT pro Lauf, 4 Abrufe pro Sekunde.
const WH_LIMIT = +(process.env.WH_LIMIT || 1500);
async function resolveWh(keys, wh) {
  const todo = [...keys].filter((k) => !k.startsWith("p") && !(k in wh)).slice(0, WH_LIMIT);
  let ok = 0, fail = 0;
  for (let i = 0; i < todo.length; i += 4) {
    await Promise.all(todo.slice(i, i + 4).map(async (k) => {
      try {
        const r = await fetch(`https://nether.wowhead.com/forever/tooltip/item/${k}`, { headers: { "User-Agent": "Tim AH-Browser (tim.starbane.de)" } });
        if (r.status === 404) { wh[k] = 0; return; }
        if (!r.ok) { fail++; return; }
        const d = await r.json(), h = String(d.tooltip || "");
        // Rezepte enthalten danach den Tooltip des Produkts: nur bis zum eigenen Verkaufspreis lesen.
        const cut = [h.indexOf("whtt-sellprice"), h.indexOf("<!--nstart-->", h.indexOf("<!--nstart-->") + 1)].filter((x) => x > 0);
        const own = cut.length ? h.slice(0, Math.min(...cut)) : h;
        const il = /<!--ilvl-->(\d+)/.exec(own), rl = /<!--rlvl-->(\d+)/.exec(own);
        wh[k] = [il ? +il[1] : null, rl ? +rl[1] : 0, Number.isInteger(d.quality) ? d.quality : null];
        ok++;
      } catch { fail++; }
    }));
    await new Promise((res) => setTimeout(res, 1000));
    if (fail > 50) break; // Wowhead nicht erreichbar oder sperrt: im nächsten Lauf weiter
  }
  return { ok, fail, open: [...keys].filter((k) => !k.startsWith("p") && !(k in wh)).length };
}
const wh = (await prev("wh.json")) || {};
const nw = await resolveWh(seen, wh);
writeFileSync(`${OUT}/wh.json`, JSON.stringify(wh));
console.log(`Wowhead-Werte: ${nw.ok} neu, ${nw.fail} Fehler, ${nw.open} noch offen.`);

const icons = (await prev("icons.json")) || {};
const ni = await resolveIcons(seen, icons);
writeFileSync(`${OUT}/icons.json`, JSON.stringify(icons));
console.log(`Icons: ${ni.base} aus Basisdaten, ${ni.api} über die API, ${ni.open} noch offen.`);
tt.forEach((b, i) => writeFileSync(`${OUT}/tt-${i}.json`, JSON.stringify(b)));
// Händler-Verkaufspreise direkt vom Forever-Server (preview_item.sell_price), für alle Items mit Tooltip.
// Sie haben im Browser Vorrang vor data/vendor.json (Spieldateien und Classic-Lückenfüller).
const sellApi = {};
for (const b of tt) for (const [k, v] of Object.entries(b)) if (v && v[2] > 0) sellApi[k] = v[2];
writeFileSync(`${OUT}/sell.json`, JSON.stringify(sellApi));
console.log(`Händler-Verkaufspreise vom Server: ${Object.keys(sellApi).length}`);
writeFileSync(`${OUT}/names-de_DE.json`, JSON.stringify(names));
writeFileSync(`${OUT}/names-en_US.json`, JSON.stringify(namesEn));
writeFileSync(`${OUT}/index.json`, JSON.stringify(index));
console.log(`Namen: ${nr.ok} neu, ${nr.open} noch offen. Fehlgeschlagen: ${failed} Fraktionen.`);
if (failed && !index.rulesets.some((r) => r.houses.length)) process.exit(1);
