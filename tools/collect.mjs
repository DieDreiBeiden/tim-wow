// Stündlicher Preisverlauf für Tim (läuft als GitHub Action, siehe .github/workflows/history.yml).
// Lädt alle Auktionshäuser der gewählten Spielstile, verdichtet sie zu Marktwert, Mindestpreis und Menge
// pro Item und speichert sie verschlüsselt (AES-256-GCM, Schlüssel aus Client ID + Secret) in OUT_DIR.
import { gzipSync, gunzipSync } from "node:zlib";
import { pbkdf2Sync, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import "../market.js";

const env = (k, d) => process.env[k] || d;
const ID = env("BLIZZARD_CLIENT_ID"), SECRET = env("BLIZZARD_CLIENT_SECRET");
const REGION = env("REGION", "eu"), RULESETS = env("RULESETS", "Normal");
const OUT = env("OUT_DIR", "history");
const API = env("API_BASE", `https://${REGION}.api.blizzard.com`), OAUTH = env("OAUTH_URL", "https://oauth.battle.net/token");
const KEEP_DAYS = 14, KEEP_HOURS = 48, ITER = 200000, DAY = 86400000;
if (!ID || !SECRET) { console.error("BLIZZARD_CLIENT_ID und BLIZZARD_CLIENT_SECRET fehlen (Repo-Secrets)."); process.exit(1); }
const NS = `dynamic-forever-${REGION}`;

// ---------- Verschlüsselung: "TIM1" | salt(16) | iv(12) | ciphertext | tag(16) ----------
const keyFor = (salt) => pbkdf2Sync(`${ID}:${SECRET}`, salt, ITER, 32, "sha256");
function seal(obj) {
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyFor(salt), iv);
  const body = Buffer.concat([c.update(gzipSync(JSON.stringify(obj))), c.final(), c.getAuthTag()]);
  return Buffer.concat([Buffer.from("TIM1"), salt, iv, body]);
}
function open(buf) {
  if (buf.subarray(0, 4).toString() !== "TIM1") throw new Error("Unbekanntes Format");
  const salt = buf.subarray(4, 20), iv = buf.subarray(20, 32), data = buf.subarray(32, buf.length - 16), tag = buf.subarray(buf.length - 16);
  const d = createDecipheriv("aes-256-gcm", keyFor(salt), iv); d.setAuthTag(tag);
  return JSON.parse(gunzipSync(Buffer.concat([d.update(data), d.final()])));
}

