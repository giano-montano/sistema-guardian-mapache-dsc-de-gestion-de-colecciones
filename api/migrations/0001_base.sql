-- Esquema base del prototipo. PROTOTIPO DE ARQUITECTURA: es un subconjunto mínimo del ER
-- (internals/.../modelo-de-datos.md) para mostrar cómo se construye un componente. Faltan, entre otras cosas:
-- colección, régimen de tenencia, estado, ubicación y sus historiales, el catálogo de campos de la ficha,
-- vocabularios, fotografías, documentos, importación y visibilidad de campos por rol. Cada una se agrega en
-- su propia migración, sin editar esta.
--
-- Reglas del ER que ya se aplican: claves bigint identity, fechas timestamptz, sin borrado físico de piezas
-- (ninguna FK hacia pieza con cascade) y funciones con el esquema calificado (para no romper pg_restore).

create extension if not exists unaccent;

-- unaccent no es immutable y no puede ir en una columna generada: este envoltorio sí, con el diccionario
-- y el esquema escritos, para que pg_restore la reconstruya igual (informe del lab 5.2).
create function public.matp_unaccent(text) returns text
  language sql immutable parallel safe strict
  return public.unaccent('public.unaccent'::regdictionary, $1);

-- ---------------------------------------------------------------- acceso: roles y permisos (RF-52)

create table rol (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  descripcion text,
  precargado boolean not null default false
);

create table permiso (
  rol_id bigint not null references rol (id),
  modulo text not null check (modulo in ('piezas', 'vocabularios', 'estado_ubicacion', 'importacion', 'consulta', 'seguridad', 'configuracion')),
  accion text not null check (accion in ('ver', 'crear', 'editar', 'aprobar', 'exportar')),
  primary key (rol_id, modulo, accion)
);

-- Roles precargados: BORRADOR. Los roles reales del museo siguen pendientes (P-04 de la ERS).
insert into rol (nombre, descripcion, precargado) values
  ('Administrador del sistema', 'Configura el sistema y administra usuarios y roles', true),
  ('Responsable de colecciones', 'Aprueba bajas, correcciones y cargas; exporta', true),
  ('Catalogador', 'Registra y cataloga piezas', true),
  ('Consulta', 'Busca piezas y consulta fichas', true);

insert into permiso (rol_id, modulo, accion)
select r.id, m.modulo, a.accion
  from rol r
  cross join unnest(array['piezas', 'vocabularios', 'estado_ubicacion', 'importacion', 'consulta', 'seguridad', 'configuracion']) as m(modulo)
  cross join unnest(array['ver', 'crear', 'editar', 'aprobar', 'exportar']) as a(accion)
 where r.nombre = 'Administrador del sistema';

insert into permiso (rol_id, modulo, accion)
select r.id, p.modulo, p.accion
  from rol r
  join (values
    ('Responsable de colecciones', 'piezas', 'ver'), ('Responsable de colecciones', 'piezas', 'crear'),
    ('Responsable de colecciones', 'piezas', 'editar'), ('Responsable de colecciones', 'piezas', 'aprobar'),
    ('Responsable de colecciones', 'consulta', 'ver'), ('Responsable de colecciones', 'consulta', 'exportar'),
    ('Catalogador', 'piezas', 'ver'), ('Catalogador', 'piezas', 'crear'), ('Catalogador', 'piezas', 'editar'),
    ('Catalogador', 'consulta', 'ver'),
    ('Consulta', 'consulta', 'ver')
  ) as p(rol, modulo, accion) on p.rol = r.nombre;

-- ---------------------------------------------------------------- autenticacion: tablas de BetterAuth
-- Generadas con getMigrations de BetterAuth 1.7 (plugin username, rate limit en la BD). No se renombran.
-- La prueba esquema-better-auth.test.ts verifica que BetterAuth no espera nada más.

create table "user" (
  "id" text not null primary key,
  "name" text not null,
  "email" text not null unique,
  "emailVerified" boolean not null,
  "image" text,
  "createdAt" timestamptz default current_timestamp not null,
  "updatedAt" timestamptz default current_timestamp not null,
  "username" text unique,
  -- Columnas propias (acceso): BetterAuth no las conoce.
  rol_id bigint references rol (id),
  activo boolean not null default true
);

