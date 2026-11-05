# Cómo agregar un componente

La API se divide en 12 componentes (D-16), y cada uno es una carpeta de `api/src/`. El modelo C4 dice qué requisitos cubre cada componente (`docs/architecture/*/c4/model/componentes-api.c4`, metadato `requisitos`).

**El ejemplo para copiar es `piezas`** (escribe y audita), con `consulta` (lee). Esta guía recorre lo que tiene cada pieza, en el orden en que conviene escribirla.

```
esquemas/src/piezas.ts          1. el contrato: qué entra y qué sale (zod)
api/migrations/000N_*.sql       2. las tablas, en una migración nueva
api/src/piezas/servicio.ts      3. la lógica y el SQL de las escrituras, con su auditoría
api/src/piezas/rutas.ts         4. las rutas: permiso, entrada y respuestas
api/src/http/app.ts             5. montar las rutas bajo /api/<componente>
api/src/piezas/piezas.test.ts   6. las pruebas, contra Postgres
web/src/paginas/*.tsx           7. la pantalla
```

## 1. El contrato (`esquemas/`)

Los esquemas de zod los usan la API, para validar la entrada y publicar el OpenAPI, y la SPA, para validar sus formularios (D-28). Van en `esquemas/src/<componente>.ts` y se exportan desde `esquemas/src/index.ts`.

- **Los mensajes de error van en español y dicen cómo corregir** (RNF-02): `"La denominación es obligatoria"`, no `"Required"`.
- **Este paquete no importa nada de Node ni del navegador:** solo zod.
- Lo que llega por la URL (query o path) viene como texto. Usa `z.coerce.number()` para los números.

## 2. Las tablas (`api/migrations/`)

Crea `api/migrations/000N_<tema>.sql` con el número siguiente. Sigue las convenciones del ER (`0001_base.sql` las aplica):

- tablas y columnas en español, en `snake_case` y en singular;
- claves `bigint generated always as identity`;
- fechas en `timestamptz`;
- ninguna FK hacia `pieza` con `on delete cascade` (no hay borrado físico, RNF-10);
- funciones con el esquema calificado (`public.matp_unaccent(...)`), para que `pg_restore` funcione.

**Una migración mergeada no se edita.** Y tiene que ser compatible con el código anterior: ver «Migraciones» en [`guia-implementacion.md`](guia-implementacion.md).

## 3. La lógica de escritura (`servicio.ts`)

Cada operación que escribe es una función que **recibe un `Tx`** (el cliente de una transacción), nunca el pool:

```ts
export async function darDeBaja(tx: Tx, id: number, { motivo }: z.infer<typeof Baja>, autorId: string) {
  await bloquearActiva(tx, id);                       // lee con «for update»; si no existe o no aplica, ErrorDeNegocio
  const { rows } = await tx.query(`update pieza set baja_en = now(), ... returning baja_en`, [...]);
  await registrarAuditoria(tx, {                      // en la MISMA transacción (D-17)
    usuarioId: autorId, entidad: "pieza", registroId: id, operacion: "baja",
    anterior: { bajaEn: null }, nuevo: { bajaEn: rows[0]!.baja_en }, motivo,
  });
}
```

- **Valida contra la BD dentro de la transacción**, y bloquea con `for update` lo que vas a cambiar.
- **Si el usuario puede corregir el error, lanza `ErrorDeNegocio`** con el código HTTP y un mensaje en español: `404`, `409` o `422`. `http` lo convierte en `{ "error": "..." }`.
- **Una violación de unicidad de Postgres** se traduce a un 409 con un mensaje claro (`esViolacionDeUnicidad`).
- **Audita solo lo que cambió**, con el valor anterior y el nuevo. Si nada cambió, no escribas ni audites.
- **Nunca audites una contraseña** ni otro secreto.

Las lecturas (como `consulta`) usan el pool directamente: no necesitan transacción.

## 4. Las rutas (`rutas.ts`)

Cada componente exporta un `OpenAPIHono<Entorno>` con sus rutas **encadenadas**. Si no se encadenan, la SPA pierde los tipos:

