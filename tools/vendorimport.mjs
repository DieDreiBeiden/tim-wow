// Händlerangebote aus WoW Forever einlesen: data/scans/*.lua sind SavedVariables des Addons "Tim Händler"
// (addon/TimHaendler). Ergebnis:
//   OUT/vendor.json   data/vendor.json, "Händler verkauft" mit den Forever-Beobachtungen überschrieben bzw. ergänzt
//   OUT/vendors.json  { itemId: [[npcId, begrenzt 0|1], …] } und { npcs: { npcId: [Name, Zone, Fraktion] } }
// Aufruf: node tools/vendorimport.mjs [OUT]  (Standard: data)
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";

const DATA = new URL("../data/", import.meta.url);
const OUT = process.argv[2] || new URL("../data/", import.meta.url).pathname;

// Kleiner Leser für Lua-Tabellen, wie WoW sie in SavedVariables schreibt.
function parseLua(src) {
  let i = 0;
  const ws = () => {
    for (;;) {
      while (/\s/.test(src[i])) i++;
      if (src.startsWith("--", i)) { while (i < src.length && src[i] !== "\n") i++; } else break;
    }
  };
  const value = () => {
    ws();
    const c = src[i];
    if (c === "{") return table();
    if (c === '"' || c === "'") return str();
    if (src.startsWith("true", i)) { i += 4; return true; }
    if (src.startsWith("false", i)) { i += 5; return false; }
    if (src.startsWith("nil", i)) { i += 3; return null; }
    const m = /^-?(0x[0-9a-f]+|\d+(\.\d+)?(e[+-]?\d+)?)/i.exec(src.slice(i, i + 40));
    if (!m) throw new Error(`Unerwartetes Zeichen an Stelle ${i}`);
    i += m[0].length; return Number(m[0]);
  };
  const str = () => {
    const q = src[i++]; let s = "";
    while (src[i] !== q) {
      if (src[i] === "\\") { const n = src[++i]; s += n === "n" ? "\n" : n === "t" ? "\t" : n; i++; } else s += src[i++];
    }
    i++; return s;
  };
  const table = () => {
    i++; const t = {}; let n = 1;
    for (;;) {
      ws();
      if (src[i] === "}") { i++; return t; }
      let key;
      if (src[i] === "[") { i++; key = value(); ws(); i++; ws(); i++; } // [key] =
      else {
        const m = /^[A-Za-z_]\w*\s*=/.exec(src.slice(i, i + 80));
        if (m) { key = m[0].replace(/\s*=$/, ""); i += m[0].length; }
      }
      const v = value();
      t[key ?? n++] = v;
      ws(); if (src[i] === "," || src[i] === ";") i++;
    }
  };
  const vars = {};
  for (;;) {
    ws(); if (i >= src.length) break;
    const m = /^([A-Za-z_]\w*)\s*=/.exec(src.slice(i, i + 80));
    if (!m) throw new Error(`Unerwarteter Inhalt an Stelle ${i}`);
    i += m[0].length; vars[m[1]] = value();
  }
  return vars;
}

// Rufrabatt (Classic): Wohlwollend 10 %, Respektvoll 15 %, Ehrfürchtig 20 %. Freundlich und darunter: kein Rabatt.
const DISCOUNT = { 6: 0.1, 7: 0.15, 8: 0.2 };

const vendor = JSON.parse(readFileSync(new URL("vendor.json", DATA)));
const dir = new URL("scans/", DATA);
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".lua")) : [];
const npcs = {}, seen = {}; // seen[itemId] = { p: Preis pro Stück, r: Ruf der Beobachtung, t, lim, ext, npcs: Map }
for (const f of files) {
  let db;
  try { db = parseLua(readFileSync(new URL(f, dir), "utf8")).TimHaendlerDB; } catch (e) { console.warn(`${f}: ${e.message}`); continue; }
  for (const [npcId, v] of Object.entries(db?.npcs || {})) {
    if ((npcs[npcId]?.t || 0) <= (v.t || 0)) npcs[npcId] = { n: v.n, z: v.z, f: v.f, t: v.t || 0 };
    for (const [itemId, a] of Object.entries(v.i || {})) {
      const [price, qty, avail, ext] = [a[1], a[2] || 1, a[3], a[4]];
      const s = (seen[itemId] ||= { npcs: new Map() });
      s.npcs.set(npcId, avail !== -1 ? 1 : 0);
      if (!(price > 0) || ext) { s.ext ||= !!ext; continue; }
      const r = v.r || 4, base = Math.round(price / qty / (1 - (DISCOUNT[r] || 0)));
      // Unbegrenzte Ware vor begrenzter, dann niedrigster Ruf (kein Rabatt herauszurechnen), dann neueste Beobachtung.
      const lim = avail !== -1 ? 1 : 0;
      const better = s.p == null || lim < s.lim || (lim === s.lim && (r < s.r || (r === s.r && (v.t || 0) > s.t)));
      if (better) Object.assign(s, { p: base, r, t: v.t || 0, lim });
    }
  }
}

let neu = 0, geaendert = 0;
const items = {};
for (const [id, s] of Object.entries(seen)) {
  items[id] = [...s.npcs].map(([n, lim]) => [+n, lim]);
  if (s.p == null || s.lim) continue; // nur unbegrenzte Ware mit Goldpreis zählt als "Händler verkauft"
  if (vendor.buy[id] == null) neu++; else if (vendor.buy[id] !== s.p) geaendert++;
  vendor.buy[id] = s.p;
}
if (files.length) vendor.source += `; Händlerangebote aus WoW Forever: ${Object.keys(npcs).length} Händler (Addon Tim Händler)`;
writeFileSync(`${OUT}/vendor.json`, JSON.stringify(vendor));
writeFileSync(`${OUT}/vendors.json`, JSON.stringify({ items, npcs: Object.fromEntries(Object.entries(npcs).map(([k, v]) => [k, [v.n, v.z, v.f]])) }));
console.log(`Händler-Scans: ${files.length} Dateien, ${Object.keys(npcs).length} Händler, ${Object.keys(items).length} Items; ${neu} neu, ${geaendert} Preise geändert.`);
