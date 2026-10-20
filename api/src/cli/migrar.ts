// pnpm migrar: aplica las migraciones pendientes en la BD de DATABASE_URL (por defecto, la de docker-compose).
// En la gratuita se usa la conexión directa de Neon, no la del pooler.
import "../compartido/cargar-env";
import { conexion } from "../compartido/db";
import { aplicarMigraciones } from "../compartido/migraciones";

await aplicarMigraciones(conexion);
