// Tim-Datenabruf (läuft stündlich als GitHub Action, siehe .github/workflows/site.yml).
// Wie bei TSM ruft nur der Server die Blizzard-API ab, mit dem Zugang aus den Repo-Secrets.
// Ergebnis in OUT_DIR (wird mit der Website veröffentlicht):
//   index.json                 Spielstile, Auktionshäuser, Stand
//   ah-<spielstil>-<haus>.json Aktuelle Angebote pro Item als Preisstufen
//   hist-<spielstil>-<haus>.json  Verlauf: 24 Stunden stündlich, 14 Tage als Tagesmittel
//   names-de_DE.json           Deutsche Itemnamen, Qualität, Kategorie
// Der bisherige Stand wird vor dem Lauf von der veröffentlichten Website geladen (PREV_URL).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pbkdf2Sync, createDecipheriv } from "node:crypto";
import "../market.js";

const env = (k, d) => process.env[k] || d;
const ID = env("BLIZZARD_CLIENT_ID"), SECRET = env("BLIZZARD_CLIENT_SECRET");
const REGION = env("REGION", "eu"), RULESETS = env("RULESETS", "Normal"), LOCALE = env("LOCALE", "de_DE");
const OUT = env("OUT_DIR", "_site/data/live"), PREV = env("PREV_URL", ""), LEGACY = env("LEGACY_DIR", "");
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
// Einmalige Übernahme des früher verschlüsselten Verlaufs (Branch "history", *.bin)
function legacyHist(rsId, houseId) {
  const f = `${LEGACY}/${REGION}-${rsId}-${houseId}.bin`;
  if (!LEGACY || !existsSync(f)) return null;
  try {
    const b = readFileSync(f), salt = b.subarray(4, 20), iv = b.subarray(20, 32), tag = b.subarray(b.length - 16);
    const d = createDecipheriv("aes-256-gcm", pbkdf2Sync(`${ID}:${SECRET}`, salt, 200000, 32, "sha256"), iv); d.setAuthTag(tag);
    const s = JSON.parse(gunzipSync(Buffer.concat([d.update(b.subarray(32, b.length - 16)), d.final()])));
    console.log(`${f}: alten Verlauf übernommen`);
    return s;
  } catch { return null; }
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
    const mkt = globalThis.timMarket(lv.map((l) => [l[0], l[1]]));
    const priced = lv.filter((l) => l[0] != null);
    if (mkt != null) snap[k] = [mkt, priced[0][0], lv.reduce((s, l) => s + l[1], 0)];
  }
  return { out, snap };
}

// Verlauf: { v, t, days: { "YYYY-MM-DD": { key: [summeMarkt, anzahl, min, summeMenge] } }, hours: [[t, { key: [markt, min, menge] }]] }
function update(state, t, snap) {
  state ||= { v: 1, t: 0, days: {}, hours: [] };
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

// ---------- Itemnamen ----------
async function resolveNames(keys, names) {
  const enFile = new URL("../data/names-en.json", import.meta.url);
  const en = existsSync(enFile) ? JSON.parse(readFileSync(enFile)) : {};
  const Q = ["POOR", "COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY", "ARTIFACT", "HEIRLOOM"];
  const todo = [...keys].filter((k) => !names[k]).slice(0, NAME_LIMIT);
  let i = 0, ok = 0;
  const one = async (k) => {
    const pet = k.startsWith("p"), id = pet ? k.slice(1) : k;
    try {
      let data;
      try { data = (await api(pet ? `/data/wow/pet/${id}` : `/data/wow/item/${id}`, { namespace: NS.stat, locale: LOCALE })).data; }
      catch (e) { if (e.status !== 404 || pet) throw e; data = (await api(`/data/wow/item/${id}`, { namespace: NS.fallback, locale: LOCALE })).data; }
      names[k] = pet ? [loc(data.name), "COMMON", "Haustier", loc(data.battle_pet_type?.name)]
        : [loc(data.name), data.quality?.type || "COMMON", loc(data.item_class?.name), loc(data.item_subclass?.name)];
      ok++;
    } catch (e) {
      if (e.status === 404) names[k] = en[id] ? [en[id][0], Q[en[id][1]] || "COMMON", "", ""] : [`Item ${id}`, "POOR", "", ""];
    }
  };
  await Promise.all(Array.from({ length: 10 }, async () => { while (i < todo.length) await one(todo[i++]); }));
  return { asked: todo.length, ok, open: [...keys].filter((k) => !names[k]).length };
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
const names = (await prev(`names-${LOCALE}.json`)) || {};
const seen = new Set();
let failed = 0;
for (const rs of rulesets) {
  const houses = arr((await api(`/data/wow/ruleset/${rs.id}/auctions/`, { locale: LOCALE })).data.auctions ?? []);
  const entry = { id: rs.id, name: loc(rs.name) || nameEn(rs.name) || `Spielstil ${rs.id}`, houses: [] };
  for (const h of houses) {
    const base = `/data/wow/ruleset/${rs.id}/auctions/${h.id}`, tag = `${rs.id}-${h.id}`;
    try {
      const a = await api(base);
      const items = {};
      ladders(a.data.auctions || [], "a", items);
      let nc = 0;
      try { const c = (await api(base + "/commodities")).data.auctions || []; nc = c.length; ladders(c, "c", items); }
      catch (e) { if (e.status !== 404) throw e; }
      const t = Date.parse(a.lastMod) || Date.now(), na = (a.data.auctions || []).length;
      const { out, snap } = finish(items);
      Object.keys(out).forEach((k) => seen.add(k));
      writeFileSync(`${OUT}/ah-${tag}.json`, JSON.stringify({ t, auctions: na, commodities: nc, items: out }));
      const hist = update((await prev(`hist-${tag}.json`)) || legacyHist(rs.id, h.id), t, snap);
      writeFileSync(`${OUT}/hist-${tag}.json`, JSON.stringify(hist));
      entry.houses.push({ id: h.id, name: loc(h.name) || `Auktionshaus ${h.id}`, t, auctions: na, commodities: nc, items: Object.keys(out).length, days: Object.keys(hist.days).length });
      console.log(`${tag}: ${na} Auktionen, ${nc} Handelswaren, ${Object.keys(out).length} Items`);
    } catch (e) {
      failed++; console.error(`${tag}: ${e.message}`);
      // Letzten veröffentlichten Stand dieses Hauses behalten
      const pa = await prev(`ah-${tag}.json`), ph = await prev(`hist-${tag}.json`);
      if (pa) {
        writeFileSync(`${OUT}/ah-${tag}.json`, JSON.stringify(pa)); if (ph) writeFileSync(`${OUT}/hist-${tag}.json`, JSON.stringify(ph));
        Object.keys(pa.items).forEach((k) => seen.add(k));
        entry.houses.push({ id: h.id, name: loc(h.name) || `Auktionshaus ${h.id}`, t: pa.t, auctions: pa.auctions, commodities: pa.commodities, items: Object.keys(pa.items).length, days: ph ? Object.keys(ph.days).length : 0, stale: true });
      }
    }
  }
  index.rulesets.push(entry);
}
const nr = await resolveNames(seen, names);
writeFileSync(`${OUT}/names-${LOCALE}.json`, JSON.stringify(names));
writeFileSync(`${OUT}/index.json`, JSON.stringify(index));
console.log(`Namen: ${nr.ok} neu, ${nr.open} noch offen. Fehlgeschlagen: ${failed} Häuser.`);
if (failed && !index.rulesets.some((r) => r.houses.length)) process.exit(1);
