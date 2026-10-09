// Exportación (RF-45, RF-48, RF-49) — E8. Lo que se mide: pico de RSS y duración con 20 000 piezas
// en una instancia de 512 MB, y si conviene hacerlo en línea o como trabajo en segundo plano.
//   .xlsx  SheetJS arma el libro completo en memoria (el caso caro).
//   .csv   streaming por bloques con keyset: memoria acotada.
//   .pdf   pdfkit en streaming (reporte de inventario con título, fecha, filtros y total).
import { Hono } from "hono";
import * as XLSX from "xlsx";
import { Readable } from "node:stream";
import { principal, redact, requireRole, requireUser, type Principal } from "../lib/authz.js";
import { pool, q } from "../lib/db.js";
import { mb, withPeak } from "../lib/metrics.js";

export const exporter = new Hono();
exporter.use("*", requireUser, requireRole("admin", "catalogador"));

const COLUMNS = ["id", "codigo_i", "coleccion", "denominacion", "tipo_bien", "material", "procedencia", "epoca", "estado_conservacion", "descripcion_bien", "propietario", "ubicacion", "observaciones"];

async function* pages(p: Principal, collection?: number, pageSize = 1000) {
  let after = 0;
  for (;;) {
    const params: unknown[] = [after, pageSize];
    let where = "p.deleted_at is null and p.id > $1";
    if (p.grants !== "all") {
      params.push(p.grants);
      where += ` and p.collection_id = any($${params.length}::bigint[])`;
    }
    if (collection) {
      params.push(collection);
      where += ` and p.collection_id = $${params.length}`;
    }
    const { rows } = await q<{ id: number; fields: Record<string, unknown>; collection: string; codigo_i: string }>(
      pool,
      `select p.id, p.fields, c.name as collection,
              (select value_original from piece_identifier i where i.piece_id = p.id and i.type = 'I' limit 1) as codigo_i
         from piece p left join collection c on c.id = p.collection_id
        where ${where} order by p.id limit $2`,
      params,
    );
    if (!rows.length) return;
    yield rows.map((r) => {
      const f = redact(p, { fields: r.fields }).fields ?? {};
      return COLUMNS.map((k) => (k === "id" ? r.id : k === "codigo_i" ? r.codigo_i : k === "coleccion" ? r.collection : (f[k] ?? null)));
    });
    after = rows[rows.length - 1].id;
  }
}
const visibleColumns = (p: Principal) => COLUMNS.filter((k) => !p.hidden.has(k));
const project = (p: Principal, row: unknown[]) => row.filter((_, i) => !p.hidden.has(COLUMNS[i]));

exporter.get("/pieces.xlsx", async (c) => {
  const p = principal(c);
  const collection = c.req.query("collection") ? Number(c.req.query("collection")) : undefined;
  const { result: buf, rssPeakMb, cpuMs, ms } = await withPeak(async () => {
    const aoa: unknown[][] = [visibleColumns(p)];
    for await (const batch of pages(p, collection)) for (const r of batch) aoa.push(project(p, r));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Piezas");
    return XLSX.write(wb, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
  });
  c.header("X-Export-Rss-Peak-Mb", String(rssPeakMb));
  c.header("X-Export-Cpu-Ms", String(cpuMs));
  c.header("X-Export-Ms", String(ms));
  c.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  c.header("content-disposition", 'attachment; filename="piezas.xlsx"');
  // Se responde como stream: Vercel corta las respuestas no streaming de más de 4,5 MB, y el .xlsx de
  // 20 000 piezas pesa ~4,5 MB (E8). En Render da igual.
  return c.body(Readable.toWeb(Readable.from([buf])) as ReadableStream);
});

exporter.get("/pieces.csv", (c) => {
  const p = principal(c);
  const collection = c.req.query("collection") ? Number(c.req.query("collection")) : undefined;
  const esc = (v: unknown) => (v === null || v === undefined ? "" : `"${String(v).replaceAll('"', '""')}"`);
  async function* gen() {
    yield "﻿" + visibleColumns(p).join(",") + "\n";
    for await (const batch of pages(p, collection)) yield batch.map((r) => project(p, r).map(esc).join(",")).join("\n") + "\n";
  }
  c.header("content-type", "text/csv; charset=utf-8");
  c.header("content-disposition", 'attachment; filename="piezas.csv"');
  return c.body(Readable.toWeb(Readable.from(gen())) as ReadableStream);
});

exporter.get("/report.pdf", async (c) => {
  const p = principal(c);
  const collection = c.req.query("collection") ? Number(c.req.query("collection")) : undefined;
  const params: unknown[] = [];
  let where = "p.deleted_at is null";
  if (p.grants !== "all") {
    params.push(p.grants);
    where += ` and p.collection_id = any($${params.length}::bigint[])`;
  }
  if (collection) {
    params.push(collection);
    where += ` and p.collection_id = $${params.length}`;
  }
  const { rows } = await q<{ n: number }>(pool, `select count(*)::int as n from piece p where ${where}`, params);
  // Carga diferida: importar pdfkit cuesta ~2 s con 0,1 CPU (medido) y solo se usa aquí.
  const { default: PDFDocument } = await import("pdfkit");
  const doc = new PDFDocument({ size: "A4", margin: 36 });
  (async () => {
    doc.fontSize(14).text("Reporte de inventario", { align: "left" });
    doc.fontSize(9).text(`Fecha: ${new Date().toISOString()} · Filtros: ${collection ? `colección ${collection}` : "ninguno"} · Total: ${rows[0].n}`);
    doc.moveDown();
    for await (const batch of pages(p, collection)) {
      for (const r of batch) doc.fontSize(7).text(`${r[1] ?? "(sin código)"} · ${r[2] ?? "-"} · ${r[3] ?? "-"} · ${r[5] ?? "-"}`);
    }
    doc.end();
  })().catch((e) => doc.emit("error", e));
  c.header("content-type", "application/pdf");
  c.header("X-Rss-Mb-At-Start", String(mb(process.memoryUsage.rss())));
  return c.body(Readable.toWeb(doc as unknown as Readable) as ReadableStream);
});
