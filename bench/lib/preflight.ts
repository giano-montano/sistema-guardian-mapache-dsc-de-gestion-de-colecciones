// Verificaciones previas a cualquier medición. Si algo no cuadra, la corrida no se hace:
// una medición contra el commit equivocado, el dataset equivocado o desde una VPN no sirve.
import { Api, json } from "./client.ts";
import { flag, need } from "./env.ts";
import { git, health, loadManifest, origin, type Origin } from "./meta.ts";

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
  fatal: boolean;
}

export async function preflight(target: string, base: string, opts: { manifest?: string; expectRows?: number; needLogin?: boolean } = {}) {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string, fatal = true) => checks.push({ name, ok, detail, fatal });

  const o: Origin = await origin();
  const expected = process.env.BENCH_EXPECTED_ASN || "AS265691";
  add("origen", o.asn === expected || target === "local", `${o.label} (esperado ${expected})`, !flag("allow-origin"));

  const h = await health(base);
  const body = h.body as { config?: { gitSha?: string; runtime?: string; importMode?: string }; instance?: { seq: number } };
  add("health", h.timing.status === 200, `HTTP ${h.timing.status} en ${h.timing.totalMs.toFixed(0)} ms`);
  const g = git();
  const remoteSha = body.config?.gitSha ?? "?";
  add("commit", target === "local" || remoteSha.startsWith(g.sha) || g.sha.startsWith(remoteSha), `desplegado ${remoteSha} · local ${g.sha}${g.dirty ? " (con cambios sin commit)" : ""}`, !flag("allow-sha"));

  const api = new Api(base);
  const info = await api.lab("GET", "/info");
  const inf = info.ok ? json<{ counts: { active: number }; meta: { dataset?: { datasetId: string } } }>(info) : null;
  add("lab_token", info.ok, info.ok ? "ok" : `HTTP ${info.status}`);
  if (inf) {
    let m: ReturnType<typeof loadManifest> | undefined;
    try {
      m = loadManifest(opts.manifest);
    } catch (e) {
      add("manifiesto", false, (e as Error).message);
    }
    if (m) {
      add("dataset", inf.meta.dataset?.datasetId === m.datasetId, `BD=${inf.meta.dataset?.datasetId ?? "(sin sembrar)"} · manifiesto=${m.datasetId}`);
      const want = opts.expectRows ?? m.rows;
      add("piezas", inf.counts.active >= want, `${inf.counts.active} activas (mínimo ${want})`);
    }
  }
  if (opts.needLogin !== false) {
    try {
      await api.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"));
      add("login", true, "ok");
    } catch (e) {
      add("login", false, (e as Error).message);
    }
  }
  const date = h.timing.status === 200 ? new Date() : null;
  add("reloj", !!date, "se usa la hora local en UTC para todas las filas", false);
  return { checks, ok: checks.every((c) => c.ok || !c.fatal), origin: o, health: h.body, info: inf };
}

export function printChecks(target: string, checks: Check[]) {
  console.log(`\n[preflight ${target}]`);
  for (const c of checks) console.log(`  ${c.ok ? "✓" : c.fatal ? "✗" : "!"} ${c.name.padEnd(11)} ${c.detail}`);
}