```ts
export const rutasPiezas = new OpenAPIHono<Entorno>()
  .openapi(
    createRoute({
      method: "post",
      path: "/{id}/baja",
      tags: ["piezas"],
      summary: "Da de baja la pieza, con motivo (RF-13)",
      middleware: [requierePermiso("piezas", "aprobar")] as const,   // RF-52: el permiso, en la ruta
      request: { params: IdEnRuta, body: { required: true, ...json(Baja) } },
      responses: { 200: { description: "Dada de baja", ...json(Ok) }, ...respuestasDeError(400, 401, 403, 404, 409) },
    }),
    async (c) => {
      const { id } = c.req.valid("param");          // ya validado: si no, la API respondió 400
      const baja = c.req.valid("json");
      await transaccion((tx) => darDeBaja(tx, id, baja, c.var.principal.usuarioId));
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(/* siguiente ruta */);
```

- **El permiso va siempre en `middleware`** (`requierePermiso(modulo, accion)`). La SPA oculta botones, pero quien protege es la API (RNF-08).
- **`c.var.principal`** dice quién hace el request y qué puede hacer. Lo arma `http` en cada request.
- **No guardes nada del request en variables de módulo.** En la gratuita, una instancia atiende varios requests a la vez.
- **Una respuesta que puede pasar de 1 MB va en streaming** (los reportes y la exportación). Ver la guía de implementación.

## 5. Montar las rutas (`http/app.ts`)

Agrega una línea a la cadena de `app`:

```ts
export const app = base
  .route("/api/piezas", rutasPiezas)
  .route("/api/vocabularios", rutasVocabularios)   // ← nueva
```

Todo lo que se monta ahí exige sesión. Si una ruta tiene que ser pública, va **antes** de `base.use("/api/*", requiereSesion)`, y eso se consulta con el arquitecto.

## 6. Las pruebas (`*.test.ts`)

Las pruebas viven junto al código y corren contra un Postgres real. Las ayudas están en `api/test/ayudas.ts`:

```ts
const responsable = await sesionDe("responsable");     // crea un usuario con ese rol e inicia sesión
const res = await responsable.pedir("POST", `/api/piezas/${id}/baja`, { motivo: "Duplicada" });
expect(res.status).toBe(200);
expect((await auditoriaDe("pieza", id)).map((r) => r.operacion)).toEqual(["crear", "baja"]);
```

Lo mínimo por cada ruta que escribe:
- el caso feliz, **verificando su registro de auditoría**: una escritura sin auditar incumple RNF-11 en silencio (D-17);
- un caso sin permiso (403);
- un caso con datos inválidos (400) o que viola una regla (404, 409 o 422);
- que un error no deje nada a medias.

Las pruebas comparten la BD: crea tus propios datos con nombres al azar (`azar()`) y no dependas del orden.

## 7. La pantalla (`web/`)

- **Una página por ruta** en `web/src/paginas/`, registrada en `web/src/App.tsx`. Si va en la navegación, agrégala a `web/src/componentes/Marco.tsx`, filtrada con `puede("modulo:accion")`.
- **Los datos se piden con TanStack Query y el cliente tipado:**
  ```ts
  const ficha = useQuery({ queryKey: ["pieza", id], queryFn: () => leer(api.consulta.piezas[":id"].$get({ param: { id } })) });
  ```
  `leer` devuelve el cuerpo tipado o lanza un error con el mensaje de la API, que se muestra tal cual.
- **Los formularios usan react-hook-form con el MISMO esquema de `@matp/esquemas`:** `useForm({ resolver: zodResolver(PiezaNueva) })`. Para que la API y la SPA validen igual.
- **Después de escribir, invalida las consultas afectadas** (`invalidateQueries`) y avisa con `toast.success(...)`.
- **Los componentes de UI son de shadcn/ui.** Para agregar uno: `cd web && pnpm dlx shadcn@4.22.1 add <componente>`. El código queda en `web/src/components/ui/` y se puede editar.

## Antes del PR

- [ ] `pnpm verificar` pasa.
- [ ] Corriste `/code-review` sobre el diff, o tienes una razón para saltarlo (`CONTRIBUTING.md`).
- [ ] Cada escritura audita en su transacción, y la prueba lo verifica.
- [ ] Cada ruta declara su permiso.
- [ ] Si agregaste tablas, la migración es nueva y compatible con el código anterior.
- [ ] Si cambió algo de la arquitectura (un componente nuevo, una dependencia entre componentes), avisa al arquitecto: va en los dos modelos C4.
