// pnpm crear-admin: crea el administrador inicial si todavía no hay ningún usuario (RF-53). Es idempotente: el
// despliegue lo corre siempre. La contraseña viene de ADMIN_CONTRASENA y nunca se imprime.
// En la AWS académica, desplegar.sh la lee de SSM (/matp-infra/ADMIN_CONTRASENA).
import "../compartido/cargar-env";
import { pool, transaccion } from "../compartido/db";
import { crearUsuario } from "../acceso/usuarios";

const usuario = process.env.ADMIN_USUARIO ?? "admin";
const contrasena = process.env.ADMIN_CONTRASENA ?? "";

try {
  const { rows } = await pool.query<{ n: number }>(`select count(*)::int as n from "user"`);
  if (rows[0]!.n > 0) {
    console.log("Ya hay usuarios: no se crea el administrador inicial");
  } else {
    if (contrasena.length < 12) throw new Error("ADMIN_CONTRASENA debe tener al menos 12 caracteres");
    await transaccion(async (tx) => {
      const { rows: rol } = await tx.query<{ id: number }>(
        `select id from rol where nombre = 'Administrador del sistema'`,
      );
      await crearUsuario(tx, { nombre: "Administrador", usuario, contrasena, rolId: rol[0]!.id }, null);
    });
    console.log(`Administrador inicial creado: ${usuario}`);
  }
} finally {
  await pool.end();
}
