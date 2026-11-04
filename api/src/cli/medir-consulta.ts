// pnpm --filter @matp/api medir-consulta: mide la búsqueda contra RNF-04 (menos de 3 s con 20 000 piezas, D-27).
// Arma una BD propia (matp_rendimiento) desde cero, con piezas SINTÉTICAS (RNF-18), y corre las búsquedas típicas con
// el mismo código que la ruta. Termina con error si alguna pasa del límite. Opcional: --piezas=N (20 000 por omisión).
// Solo corre contra un Postgres local: borra el esquema de esa BD.
import "../compartido/cargar-env";
import pg from "pg";
import { aplicarMigraciones } from "../compartido/migraciones";

const LIMITE_MS = 3000;
const REPETICIONES = 5;
const piezas = Number(process.argv.find((a) => a.startsWith("--piezas="))?.split("=")[1] ?? 20_000);
if (!Number.isInteger(piezas) || piezas < 100) throw new Error("--piezas tiene que ser un entero de 100 o más");

const base = new URL(process.env.DATABASE_URL ?? "postgresql://matp:matp@localhost:5433/matp");
if (!["localhost", "127.0.0.1"].includes(base.hostname))
  throw new Error(`medir-consulta solo corre contra una BD local, no ${base.hostname}`);
const url = new URL(base);
url.pathname = "/matp_rendimiento";

await prepararBd();
await sembrar();

// La configuración se lee al importar: la BD de medición se fija antes de cargar el servicio.
process.env.DATABASE_URL = url.toString();
const { pool } = await import("../compartido/db");
const { buscarPiezas } = await import("../consulta/servicio");
const { FiltrosPiezas } = await import("@matp/esquemas");

try {
  const id = async (sql: string) => (await pool.query<{ id: number }>(sql)).rows[0]!.id;
  const tecnica = await id(`select id::int from termino where padre_id is null order by id limit 1`);
  const coleccion = await id(`select id::int from coleccion where padre_id is null order by id limit 1`);
  const ubicacion = await id(`select id::int from ubicacion where padre_id is null order by id limit 1`);
  const ultima = Math.ceil(piezas / 25);
  const casos: [string, Record<string, unknown>][] = [
    ["Sin filtros, primera página", {}],
    ["Sin filtros, última página", { pagina: ultima }],
    ["Código exacto en otro formato (RF-41)", { codigo: `i ${Math.floor(piezas / 2)}` }],
    ["Texto en denominación o descripción", { texto: "Ayacucho" }],
    ["Término genérico con sus específicos (RF-42)", { campo: `tecnica:${tecnica}` }],
    ["Colección con subcolecciones", { coleccionId: coleccion }],
    ["Ubicación con sus dependientes", { ubicacionId: ubicacion }],
    ["Autor contiene (texto sin índice)", { campo: "autor:autor 42" }],
    [
      "Combinados: colección, ubicación, término y autor (RF-43)",
      { coleccionId: coleccion, ubicacionId: ubicacion, campo: [`tecnica:${tecnica}`, "autor:autor 4"] },
    ],
    ["Incompletas, con autor y técnica obligatorios", { incompletas: "si" }],
  ];
  const principal = {
    usuarioId: "medicion",
    nombre: "Medición",
    usuario: "medicion",
    rol: null,
    permisos: new Set(["consulta:ver"] as const),
    ocultos: new Set<string>(),
  };

  console.log(`\nBúsquedas con ${piezas.toLocaleString("es-PE")} piezas (${REPETICIONES} veces cada una):\n`);
  console.log("| Búsqueda | Resultados | Mediana (ms) | Máximo (ms) |\n|---|---:|---:|---:|");
  let pasan = true;
  for (const [nombre, filtros] of casos) {
    const f = FiltrosPiezas.parse(filtros);
    const tiempos: number[] = [];
    let total = 0;
    for (let i = 0; i < REPETICIONES; i++) {
      const inicio = performance.now();
      total = (await buscarPiezas(f, principal)).total;
      tiempos.push(performance.now() - inicio);
    }
    tiempos.sort((a, b) => a - b);
    const maximo = tiempos.at(-1)!;
    pasan &&= maximo < LIMITE_MS;
    console.log(`| ${nombre} | ${total} | ${tiempos[REPETICIONES >> 1]!.toFixed(0)} | ${maximo.toFixed(0)} |`);
  }
  console.log(pasan ? `\nTodas por debajo de ${LIMITE_MS} ms.` : `\nAlguna pasó de ${LIMITE_MS} ms (RNF-04).`);
  process.exitCode = pasan ? 0 : 1;
} finally {
  await pool.end();
}

