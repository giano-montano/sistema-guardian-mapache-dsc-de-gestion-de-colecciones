// Importación por fases (RF-28, RF-34..37, RNF-19):
//
//   stage:    parseo (SheetJS) → normalización → COPY a import_staging (nunca fila por fila)
//   classify: reconciliación set-based en SQL contra piece_identifier → new|update|duplicate|conflict
//   approve:  crea los bloques (import_chunk); el catálogo aún no cambia (RN-08)
//   apply:    cada bloque es UNA transacción: inserta/actualiza piezas e identificadores, audita y
//             marca el bloque como hecho. Si el proceso muere, el bloque en curso se revierte entero
//             y el siguiente runner retoma desde el primer bloque pendiente.
//
// El runner toma un "lease" sobre el lote; si la instancia muere, el lease vence y otro lo retoma.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import * as XLSX from "xlsx";
import { from as copyFrom } from "pg-copy-streams";
import { pipeline as streamPipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { config } from "../config.js";
import { q, tx } from "../lib/db.js";
import { mb } from "../lib/metrics.js";
import { compileMapping, mapRow, type StagedRow } from "./mapping.js";

const RUNNER_ID = `${config.runtime}:${randomUUID().slice(0, 8)}`;
const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ level: "info", msg, runner: RUNNER_ID, ...extra }));

export async function mergeStats(db: pg.Pool | pg.PoolClient, batchId: string, stats: Record<string, unknown>) {
  await q(db, `update import_batch set stats = stats || $2::jsonb where id = $1`, [batchId, JSON.stringify(stats)]);
}

// ---------------------------------------------------------------- stage
export function parseWorkbook(bytes: Buffer): { rows: StagedRow[]; parseMs: number; mapMs: number; sheet: string } {
  const t0 = performance.now();
  const wb = XLSX.read(bytes, { type: "buffer", cellDates: true, dense: true });
  const sheet = wb.SheetNames.includes("Inventario") ? "Inventario" : wb.SheetNames[0];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheet], { header: 1, blankrows: false, defval: null, raw: true });
  const parseMs = performance.now() - t0;
  const t1 = performance.now();
  const cols = compileMapping(aoa[0] ?? []);
  const rows: StagedRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const r = mapRow(cols, aoa[i], i);
    if (r) rows.push(r);
  }
  return { rows, parseMs: Math.round(parseMs), mapMs: Math.round(performance.now() - t1), sheet };
}

const csvField = (s: string) => `"${s.replaceAll('"', '""')}"`;

