// pnpm sembrar: datos SINTÉTICOS para desarrollar en local. Nunca datos reales del museo (RNF-18, D-01).
// Crea un usuario por rol (contraseña: SEMILLA_CONTRASENA o «desarrollo-local») y 60 piezas inventadas.
// Solo corre contra una BD local, para no ensuciar la del prototipo.
import "../compartido/cargar-env";
import { config } from "../config";
import { pool, transaccion } from "../compartido/db";
import { crearUsuario } from "../acceso/usuarios";
import { crearPieza } from "../piezas/servicio";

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
    console.log(`Sembrado: ${USUARIOS.length} usuarios (${USUARIOS.map((u) => u[0]).join(", ")}) y 60 piezas`);
  }
} finally {
  await pool.end();
}