create table "session" (
  "id" text not null primary key,
  "expiresAt" timestamptz not null,
  "token" text not null unique,
  "createdAt" timestamptz default current_timestamp not null,
  "updatedAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" text not null references "user" ("id") on delete cascade
);
create index "session_userId_idx" on "session" ("userId");

create table "account" (
  "id" text not null primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" text not null references "user" ("id") on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz default current_timestamp not null,
  "updatedAt" timestamptz not null
);
create index "account_userId_idx" on "account" ("userId");

create table "verification" (
  "id" text not null primary key,
  "identifier" text not null,
  "value" text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz default current_timestamp not null,
  "updatedAt" timestamptz default current_timestamp not null
);
create index "verification_identifier_idx" on "verification" ("identifier");

create table "rateLimit" (
  "id" text not null primary key,
  "key" text not null unique,
  "count" integer not null,
  "lastRequest" bigint not null
);

-- ---------------------------------------------------------------- auditoria (RNF-10, RNF-11, D-17)

create table auditoria (
  id bigint generated always as identity primary key,
  fecha timestamptz not null default now(),
  usuario_id text references "user" (id), -- null: operación del sistema (por ejemplo, el admin inicial)
  entidad text not null,
  registro_id text not null,
  operacion text not null,
  valor_anterior jsonb,
  valor_nuevo jsonb,
  motivo text,
  lote_id uuid -- la FK hacia lote_importacion llega con la importación
);
create index auditoria_registro_idx on auditoria (entidad, registro_id);

-- ---------------------------------------------------------------- configuracion: tipos de identificador (RF-55)
-- Subconjunto: faltan correlativo, formato y los regímenes en que aplica.

create table tipo_identificador (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  unico boolean not null default false,
  inmutable boolean not null default false,
  activo boolean not null default true
);

-- Valores de prueba: los reales se configuran con RF-55.
insert into tipo_identificador (nombre, unico, inmutable) values
  ('Código I', true, true),
  ('Código de colección', false, false),
  ('INC / Ministerio de Cultura', true, false),
  ('PUCP', true, false);

-- ---------------------------------------------------------------- piezas (RF-01, RF-02, RF-03, RF-13, RF-14)

create table pieza (
  id bigint generated always as identity primary key, -- identificador interno (RF-02): no se muestra como código
  denominacion text not null,
  -- Campos configurables de la ficha (clave de campo → valor). En el prototipo es un mapa libre: falta
  -- validarlo contra el catálogo de campos (RF-54, RF-12).
  valores jsonb not null default '{}',
  busqueda tsvector generated always as (
    pg_catalog.to_tsvector('spanish'::regconfig, public.matp_unaccent(denominacion || ' ' || coalesce(valores ->> 'descripcion', '')))
  ) stored,
  creado_por text not null references "user" (id),
  creado_en timestamptz not null default now(),
  modificado_por text not null references "user" (id),
  modificado_en timestamptz not null default now(),
  baja_en timestamptz, -- null: activa (RF-13)
  baja_motivo text,
  check ((baja_en is null) = (baja_motivo is null))
);
create index pieza_busqueda_idx on pieza using gin (busqueda) where baja_en is null;

create table identificador (
  id bigint generated always as identity primary key,
  pieza_id bigint not null references pieza (id),
  tipo_id bigint not null references tipo_identificador (id),
  valor_original text not null,
  valor_normalizado text not null,
  unico boolean not null, -- copia de la regla del tipo: un índice no puede mirar otra tabla
  fuente text not null check (fuente in ('manual', 'lote')),
  lote_id uuid,
  asignado_en timestamptz not null default now()
);
create unique index identificador_unico_idx on identificador (tipo_id, valor_normalizado) where unico; -- RF-04
create unique index identificador_pieza_idx on identificador (pieza_id, tipo_id, valor_normalizado); -- RF-03
create index identificador_valor_idx on identificador (valor_normalizado); -- RF-41, RNF-04
