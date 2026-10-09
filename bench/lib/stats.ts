// Estadística mínima y honesta: percentiles por rango más cercano e intervalo de confianza del 95 %
// por bootstrap. Con el IC se ve si la diferencia entre Cloud Run y Render es real o ruido de red.

export function percentile(xs: number[], p: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * s.length);
  return s[Math.min(s.length - 1, Math.max(0, rank - 1))];
}

// PRNG con semilla para que el IC sea reproducible a partir del mismo CSV.
function rng(seed = 7) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function bootstrapCI(xs: number[], p: number, iters = 1000): [number, number] {
  if (xs.length < 5) return [NaN, NaN];
  const r = rng();
  const est: number[] = [];
  for (let i = 0; i < iters; i++) {
    const sample = Array.from({ length: xs.length }, () => xs[Math.floor(r() * xs.length)]);
    est.push(percentile(sample, p));
  }
  return [percentile(est, 2.5), percentile(est, 97.5)];
}

export function summary(xs: number[]) {
  const ok = xs.filter((x) => Number.isFinite(x));
  return {
    n: ok.length,
    min: ok.length ? Math.min(...ok) : NaN,
    p50: percentile(ok, 50),
    p95: percentile(ok, 95),
    p99: percentile(ok, 99),
    max: ok.length ? Math.max(...ok) : NaN,
    mean: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : NaN,
    p95ci: bootstrapCI(ok, 95),
  };
}

export const fmt = (x: number, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : "–");