/** Parseo + COPY a staging. Se puede ejecutar en el hilo principal o en un worker_thread (PARSE_IN_WORKER). */
export async function stageBatch(db: pg.Pool, batchId: string) {
  const rssBefore = process.memoryUsage.rss();
  let peak = rssBefore;
  const sampler = setInterval(() => (peak = Math.max(peak, process.memoryUsage.rss())), 25);
  const cpu0 = process.cpuUsage();
  try {
    await q(db, `update import_batch set status = 'staging' where id = $1`, [batchId]);
    const t0 = performance.now();
    const { rows: fileRows } = await q<{ bytes: Buffer }>(db, `select bytes from import_file where batch_id = $1`, [batchId]);
    const loadMs = Math.round(performance.now() - t0);
    const { rows, parseMs, mapMs, sheet } = parseWorkbook(fileRows[0].bytes);

    const t2 = performance.now();
    const client = await db.connect();
    try {
      await client.query("begin");
      await client.query(`delete from import_staging where batch_id = $1`, [batchId]); // re-stage idempotente
      const stream = client.query(copyFrom(`copy import_staging (batch_id, row_num, payload) from stdin with (format csv)`));
      const lines = (function* () {
        for (const r of rows) yield `${batchId},${r.row},${csvField(JSON.stringify(r))}\n`;
      })();
      await streamPipeline(Readable.from(lines), stream);
      await client.query("commit");
    } catch (e) {
      await client.query("rollback").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    const copyMs = Math.round(performance.now() - t2);
    // Sin esto, justo después de un COPY grande el planificador cree que staging está vacía y la
    // clasificación elige nested loops (medido: 0,6 s con estadísticas vs >30 s sin ellas).
    const ta = performance.now();
    await q(db, `analyze import_staging`);
    const analyzeMs = Math.round(performance.now() - ta);
    const cpu = process.cpuUsage(cpu0);
    const stats = {
      sheet,
      stage_rows: rows.length,
      load_file_ms: loadMs,
      parse_ms: parseMs,
      map_normalize_ms: mapMs,
      copy_ms: copyMs,
      analyze_ms: analyzeMs,
      stage_cpu_ms: Math.round((cpu.user + cpu.system) / 1000),
      stage_rss_peak_mb: mb(peak),
      stage_rss_delta_mb: mb(peak - rssBefore),
      parse_thread: process.env.LAB_THREAD ?? "main",
    };
    await q(db, `update import_batch set total_rows = $2, stats = stats || $3::jsonb where id = $1`, [batchId, rows.length, JSON.stringify(stats)]);
    return stats;
  } finally {
    clearInterval(sampler);
  }
}

// ---------------------------------------------------------------- classify
export async function classifyBatch(db: pg.Pool, batchId: string) {
  const t0 = performance.now();
  await tx(db, async (c) => {
    await q(
      c,
      `with ids as (
         select s.row_num, x->>'type' as t, x->>'norm' as n
           from import_staging s cross join lateral jsonb_array_elements(s.payload->'ids') x
          where s.batch_id = $1 and (x->>'reconcile')::boolean),
       dups as (
         select distinct row_num from (
           select row_num, row_number() over (partition by t, n order by row_num) as rn from ids) z where rn > 1),
       m as (
         select ids.row_num, array_agg(distinct pi.piece_id) as pieces
           from ids join piece_identifier pi on pi.type = ids.t and pi.value_normalized = ids.n
          group by ids.row_num)
       update import_staging s set
         classification = case
           when d.row_num is not null then 'duplicate'
           when m.pieces is null then 'new'
           when cardinality(m.pieces) > 1 then 'conflict'
           else 'update' end,
         target_piece_id = case when d.row_num is null and cardinality(m.pieces) = 1 then m.pieces[1] end
       from import_staging s2
         left join m on m.row_num = s2.row_num
         left join dups d on d.row_num = s2.row_num
       where s.batch_id = $1 and s2.batch_id = $1 and s2.row_num = s.row_num`,
      [batchId],
    );
    const { rows } = await q<{ classification: string; n: number }>(
      c,
      `select classification, count(*)::int as n from import_staging where batch_id = $1 group by 1`,
      [batchId],
    );
    const counts = Object.fromEntries(rows.map((r) => [r.classification, r.n]));
    await q(c, `update import_batch set status = 'staged', counts = $2 where id = $1`, [batchId, JSON.stringify(counts)]);
  });
  const classifyMs = Math.round(performance.now() - t0);
  await mergeStats(db, batchId, { classify_ms: classifyMs });
  return classifyMs;
}

// ---------------------------------------------------------------- approve
export async function approveBatch(db: pg.Pool, batchId: string, userId: string | null, mode: string, crashAfterChunk?: number) {
  return tx(db, async (c) => {
    const { rows } = await q<{ status: string; total_rows: number }>(c, `select status, total_rows from import_batch where id = $1 for update`, [batchId]);
    if (!rows[0]) throw new Error("lote no existe");
    if (rows[0].status !== "staged") throw new Error(`el lote está en estado ${rows[0].status}`);
    const size = config.import.chunkSize;
    await q(
      c,
      `insert into import_chunk (batch_id, chunk_no, row_from, row_to)
       select $1, g, (g - 1) * $2 + 1, g * $2 from generate_series(1, greatest(1, ceil($3::numeric / $2)::int)) g
       on conflict do nothing`,
      [batchId, size, (await maxRow(c, batchId)) || 1],
    );
    await q(
      c,
      `update import_batch set status = 'applying', mode = $2, chunk_size = $3, approved_by = $4, approved_at = now(),
              crash_after_chunk = $5 where id = $1`,
      [batchId, mode, size, userId, crashAfterChunk ?? null],
    );
  });
}

async function maxRow(c: pg.PoolClient, batchId: string) {
  const { rows } = await q<{ m: number }>(c, `select coalesce(max(row_num), 0)::int as m from import_staging where batch_id = $1`, [batchId]);
  return rows[0].m;
}

// ---------------------------------------------------------------- apply
async function acquireLease(db: pg.Pool, batchId: string): Promise<boolean> {
  const { rowCount } = await q(
    db,
    `update import_batch set lease_owner = $2, lease_until = now() + make_interval(secs => $3)
      where id = $1 and status = 'applying' and (lease_until is null or lease_until < now() or lease_owner = $2)`,
    [batchId, RUNNER_ID, config.import.leaseSeconds],
  );
  return rowCount === 1;
}

/** Aplica todos los bloques pendientes. Idempotente: puede llamarse N veces y desde cualquier runner. */
export async function runBatch(db: pg.Pool, batchId: string): Promise<{ status: string; chunks: number; ms: number }> {
  if (!(await acquireLease(db, batchId))) {
    const { rows } = await q<{ status: string }>(db, `select status from import_batch where id = $1`, [batchId]);
    return { status: rows[0]?.status === "applying" ? "busy" : rows[0]?.status ?? "missing", chunks: 0, ms: 0 };
  }
  const t0 = performance.now();
  let peak = process.memoryUsage.rss();
  const sampler = setInterval(() => (peak = Math.max(peak, process.memoryUsage.rss())), 25);
  const cpu0 = process.cpuUsage();
  let done = 0;
  try {
    // Colecciones nuevas, antes de los bloques (idempotente).
    await q(
      db,
      `insert into collection (name)
       select distinct payload->>'collection' from import_staging where batch_id = $1 and payload->>'collection' is not null
       on conflict (name) do nothing`,
      [batchId],
    );
    const { rows: pending } = await q<{ chunk_no: number; row_from: number; row_to: number }>(
      db,
      `select chunk_no, row_from, row_to from import_chunk where batch_id = $1 and status = 'pending' order by chunk_no`,
      [batchId],
    );
    const { rows: meta } = await q<{ crash_after_chunk: number | null }>(db, `select crash_after_chunk from import_batch where id = $1`, [batchId]);
    const crashAfter = meta[0]?.crash_after_chunk;
    log("apply start", { batchId, pending: pending.length, crashAfter });
    for (const ch of pending) {
      await applyChunk(db, batchId, ch, crashAfter === ch.chunk_no - 1);
      done++;
    }
    // Estadísticas al día para las búsquedas que vienen (el lote pudo duplicar el tamaño del catálogo).
    if (done > 0) await q(db, `analyze piece, piece_identifier`);
    const cpu = process.cpuUsage(cpu0);
    const ms = Math.round(performance.now() - t0);
    await q(db, `update import_batch set status = 'applied', finished_at = now(), lease_until = null where id = $1`, [batchId]);
    await mergeStats(db, batchId, {
      apply_ms_last_run: ms,
      apply_chunks_last_run: done,
      apply_cpu_ms_last_run: Math.round((cpu.user + cpu.system) / 1000),
      apply_rss_peak_mb: mb(peak),
      apply_runner: RUNNER_ID,
      apply_thread: process.env.LAB_THREAD ?? "main",
    });
    log("apply done", { batchId, chunks: done, ms });
    return { status: "applied", chunks: done, ms };
  } catch (e) {
    const msg = (e as Error).message;
    log("apply error", { batchId, err: msg });
    // No se marca 'failed' si fue un corte: el lease vence y otro runner retoma. Solo errores de datos fallan el lote.
    await q(db, `update import_batch set error = $2, lease_until = null where id = $1`, [batchId, msg]).catch(() => {});
    throw e;
  } finally {
    clearInterval(sampler);
  }
}

async function applyChunk(db: pg.Pool, batchId: string, ch: { chunk_no: number; row_from: number; row_to: number }, crashHere: boolean) {
  const t0 = performance.now();
  await tx(db, async (c) => {
    const { rows } = await q<{ status: string }>(c, `select status from import_chunk where batch_id = $1 and chunk_no = $2 for update`, [batchId, ch.chunk_no]);
    if (rows[0]?.status === "done") return;
    const args = [batchId, ch.row_from, ch.row_to];

    // Altas: inserta piezas y anota en staging qué pieza creó cada fila.
    await q(
      c,
      `with src as (
         select s.row_num, s.payload as p from import_staging s
          where s.batch_id = $1 and s.row_num between $2 and $3 and s.classification = 'new'),
       ins as (
         insert into piece (collection_id, term_id, title, description, fields, source_data, last_batch_id, import_row)
         select (select id from collection where name = src.p->>'collection'),
                (select id from thesaurus_term t where t.label_norm = lab_norm(src.p->>'term') order by id limit 1),
                src.p->>'title', src.p->>'description', coalesce(src.p->'fields', '{}'), coalesce(src.p->'source', '{}'), $1, src.row_num
           from src
         returning id, import_row)
       update import_staging s set target_piece_id = ins.id from ins
        where s.batch_id = $1 and s.row_num = ins.import_row`,
      args,
    );

    if (config.import.audit) {
      await q(
        c,
        `insert into audit_log (entity, entity_id, op, old, new, batch_id)
         select 'piece', p.id, case when s.classification = 'new' then 'import_insert' else 'import_update' end,
                case when s.classification = 'update' then to_jsonb(p) - 'search_tsv' end, s.payload, $1
           from import_staging s join piece p on p.id = s.target_piece_id
          where s.batch_id = $1 and s.row_num between $2 and $3 and s.classification in ('new', 'update')`,
        args,
      );
    }

    // Actualizaciones: fusiona campos; el valor anterior queda en audit_log.
    await q(
      c,
      `update piece p set
         fields = p.fields || coalesce(s.payload->'fields', '{}'),
         source_data = p.source_data || coalesce(s.payload->'source', '{}'),
         title = coalesce(s.payload->>'title', p.title),
         description = coalesce(s.payload->>'description', p.description),
         last_batch_id = $1, updated_at = now()
        from import_staging s
       where s.batch_id = $1 and s.row_num between $2 and $3 and s.classification = 'update' and p.id = s.target_piece_id`,
      args,
    );

    await q(
      c,
      `insert into piece_identifier (piece_id, type, value_original, value_normalized, uniq, source_batch_id)
       select s.target_piece_id, x->>'type', x->>'orig', x->>'norm', coalesce((x->>'uniq')::boolean, false), $1
         from import_staging s cross join lateral jsonb_array_elements(s.payload->'ids') x
        where s.batch_id = $1 and s.row_num between $2 and $3 and s.classification in ('new', 'update')
          and s.target_piece_id is not null
       on conflict do nothing`,
      args,
    );

    if (crashHere && config.labAllowCrash) {
      // Simulación de caída a MITAD de un bloque: las escrituras de arriba no se han confirmado.
      // El flag se limpia en otra conexión (autocommit) para que el runner que retome no vuelva a caer.
      await q(db, `update import_batch set crash_after_chunk = null where id = $1`, [batchId]);
      log("LAB CRASH: matando el proceso a mitad del bloque", { batchId, chunk: ch.chunk_no });
      process.kill(process.pid, "SIGKILL");
      await new Promise(() => {}); // nunca resuelve: el proceso ya murió
    }

    const ms = Math.round(performance.now() - t0);
    await q(c, `update import_chunk set status = 'done', attempts = attempts + 1, duration_ms = $3, finished_at = now() where batch_id = $1 and chunk_no = $2`, [
      batchId,
      ch.chunk_no,
      ms,
    ]);
    await q(
      c,
      `update import_batch set applied_rows = (select count(*) from import_staging s where s.batch_id = $1 and s.row_num <= $2),
              lease_until = now() + make_interval(secs => $3) where id = $1`,
      [batchId, ch.row_to, config.import.leaseSeconds],
    );
  });
}

// ---------------------------------------------------------------- verify (RNF-19)
/** Invariantes tras un corte: ningún bloque a medias, ninguna fila aplicada fuera de un bloque hecho. */
export async function verifyBatch(db: pg.Pool, batchId: string) {
  const { rows } = await q(
    db,
    `select
       (select status from import_batch where id = $1) as status,
       (select count(*) from import_chunk where batch_id = $1)::int as chunks,
       (select count(*) from import_chunk where batch_id = $1 and status = 'done')::int as chunks_done,
       (select count(*) from piece where last_batch_id = $1)::int as pieces_touched,
       (select count(*) from import_staging s join import_chunk ch on ch.batch_id = s.batch_id
          and s.row_num between ch.row_from and ch.row_to
         where s.batch_id = $1 and ch.status = 'done' and s.classification in ('new', 'update'))::int as rows_expected_applied,
       (select count(*) from import_staging s join import_chunk ch on ch.batch_id = s.batch_id
          and s.row_num between ch.row_from and ch.row_to
         where s.batch_id = $1 and ch.status <> 'done' and s.classification = 'new'
           and s.target_piece_id is not null)::int as pieces_in_pending_chunks,
       (select count(*) from (select value_normalized from piece_identifier where type = 'I' group by 1 having count(*) > 1) d)::int as duplicate_code_i,
       (select count(*) from import_staging s where s.batch_id = $1 and s.classification = 'new' and s.target_piece_id is not null
          and not exists (select 1 from piece p where p.id = s.target_piece_id))::int as dangling_targets`,
    [batchId],
  );
  const r = rows[0] as Record<string, number | string>;
  const ok = r.pieces_in_pending_chunks === 0 && r.duplicate_code_i === 0 && r.dangling_targets === 0 && r.pieces_touched === r.rows_expected_applied;
  return { ok, ...r };
}

export const runnerId = RUNNER_ID;
