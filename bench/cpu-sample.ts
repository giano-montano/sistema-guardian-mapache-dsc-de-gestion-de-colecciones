// E1 / D-11 — CPU activa por operación (Server-Timing `cpu`), insumo de la proyección contra las
// 4 h/mes de Vercel Hobby. Una muestra secuencial (sin concurrencia, para no contar CPU ajena).
//
//   npx tsx bench/cpu-sample.ts --target vercel --n 20
import { Api } from "./lib/client.ts";
import { need, opt, targetUrl } from "./lib/env.ts";
import { loadManifest } from "./lib/meta.ts";
import { scenarioPath, SCENARIOS } from "./lib/scenarios.ts";

const target = opt("target", "vercel")!;
const n = Number(opt("n", "20"));
const m = loadManifest(opt("manifest", "data/synth/matp-20000.manifest.json")!);
const api = new Api(targetUrl(target));
const cpu = (t: { server: Record<string, { dur?: number }> }) => t.server.cpu?.dur ?? NaN;
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const login: number[] = [];
for (let i = 0; i < Math.min(n, 5); i++) {
  login.push(cpu(await api.login(need("BENCH_USER_EMAIL"), need("BENCH_USER_PASSWORD"))));
  await new Promise((r) => setTimeout(r, 3500)); // límite de BetterAuth: 3 intentos / 10 s
}
console.log(`login           cpu mediana ${med(login).toFixed(1)} ms  (${login.map((x) => x.toFixed(0)).join(" ")})`);
for (const s of SCENARIOS.filter((s) => s !== "semantic")) {
  const xs: number[] = [];
  for (let i = 0; i < n; i++) xs.push(cpu(await api.get(scenarioPath(s, m))));
  console.log(`${s.padEnd(16)}cpu mediana ${med(xs).toFixed(1)} ms`);
}