// ---------- Blizzard-API ----------
let token;
async function getToken() {
  const r = await fetch(OAUTH, { method: "POST", body: "grant_type=client_credentials",
    headers: { Authorization: "Basic " + Buffer.from(`${ID}:${SECRET}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" } });
  if (!r.ok) throw new Error(`Token: HTTP ${r.status}`);
  token = (await r.json()).access_token;
}
async function api(path, params = {}) {
  const u = new URL(API + path); for (const [k, v] of Object.entries({ namespace: NS, ...params })) u.searchParams.set(k, v);
  for (let a = 0; a < 4; a++) {
    const r = await fetch(u, { headers: { Authorization: "Bearer " + token } });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 2000 * (a + 1))); continue; }
    if (!r.ok) { const e = new Error(`HTTP ${r.status} ${u.pathname}`); e.status = r.status; throw e; }
    return { data: await r.json(), lastMod: r.headers.get("last-modified") };
  }
  throw new Error(`Zu viele Versuche: ${u.pathname}`);
}
const arr = (o) => Array.isArray(o) ? o : Object.values(o || {}).find(Array.isArray) || [];
const nameEn = (n) => typeof n === "string" ? n : (n?.en_US ?? n?.en_GB ?? "");

// ---------- Verdichten ----------
function summarize(auctions) {
  const by = new Map();
  for (const a of auctions) {
    const it = a.item || {}, key = it.pet_species_id ? "p" + it.pet_species_id : String(it.id), q = a.quantity || 1;
    const unit = a.unit_price != null ? a.unit_price : (a.buyout ? a.buyout / q : null);
    if (!by.has(key)) by.set(key, []);
    by.get(key).push([unit, q]);
  }
  const out = {};
  for (const [k, rows] of by) {
    const mkt = globalThis.timMarket(rows); if (mkt == null) continue;
    const min = Math.min(...rows.filter((r) => r[0] != null).map((r) => r[0]));
    out[k] = [mkt, Math.round(min), rows.reduce((s, r) => s + r[1], 0)];
  }
  return out;
}

// Datei-Inhalt: { v, t (letzter Abruf), days: { "YYYY-MM-DD": { key: [summeMarkt, anzahl, min, summeMenge] } }, hours: [[t, {key: [markt, min, menge]}]] }
function update(state, t, snap) {
  state ||= { v: 1, t: 0, days: {}, hours: [] };
  if (t <= state.t) return { state, changed: false };          // Blizzard hat noch nicht aktualisiert
  const d = new Date(t).toISOString().slice(0, 10), day = (state.days[d] ||= {});
  for (const [k, [m, mn, q]] of Object.entries(snap)) {
    const x = day[k]; if (x) { x[0] += m; x[1]++; x[2] = Math.min(x[2], mn); x[3] += q; } else day[k] = [m, 1, mn, q];
  }
  state.hours.push([t, snap]);
  state.hours = state.hours.filter(([ht]) => ht > t - KEEP_HOURS * 3600000);
  const cut = new Date(t - KEEP_DAYS * DAY).toISOString().slice(0, 10);
  for (const k of Object.keys(state.days)) if (k < cut) delete state.days[k];
  state.t = t;
  return { state, changed: true };
}

// ---------- Ablauf ----------
await getToken();
mkdirSync(OUT, { recursive: true });
const wanted = RULESETS.split(",").map((s) => s.trim().toLowerCase());
const rulesets = arr((await api("/data/wow/ruleset/index")).data.rulesets ?? []).filter((r) => wanted.includes(String(r.id)) || wanted.includes(nameEn(r.name).toLowerCase()));
if (!rulesets.length) throw new Error(`Spielstil nicht gefunden: ${RULESETS}`);
let changed = 0, failed = 0;
const index = existsSync(`${OUT}/index.json`) ? JSON.parse(readFileSync(`${OUT}/index.json`)) : { files: {} };
for (const rs of rulesets) {
  const houses = arr((await api(`/data/wow/ruleset/${rs.id}/auctions/`)).data.auctions ?? []);
  for (const h of houses) {
    const file = `${REGION}-${rs.id}-${h.id}.bin`, base = `/data/wow/ruleset/${rs.id}/auctions/${h.id}`;
    try {
      const a = await api(base);
      let auctions = a.data.auctions || [];
      try { auctions = auctions.concat((await api(base + "/commodities")).data.auctions || []); } catch (e) { if (e.status !== 404) throw e; }
      const t = Date.parse(a.lastMod) || Date.now();
      let state = null;
      if (existsSync(`${OUT}/${file}`)) { try { state = open(readFileSync(`${OUT}/${file}`)); } catch { console.warn(`${file}: alter Stand nicht lesbar (anderer Schlüssel?), starte neu`); } }
      const r = update(state, t, summarize(auctions));
      if (r.changed) { writeFileSync(`${OUT}/${file}`, seal(r.state)); changed++; index.files[file] = t; }
      console.log(`${file}: ${auctions.length} Auktionen, ${r.changed ? "gespeichert" : "unverändert"}`);
    } catch (e) { failed++; console.error(`${file}: ${e.message}`); }
  }
}
index.updated = new Date().toISOString();
writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 1));
console.log(`Fertig: ${changed} aktualisiert, ${failed} fehlgeschlagen.`);
if (failed && !changed) process.exit(1);
