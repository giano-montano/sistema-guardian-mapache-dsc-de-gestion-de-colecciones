// Escenarios de consulta compartidos por latency.ts y load.ts. Cada uno arma la URL a partir del
// manifiesto (códigos que existen, variantes equivalentes, códigos inexistentes, términos del tesauro).
import { loadManifest } from "./meta.ts";

export type Manifest = ReturnType<typeof loadManifest>;
export const SCENARIOS = ["by-code", "by-code-variant", "by-code-miss", "list", "attr", "fts", "combined", "ficha", "semantic"] as const;
export type Scenario = (typeof SCENARIOS)[number];

let i = 0;
const pick = <T>(xs: T[]) => xs[i++ % xs.length];
const rnd = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

export function scenarioPath(s: Scenario, m: Manifest, pieceIds: number[] = []): string {
  switch (s) {
    case "by-code":
      return `/pieces/by-code/${encodeURIComponent(pick(m.codesExisting))}`;
    case "by-code-variant":
      return `/pieces/by-code/${encodeURIComponent(rnd(pick(m.codeVariants).variants))}`;
    case "by-code-miss":
      return `/pieces/by-code/${encodeURIComponent(pick(m.codesMissing))}`;
    case "list":
      return `/pieces?page=${1 + Math.floor(Math.random() * 20)}&size=25`;
    case "attr":
      return `/pieces?term=${encodeURIComponent(rnd(m.thesaurusRoots))}&size=25`;
    case "fts":
      return `/pieces?q=${encodeURIComponent(rnd(m.searchTerms))}&size=25`;
    case "combined":
      return `/pieces?term=${encodeURIComponent(rnd(m.thesaurusRoots))}&q=${encodeURIComponent(rnd(m.searchTerms))}&size=25`;
    case "ficha":
      return `/pieces/${pieceIds.length ? rnd(pieceIds) : 1 + Math.floor(Math.random() * m.rows)}`;
    case "semantic":
      return `/search/semantic?q=${encodeURIComponent(`${rnd(m.searchTerms)} ${rnd(m.searchTerms)}`)}&k=10`;
  }
}

/** Mezcla de la carga de RNF-05: sobre todo búsquedas por código, más listados, filtros y fichas. */
export const LOAD_MIX: [Scenario, number][] = [
  ["by-code", 0.45],
  ["by-code-variant", 0.1],
  ["list", 0.15],
  ["attr", 0.1],
  ["fts", 0.1],
  ["ficha", 0.1],
];
export function pickMix(mix = LOAD_MIX): Scenario {
  let r = Math.random();
  for (const [s, w] of mix) if ((r -= w) <= 0) return s;
  return mix[0][0];
}

/** Umbral de RNF-04: 5 s (D-08, cerrada). 3 s (ERS v2, por corregir) queda como columna informativa. */
export const THRESHOLD_MS = 5000;
export const THRESHOLDS_MS = [THRESHOLD_MS, 3000];
export const verdict = (p95: number) => `${p95 < THRESHOLD_MS ? "✓ PASA" : "✗ NO PASA"} <5s  (informativo: ${p95 < 3000 ? "✓" : "✗"} <3s)`;
