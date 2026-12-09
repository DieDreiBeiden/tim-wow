// Händlerpreise, Rezepte, Item-Eigenschaften und englische Itemnamen aus den Spieldateien (DB2) des aktuellen WoW-Forever-Builds.
// Quelle: wago.tools (dieselbe Quelle, die TradeSkillMaster für LibBonusId nutzt).
// Ergänzt um data/base-*.json (wow-classic-items, MIT) für Items, die im Forever-Build fehlen.
// Aufruf: node tools/gamedata.mjs [--force]
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const DATA = new URL("../data/", import.meta.url);
const PROF = { 164: "Blacksmithing", 165: "Leatherworking", 171: "Alchemy", 185: "Cooking", 186: "Mining", 197: "Tailoring",
  202: "Engineering", 333: "Enchanting", 129: "First Aid", 755: "Jewelcrafting", 773: "Inscription" };

function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
async function get(url) {
  for (let a = 0; a < 4; a++) {
    const r = await fetch(url);
    if (r.ok) return r;
    await new Promise((s) => setTimeout(s, 3000 * (a + 1)));
  }
  throw new Error(`Download fehlgeschlagen: ${url}`);
}
const table = async (name, build) => parseCsv(await (await get(`https://wago.tools/db2/${name}/csv?build=${build}`)).text());

const build = (await (await get("https://wago.tools/api/builds/wowf/latest")).json()).version;
const metaFile = new URL("gamedata.json", DATA);
const old = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile)) : {};
if (old.build === build && !process.argv.includes("--force")) { console.log(`Build ${build} ist bereits verarbeitet.`); process.exit(0); }
console.log(`Verarbeite WoW-Forever-Build ${build} …`);

const [sparse, sla, effects, reagents, itemTab, deLoot] = await Promise.all(["ItemSparse", "SkillLineAbility", "SpellEffect", "SpellReagents", "Item", "ItemDisenchantLoot"].map((t) => table(t, build)));
const base = JSON.parse(readFileSync(new URL("base-vendor.json", DATA)));
// base-items.json: { items: { id: [itemLevel, qualität, mindeststufe] }, skill: { "itemId|Beruf": Skill } } aus wow-classic-items
const baseItems = JSON.parse(readFileSync(new URL("base-items.json", DATA)));

// Händlerpreise: Forever-Build hat Vorrang, Classic-Daten füllen Lücken.
const sell = { ...base.sell }, buy = {}, names = {};
for (const it of sparse) {
  const id = it.ID, sp = +it.SellPrice, bp = +it.BuyPrice, stack = Math.max(1, +it.VendorStackCount || 1);
  if (sp > 0) sell[id] = sp; else delete sell[id];
  if (it.Display_lang) names[id] = [it.Display_lang, +it.OverallQualityID];
  // Ob ein Händler das Item verkauft, steht nicht in den Spieldateien: nur für bekannte Händlerware übernehmen.
  if (base.buy[id] != null && bp > 0) buy[id] = Math.round(bp / stack);
}
for (const [id, p] of Object.entries(base.buy)) if (buy[id] == null) buy[id] = p;

// Rezepte: Berufsfähigkeit -> Zauber -> erzeugtes Item (Effekt 24) + Reagenzien
const create = new Map();
for (const e of effects) if (e.Effect === "24" && +e.EffectItemType > 0 && !create.has(e.SpellID)) create.set(e.SpellID, [+e.EffectItemType, Math.max(1, Math.round(+e.EffectBasePointsF || 1))]);
const reag = new Map(reagents.map((r) => [r.SpellID, r]));
const recipes = [], seen = new Set();
for (const a of sla) {
  const prof = PROF[a.SkillLine], c = create.get(a.Spell), r = reag.get(a.Spell);
  if (!prof || !c || !r || seen.has(a.Spell)) continue;
  const list = [];
  for (let i = 0; i < 8; i++) { const id = +r[`Reagent_${i}`], n = +r[`ReagentCount_${i}`]; if (id > 0 && n > 0) list.push([id, n]); }
  if (!list.length) continue;
  seen.add(a.Spell);
  // Der Forever-Build führt den nötigen Skill nicht (MinSkillLineRank ist fast immer 1): Wert aus wow-classic-items, sonst 0 = unbekannt.
  const skill = baseItems.skill[`${c[0]}|${prof}`] || (+a.MinSkillLineRank > 1 ? +a.MinSkillLineRank : 0);
  recipes.push([c[0], prof, skill, c[1], c[1], list]);
}

// Item-Eigenschaften für Kategorien, Filter und Entzaubern:
// { id: [klasse, unterklasse, platz, itemLevel, qualität, mindeststufe, berufsskill, entzauberbar 0|1] }
// Entzauberbar: Waffe/Rüstung, Qualität und Item-Level liegen in einem Bereich von ItemDisenchantLoot,
// und das Item trägt nicht das Kennzeichen "nicht entzauberbar" (Flags_0 & 0x8000).
// Item.csv deckt alle Items ab, ItemSparse nur einen Teil: Level, Qualität und Mindeststufe dann aus wow-classic-items.
const sp = new Map(sparse.map((r) => [r.ID, r]));
const deRange = deLoot.map((r) => [+r.Class, +r.Quality, +r.MinLevel, +r.MaxLevel]);
const items = {};
for (const row of itemTab) {
  const c = +row.ClassID, sc = +row.SubclassID, it = sp.get(row.ID), b = baseItems.items[row.ID];
  if (!it && !b) { items[row.ID] = [c, sc, +row.InventoryType, 0, -1, 0, 0, 0]; continue; }
  const q = it ? +it.OverallQualityID : b[1], il = it ? +it.ItemLevel : b[0];
  const noDe = it ? (+it.Flags_0 >>> 0) & 0x8000 : 0;
  const de = (c === 2 || c === 4) && !noDe && deRange.some(([dc, dq, a, z]) => dc === c && dq === q && il >= a && il <= z);
  items[row.ID] = [c, sc, +row.InventoryType, il, q, it ? +it.RequiredLevel : b[2], it ? +it.RequiredSkillRank || 0 : 0, de ? 1 : 0];
}

const src = `WoW-Forever-Build ${build} (Spieldateien über wago.tools), ergänzt um wow-classic-items 2.0.1 (MIT)`;
writeFileSync(new URL("vendor.json", DATA), JSON.stringify({ source: src, sell, buy }));
writeFileSync(new URL("recipes.json", DATA), JSON.stringify({ source: src, recipes }));
writeFileSync(new URL("names-en.json", DATA), JSON.stringify(names));
writeFileSync(new URL("items.json", DATA), JSON.stringify(items));
writeFileSync(metaFile, JSON.stringify({ build, generated: new Date().toISOString(), items: sparse.length, recipes: recipes.length }, null, 1) + "\n");
console.log(`Fertig: ${Object.keys(sell).length} Händler-Ankaufspreise, ${Object.keys(buy).length} Händler-Verkaufspreise, ${recipes.length} Rezepte.`);
