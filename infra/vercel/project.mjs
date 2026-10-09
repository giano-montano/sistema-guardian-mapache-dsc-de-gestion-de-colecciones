// D-11 — Proyecto de Vercel Hobby por API, sin mostrar secretos. Idempotente.
//   node infra/vercel/project.mjs ensure        → crea el proyecto si no existe, escribe .vercel/project.json, imprime la URL
//   node infra/vercel/project.mjs env <GIT_SHA> → sincroniza las variables (runtime-env.mjs) para producción
// API: https://vercel.com/docs/rest-api (consultada el 2026-10-08).
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const NAME = process.env.VERCEL_PROJECT || "mapache-lab-api";
const token = process.env.VERCEL_TOKEN;
if (!token) throw new Error("Falta VERCEL_TOKEN");
const H = { authorization: `Bearer ${token}`, "content-type": "application/json" };

async function api(method, p, body) {
  const team = process.env.VERCEL_TEAM_ID;
  const url = `https://api.vercel.com${p}${team ? `${p.includes("?") ? "&" : "?"}teamId=${team}` : ""}`;
  const r = await fetch(url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, j };
}

if (!process.env.VERCEL_TEAM_ID) {
  const u = await api("GET", "/v2/user");
  process.env.VERCEL_TEAM_ID = u.j.user?.defaultTeamId ?? "";
}
const [cmd, sha] = process.argv.slice(2);
let p = await api("GET", `/v9/projects/${NAME}`);
if (p.status === 404) {
  p = await api("POST", "/v11/projects", { name: NAME, framework: null });
  if (!p.ok) throw new Error(`crear proyecto: ${p.status} ${JSON.stringify(p.j.error)}`);
  console.error(`proyecto ${NAME} creado`);
}
const project = p.j;
// Fluid compute (la instancia atiende varios requests a la vez) y región junto a Neon (D-06).
const want = { fluid: true, functionDefaultRegions: ["iad1"] };
const rc = project.resourceConfig ?? {};
if (rc.fluid !== true || JSON.stringify(rc.functionDefaultRegions) !== JSON.stringify(want.functionDefaultRegions)) {
  const u = await api("PATCH", `/v9/projects/${project.id}`, { resourceConfig: { ...want } });
  console.error(`resourceConfig: ${u.status}${u.ok ? "" : " " + JSON.stringify(u.j.error)}`);
}
fs.mkdirSync(path.join(root, ".vercel"), { recursive: true });
fs.writeFileSync(path.join(root, ".vercel/project.json"), JSON.stringify({ projectId: project.id, orgId: project.accountId }));

const domains = await api("GET", `/v9/projects/${project.id}/domains`);
const domain = domains.j.domains?.find((d) => d.name.endsWith(".vercel.app"))?.name ?? `${NAME}.vercel.app`;
const url = `https://${domain}`;

if (cmd === "env") {
  const list = JSON.parse(execFileSync(process.execPath, [path.join(root, "infra/runtime-env.mjs"), "json", "vercel", url], { encoding: "utf8" }));
  list.push({ key: "GIT_SHA", value: sha || "dev" });
  // Vercel ya entrega la IP real del cliente en x-forwarded-for (lo reescribe su borde).
  list.push({ key: "AUTH_IP_HEADERS", value: "x-forwarded-for" });
  const existing = (await api("GET", `/v10/projects/${project.id}/env`)).j.envs ?? [];
  const keep = new Set(list.map((e) => e.key));
  for (const e of existing) if (!keep.has(e.key)) await api("DELETE", `/v9/projects/${project.id}/env/${e.id}`);
  const r = await api(
    "POST",
    `/v10/projects/${project.id}/env?upsert=true`,
    list.map(({ key, value }) => ({ key, value, type: "encrypted", target: ["production"] })),
  );
  if (!r.ok) throw new Error(`variables: ${r.status} ${JSON.stringify(r.j.error)}`);
  console.error(`${list.length} variables sincronizadas (valores no mostrados)`);
}
console.log(url);
