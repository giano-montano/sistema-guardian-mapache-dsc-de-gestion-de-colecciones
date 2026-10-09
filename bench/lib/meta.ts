// Contexto de cada corrida: quién, desde dónde, contra qué commit y qué dataset. Se guarda en
// results/raw/runs/<run_id>.json y el run_id va en cada fila del CSV. Así un número del informe
// siempre se puede rastrear a su configuración exacta.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { ROOT, args, ENV_FILE } from "./env.ts";
import { request, json } from "./http.ts";
import { RAW_DIR } from "./csv.ts";

export interface Origin {
  city: string;
  region: string;
  asn: string;
  org: string;
  ip_hash: string;
  label: string;
}

export function git() {
  try {
    const sha = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();
    const dirty = execSync("git status --porcelain -- api bench worker tools", { cwd: ROOT }).toString().trim().length > 0;
    return { sha, dirty };
  } catch {
    return { sha: "unknown", dirty: true };
  }
}

/** Origen de red (ipinfo). La IP no se guarda: solo un hash corto para detectar cambios de red entre corridas. */
export async function origin(): Promise<Origin> {
  const cache = path.resolve(ROOT, "results/raw/runs/.origin.json");
  try {
    const c = JSON.parse(fs.readFileSync(cache, "utf8"));
    if (Date.now() - c.at < 30 * 60_000) return c.origin;
  } catch {
    /* sin caché */
  }
  const t = await request("https://ipinfo.io/json", { agent: "fresh", timeoutMs: 10_000 });
  const j = t.ok ? json<{ ip: string; city: string; region: string; org: string }>(t) : { ip: "", city: "?", region: "?", org: "?" };
  const asn = (j.org ?? "").split(" ")[0];
  const o: Origin = {
    city: j.city,
    region: j.region,
    asn,
    org: j.org,
    ip_hash: j.ip ? (await import("node:crypto")).createHash("sha256").update(j.ip).digest("hex").slice(0, 8) : "",
    label: `${(j.city ?? "?").replace(/\s+/g, "")}(${asn})`,
  };
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, JSON.stringify({ at: Date.now(), origin: o }));
  return o;
}

export function newRunId(exp: string) {
  const ts = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  // El objetivo puede ser una URL: el run_id también es nombre de archivo.
  return `${exp.replace(/^https?:\/\//, "").replace(/[^A-Za-z0-9._-]+/g, "_")}-${ts}-${randomBytes(2).toString("hex")}`;
}

/** Candado: dos corridas simultáneas contra los mismos objetivos contaminan las mediciones. */
export function acquireLock(runId: string) {
  const lock = path.resolve(ROOT, "results/raw/runs/.bench.lock");
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  if (fs.existsSync(lock)) {
    const prev = JSON.parse(fs.readFileSync(lock, "utf8"));
    let alive = false;
    try {
      process.kill(prev.pid, 0);
      alive = true;
    } catch {
      /* proceso muerto: candado huérfano */
    }
    if (alive && !args.includes("--force"))
      throw new Error(`Hay otra corrida en curso (${prev.runId}, pid ${prev.pid}). Espera o usa --force si sabes lo que haces.`);
  }
  fs.writeFileSync(lock, JSON.stringify({ runId, pid: process.pid, at: new Date().toISOString() }));
  const release = () => {
    try {
      if (JSON.parse(fs.readFileSync(lock, "utf8")).pid === process.pid) fs.unlinkSync(lock);
    } catch {
      /* ya liberado */
    }
  };
  process.on("exit", release);
  process.on("SIGINT", () => process.exit(130));
}

export async function health(base: string) {
  const t = await request(`${base}/health`, { agent: "fresh", timeoutMs: 120_000 });
  return { timing: { ttfbMs: t.ttfbMs, totalMs: t.totalMs, status: t.status }, body: t.ok ? json<Record<string, unknown>>(t) : { error: t.error ?? t.status } };
}

export function saveRun(runId: string, ctx: Record<string, unknown>) {
  const file = path.resolve(ROOT, RAW_DIR, "runs", `${runId}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        runId,
        startedAt: new Date().toISOString(),
        argv: process.argv.slice(2),
        envFile: ENV_FILE,
        git: git(),
        machine: { os: `${os.type()} ${os.release()}`, cpus: os.cpus().length, node: process.version },
        ...ctx,
      },
      null,
      2,
    ),
  );
  return file;
}

export function loadManifest(p?: string) {
  const file = path.resolve(ROOT, p ?? process.env.BENCH_MANIFEST ?? "data/synth/matp-20000.manifest.json");
  if (!fs.existsSync(file)) throw new Error(`No existe el manifiesto ${file}. Genera el sintético con tools/synth.`);
  return JSON.parse(fs.readFileSync(file, "utf8")) as {
    datasetId: string;
    rows: number;
    codesExisting: string[];
    codeVariants: { code: string; variants: string[] }[];
    codesMissing: string[];
    collections: string[];
    thesaurus: { label: string; parent: string | null }[];
    thesaurusRoots: string[];
    searchTerms: string[];
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