/** Crea la BD si no existe, la vacía y aplica todas las migraciones. */
async function prepararBd() {
  const admin = new URL(base);
  admin.pathname = "/postgres";
  const cliente = new pg.Client({ connectionString: admin.toString() });
  await cliente.connect();
  const { rowCount } = await cliente.query(`select 1 from pg_database where datname = 'matp_rendimiento'`);
  if (!rowCount) await cliente.query(`create database matp_rendimiento`);
  await cliente.end();
  const bd = new pg.Client({ connectionString: url.toString() });
  await bd.connect();
  await bd.query(`drop schema public cascade; create schema public`);
  await bd.end();
  await aplicarMigraciones(url.toString(), () => {});
}

/** Vocabularios, colecciones, ubicaciones y piezas INVENTADOS, en SQL para que la carga tarde segundos. */
async function sembrar() {
  const bd = new pg.Client({ connectionString: url.toString() });
  await bd.connect();
  try {
    await bd.query("begin");
    await bd.query(`insert into "user" (id, name, email, "emailVerified", username)
                    values ('medicion', 'Medición', 'medicion@localhost', true, 'medicion')`);
    // Tesauro de 10 términos genéricos con 20 específicos cada uno, vinculado al campo «técnica».
    await bd.query(`with t as (insert into tesauro (nombre, fuente) values ('Técnicas (medición)', 'propio') returning id)
                    insert into termino (tesauro_id, etiqueta) select t.id, 'Técnica ' || g from t, generate_series(1, 10) g`);
    await bd.query(`insert into termino (tesauro_id, etiqueta, padre_id)
                    select r.tesauro_id, r.etiqueta || '.' || g, r.id from termino r, generate_series(1, 20) g`);
    await bd.query(`update campo_ficha set tesauro_id = (select id from tesauro) where clave = 'tecnica'`);
    await bd.query(`insert into coleccion (nombre) select 'Colección ' || g from generate_series(1, 10) g`);
    await bd.query(`insert into coleccion (nombre, padre_id) select 'Subcolección ' || g, c.id
                      from coleccion c, generate_series(1, 5) g`);
    await bd.query(`insert into ubicacion (nombre, nivel) select 'Sede ' || g, 'Sede' from generate_series(1, 5) g`);
    await bd.query(`insert into ubicacion (nombre, nivel, padre_id) select 'Vitrina ' || g, 'Vitrina', u.id
                      from ubicacion u, generate_series(1, 10) g`);
    await bd.query(`insert into valor_diccionario (diccionario_id, etiqueta)
                    select d.id, v from diccionario d, unnest(array['Bueno', 'Regular', 'Malo']) v
                     where d.clave = 'estado_conservacion'`);
    await bd.query(
      `with c as (select array_agg(id order by id) a from coleccion where padre_id is not null),
            u as (select array_agg(id order by id) a from ubicacion where padre_id is not null),
            v as (select array_agg(vd.id order by vd.id) a from valor_diccionario vd
                    join diccionario d on d.id = vd.diccionario_id where d.clave = 'estado_conservacion')
       insert into pieza (denominacion, valores, coleccion_id, ubicacion_id, creado_por, modificado_por)
       select (array['Máscara', 'Retablo', 'Mate burilado', 'Cerámica', 'Textil', 'Toro', 'Cruz'])[1 + g % 7] || ' ' || g,
              jsonb_build_object(
                'autor', 'Autor ' || g % 500,
                'descripcion', 'Pieza sintética de ' ||
                  (array['Ayacucho', 'Puno', 'Cusco', 'Junín', 'Piura', 'Cajamarca', 'Lima'])[1 + g % 7],
                'estado_conservacion', v.a[1 + g % 3]),
              c.a[1 + g % 50], u.a[1 + g % 50], 'medicion', 'medicion'
         from generate_series(1, $1::int) g, c, u, v`,
      [piezas],
    );
    // «I-00000123» se normaliza como «I123» (normalizarCodigo).
    await bd.query(`insert into identificador (pieza_id, tipo_id, valor_original, valor_normalizado, unico, fuente)
                    select p.id, t.id, 'I-' || lpad(p.id::text, 8, '0'), 'I' || p.id, t.unico, 'manual'
                      from pieza p, tipo_identificador t where t.nombre = 'Código I'`);
    await bd.query(`with h as (select array_agg(id order by id) a from termino where padre_id is not null)
                    insert into asignacion_termino (pieza_id, campo_id, termino_id, valor_original, asignado_por, asignado_en)
                    select p.id, cf.id, h.a[1 + p.id % 200], 'Sintético', 'medicion', now()
                      from pieza p, campo_ficha cf, h where cf.clave = 'tecnica'`);
    // Campos obligatorios inventados (P-01), para que «incompletas» recorra la vista con datos: al 10 % le falta el
    // autor; la técnica la tienen todas, pero obliga a mirar asignacion_termino por cada pieza.
    await bd.query(`update campo_ficha set obligatorio = true where clave in ('autor', 'tecnica')`);
    await bd.query(`update pieza set valores = valores - 'autor' where id % 10 = 0`);
    await bd.query("commit");
    await bd.query("analyze");
  } finally {
    await bd.end();
  }
}
