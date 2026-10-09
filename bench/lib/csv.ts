// CSV crudo con esquema común (DECISIONS.md). Cada fila es una muestra; nada se promedia al escribir.
//   fecha_utc, run_id, experimento, objetivo, origen, region, config, metrica, muestra, valor, unidad, comando
// run_id agrupa las filas de una corrida y apunta a results/raw/runs/<run_id>.json con el contexto completo
// (commit, /health de cada objetivo, dataset, máquina). config es un JSON compacto sin secretos.
import * as fs from "node:fs";
import * as path from "node:path";
import { ENV_FILE, ROOT } from "./env.ts";

// Las corridas locales (ENV_FILE=.env.local) van aparte: validan herramientas, no son resultados de nube.
export const RAW_DIR = process.env.BENCH_RESULTS_DIR || (ENV_FILE?.endsWith(".env.local") ? "results/raw/local" : "results/raw");

export const HEADER = ["fecha_utc", "run_id", "experimento", "objetivo", "origen", "region", "config", "metrica", "muestra", "valor", "unidad", "comando"];

export interface Row {
  experimento: string;
  objetivo: string;
  region?: string;
  config?: Record<string, unknown> | string;
  metrica: string;
  muestra: number | string;
  valor: number | string;
  unidad: string;
  fecha_utc?: string;
}

const esc = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export class CsvWriter {
  readonly file: string;
  constructor(
    name: string,
    readonly runId: string,
    readonly origen: string,
    readonly comando: string,
  ) {
    this.file = path.resolve(ROOT, RAW_DIR, name);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (!fs.existsSync(this.file)) fs.writeFileSync(this.file, HEADER.join(",") + "\n");
  }
  write(r: Row) {
    const cfg = typeof r.config === "string" ? r.config : JSON.stringify(r.config ?? {});
    const line = [r.fecha_utc ?? new Date().toISOString(), this.runId, r.experimento, r.objetivo, this.origen, r.region ?? "", cfg, r.metrica, r.muestra, r.valor, r.unidad, this.comando];
    fs.appendFileSync(this.file, line.map(esc).join(",") + "\n");
  }
}

export function readCsv(file: string): Record<string, string>[] {
  const text = fs.readFileSync(file, "utf8");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push(cell), (cell = "");
    else if (ch === "\n") row.push(cell), rows.push(row), (row = []), (cell = "");
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  const [h, ...data] = rows;
  return data.filter((r) => r.length === h.length).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}
