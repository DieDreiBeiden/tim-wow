// Gemeinsame Marktwert-Berechnung für die Website und die GitHub Action (tools/collect.mjs).
// rows: [[preisProStück | null, anzahlAuktionen], ...]
// Gezählt wird wie bei TSM nach Auktionen, nicht nach Stück: Eine Auktion mit 20 Stück zählt einmal.
// Die günstigsten 15–30 % der Auktionen, Abbruch bei einem Preissprung von mindestens 20 %,
// danach Ausreißer jenseits von 1,5 Standardabweichungen verwerfen und mitteln.
globalThis.timMarket = function timMarket(rows) {
  const r = rows.filter((x) => x[0] != null).map((x) => [x[0], x[1]]).sort((a, b) => a[0] - b[0]);
  const N = r.reduce((s, x) => s + x[1], 0);
  if (!N) return null;
  const lo = Math.max(1, Math.ceil(N * 0.15)), hi = Math.max(lo, Math.floor(N * 0.3));
  const take = []; let cnt = 0, prev = null;
  for (const [u, q] of r) {
    if (cnt >= hi) break;
    if (cnt >= lo && prev != null && u >= prev * 1.2) break;
    const n = Math.min(q, hi - cnt); take.push([u, n]); cnt += n; prev = u;
  }
  const mean = take.reduce((s, [u, n]) => s + u * n, 0) / cnt;
  const sd = Math.sqrt(take.reduce((s, [u, n]) => s + n * (u - mean) ** 2, 0) / cnt);
  const keep = take.filter(([u]) => sd === 0 || Math.abs(u - mean) <= 1.5 * sd);
  const kn = keep.reduce((s, [, n]) => s + n, 0);
  return Math.round(keep.reduce((s, [u, n]) => s + u * n, 0) / kn);
};
