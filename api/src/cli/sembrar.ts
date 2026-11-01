// pnpm sembrar: datos SINTÉTICOS para desarrollar en local. Nunca datos reales del museo (RNF-18, D-01).
// Crea un usuario por rol (contraseña: SEMILLA_CONTRASENA o «desarrollo-local»), 60 piezas inventadas y vocabularios
// de prueba.
// Solo corre contra una BD local, para no ensuciar la del prototipo.
import "../compartido/cargar-env";
import { config } from "../config";
import { pool, transaccion } from "../compartido/db";
import { crearUsuario } from "../acceso/usuarios";
import { cambiarCampo } from "../configuracion/servicio";
import { crearPieza } from "../piezas/servicio";
import { agregarValor, crearTermino, crearTesauro } from "../vocabularios/servicio";

const host = new URL(config.bd.url).hostname;
if (!["localhost", "127.0.0.1"].includes(host)) throw new Error(`sembrar solo corre contra una BD local, no ${host}`);

const contrasena = process.env.SEMILLA_CONTRASENA ?? "desarrollo-local";
const USUARIOS = [
  ["admin", "Administrador", "Administrador del sistema"],
  ["responsable", "Responsable de colecciones", "Responsable de colecciones"],
  ["catalogador", "Catalogador de prueba", "Catalogador"],
  ["consulta", "Usuario de consulta", "Consulta"],
] as const;

const OBJETOS = ["Máscara", "Retablo", "Mate burilado", "Cerámica", "Textil", "Toro de Pucará", "Cruz de camino"];
const LUGARES = ["Ayacucho", "Puno", "Cusco", "Junín", "Piura", "Cajamarca", "Lima"];
const MATERIALES = ["madera policromada", "arcilla cocida", "lana de oveja", "calabaza", "yeso y pasta", "plata"];

try {
  const { rows } = await pool.query<{ n: number }>(`select count(*)::int as n from "user"`);
  if (rows[0]!.n > 0) {
    console.log(
      "La BD ya tiene usuarios: no se siembra nada. Para empezar de cero: pnpm db:down && docker volume rm matp_pgdata",
    );
  } else {
    const roles = await pool.query<{ id: number; nombre: string }>(`select id, nombre from rol`);
    const rolId = (nombre: string) => roles.rows.find((r) => r.nombre === nombre)!.id;
    const ids: string[] = [];
    await transaccion(async (tx) => {
      for (const [usuario, nombre, rol] of USUARIOS)
        ids.push(await crearUsuario(tx, { usuario, nombre, contrasena, rolId: rolId(rol) }, null));
    });
    const { rows: tipos } = await pool.query<{ id: number }>(`select id from tipo_identificador order by id`);
    for (let i = 1; i <= 60; i++) {
      const objeto = OBJETOS[i % OBJETOS.length]!;
      const lugar = LUGARES[i % LUGARES.length]!;
      const identificadores = [{ tipoId: tipos[0]!.id, valor: `I-${String(i).padStart(5, "0")}` }];
      if (i % 3 === 0) identificadores.push({ tipoId: tipos[1]!.id, valor: `C${i % 7}-${i}` });
      await transaccion((tx) =>
        crearPieza(
          tx,
          {
            denominacion: `${objeto} de ${lugar}`,
            descripcion: `${objeto} de ${MATERIALES[i % MATERIALES.length]}, procedente de ${lugar}. Pieza sintética de prueba n.º ${i}.`,
            identificadores,
          },
          ids[2]!,
        ),
      );
    }
    await sembrarVocabularios(ids[0]!);
    console.log(
      `Sembrado: ${USUARIOS.length} usuarios (${USUARIOS.map((u) => u[0]).join(", ")}), 60 piezas y vocabularios de prueba`,
    );
  }
} finally {
  await pool.end();
}

/**
 * Tesauros y valores de diccionario INVENTADOS, para probar los formularios y la normalización. Los reales los define
 * el museo (P-03). Cada pieza queda con su material como valor histórico sin término, como la dejaría una importación.
 */
async function sembrarVocabularios(adminId: string) {
  const ARBOL: Record<string, [string, string[]][]> = {
    "Materiales (prueba)": [
      ["Madera", ["Madera policromada"]],
      ["Cerámica", ["Arcilla cocida", "Loza"]],
      ["Textil", ["Lana de oveja", "Lana de alpaca", "Algodón"]],
      ["Fibra vegetal", ["Calabaza", "Totora"]],
      ["Metal", ["Plata"]],
    ],
    "Técnicas (prueba)": [
      ["Modelado", []],
      ["Tejido", ["Telar de cintura"]],
      ["Burilado", []],
      ["Policromía", []],
    ],
  };
  const SINONIMOS: Record<string, string[]> = { Cerámica: ["Alfarería"], Calabaza: ["Mate", "Poro"] };
  const VALORES: Record<string, string[]> = {
    estado_conservacion: ["Bueno", "Regular", "Malo"],
    forma_adquisicion: ["Compra", "Donación", "Transferencia"],
    clasificacion: ["Arte popular", "Artesanía utilitaria", "Objeto ritual"],
    tipo_vista: ["Frontal", "Posterior", "Lateral", "Detalle"],
    tipo_documento: ["Ficha de ingreso", "Acta", "Contrato de comodato"],
  };
  const CAMPO_DE: Record<string, string> = { "Materiales (prueba)": "materiales", "Técnicas (prueba)": "tecnica" };

  await transaccion(async (tx) => {
    for (const [nombre, ramas] of Object.entries(ARBOL)) {
      const tesauroId = await crearTesauro(tx, { nombre, fuente: "propio", version: "prueba" }, adminId);
      const termino = (etiqueta: string, padreId: number | null) =>
        crearTermino(tx, tesauroId, { etiqueta, padreId, sinonimos: SINONIMOS[etiqueta] ?? [] }, adminId);
      for (const [generico, especificos] of ramas) {
        const padreId = await termino(generico, null);
        for (const especifico of especificos) await termino(especifico, padreId);
      }
      const { rows } = await tx.query<{ id: number }>(`select id from campo_ficha where clave = $1`, [
        CAMPO_DE[nombre],
      ]);
      await cambiarCampo(tx, rows[0]!.id, { tesauroId }, adminId);
    }
    for (const [clave, etiquetas] of Object.entries(VALORES)) {
      const { rows } = await tx.query<{ id: number }>(`select id from diccionario where clave = $1`, [clave]);
      for (const etiqueta of etiquetas) await agregarValor(tx, rows[0]!.id, { etiqueta }, adminId);
    }
    // El material de cada pieza, escrito como en un Excel viejo: sin término asignado (RF-21).
    await tx.query(
      `insert into asignacion_termino (pieza_id, campo_id, valor_original)
       select p.id, c.id, m.material
         from pieza p
         cross join campo_ficha c
         join unnest($1::text[]) as m(material) on strpos(p.valores ->> 'descripcion', ' de ' || m.material || ',') > 0
        where c.clave = 'materiales'`,
      [MATERIALES],
    );
  });
}
