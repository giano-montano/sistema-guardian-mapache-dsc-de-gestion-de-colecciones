import { defineConfig } from "vitest/config";

// Las pruebas de integración corren contra un Postgres real con pgvector: el de docker-compose en local y un
// contenedor de servicio en el CI. La BD de pruebas se recrea al empezar (test/preparar-bd.ts).
const urlPruebas = process.env.DATABASE_URL_TEST ?? "postgresql://matp:matp@localhost:5433/matp_test";

export default defineConfig({
  test: {
    globalSetup: ["./test/preparar-bd.ts"],
    env: { DATABASE_URL: urlPruebas, DATABASE_URL_TEST: urlPruebas, BETTER_AUTH_URL: "http://localhost:5173" },
    // Los archivos comparten la BD: uno a la vez. Cada prueba crea sus propios datos, con nombres al azar.
    fileParallelism: false,
  },
});
