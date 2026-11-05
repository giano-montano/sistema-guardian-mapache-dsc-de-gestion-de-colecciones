-- Componente `importacion`: lotes de Excel con plantillas de mapeo, validación, reconciliación, duplicados,
-- previsualización, aprobación y aplicación por bloques que se retoman (RF-28 a RF-39, RNF-05, RNF-19).

-- La similitud de los criterios de duplicado (RF-33).
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------- plantillas de mapeo (RF-29)
-- `columnas`: [{ "encabezado": "...", "destino": { "campo": "<clave>" } | { "identificador": <tipo_id> } }].
-- Una columna sin destino no se pierde: va a los datos de origen de la pieza (RF-37). El encabezado se compara sin
-- tildes ni mayúsculas.

create table plantilla_mapeo (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  descripcion text,
  columnas jsonb not null default '[]' check (jsonb_typeof(columnas) = 'array'),
  precargada boolean not null default false,
  activo boolean not null default true
);

-- La del inventario del museo, armada con los encabezados del perfil público del lab
-- (tools/fixtures/matp-inventario.profile.json, rama lab-aws-academico). Es una sugerencia: el museo la edita.
insert into plantilla_mapeo (nombre, descripcion, precargada, columnas)
select 'Inventario MATP',
       'Hoja «Inventario» del museo. Las columnas sin destino (otros códigos, registrador, propietario, etc.) quedan en los datos de origen.',
       true,
       jsonb_agg(jsonb_build_object('encabezado', c.encabezado, 'destino', c.destino) order by c.orden)
  from (values
    (1, 'N° Inventario MATP (I)', (select jsonb_build_object('identificador', id) from tipo_identificador where nombre = 'Código I')),
    (2, 'Código de la colección', (select jsonb_build_object('identificador', id) from tipo_identificador where nombre = 'Código de colección')),
    (3, 'N° Inscripción Registro Nacional', (select jsonb_build_object('identificador', id) from tipo_identificador where nombre = 'INC / Ministerio de Cultura')),
    (4, 'Código PUCP', (select jsonb_build_object('identificador', id) from tipo_identificador where nombre = 'PUCP')),
    (5, 'Nombre de la Colección', '{"campo": "coleccion"}'::jsonb),
    (6, 'Forma de Adquisición', '{"campo": "forma_adquisicion"}'),
    (7, 'Fecha de ingreso a la colección', '{"campo": "fecha_ingreso"}'),
    (8, 'Autor / Atribuido / Firmado', '{"campo": "autor"}'),
    (9, 'Procedencia (Ciudad, País, Continente)', '{"campo": "procedencia"}'),
    (10, 'Época / Año', '{"campo": "epoca"}'),
    (11, 'Clasificación (RN*)', '{"campo": "clasificacion"}'),
    (12, 'Título / Denominación', '{"campo": "denominacion"}'),
    (13, 'Material', '{"campo": "materiales"}'),
    (14, 'Alto (cm)', '{"campo": "medidas"}'),
    (15, 'Ancho (cm)', '{"campo": "medidas"}'),
    (16, 'Espesor (cm)', '{"campo": "medidas"}'),
    (17, 'Diámetro (cm)', '{"campo": "medidas"}'),
    (18, 'Peso (gr)', '{"campo": "medidas"}'),
    (19, 'Técnica de manufactura', '{"campo": "tecnica"}'),
    (20, 'Descripción del bien', '{"campo": "descripcion"}'),
    (21, 'Estado de conservación (bueno, regular, malo)', '{"campo": "estado_conservacion"}'),
    (22, 'Ubicación en inmueble', '{"campo": "ubicacion"}'),
    (23, 'Observaciones', '{"campo": "observaciones"}')
  ) as c(orden, encabezado, destino)
 where c.destino is not null;

-- ---------------------------------------------------------------- lotes (RF-28, RF-36, RF-39)
-- estado: mapeo (subido, falta mapear) → listo (procesado y clasificado) → aplicando → aplicado; o cancelado.
-- El lease (lease_hasta) evita que dos llamadas apliquen el mismo lote a la vez; si vence, otra lo retoma (guía §1).

create table lote_importacion (
  id uuid primary key default gen_random_uuid(),
  nombre_archivo text not null,
  clave text not null,            -- imports/piezas/<uuid>.<ext>: el bucket lo borra a los 7 días (A-03)
  encabezados text[] not null,
  plantilla_id bigint references plantilla_mapeo (id),
  columnas jsonb,                 -- el mapeo con que se procesó: la plantilla puede cambiar después
  estado text not null default 'mapeo' check (estado in ('mapeo', 'listo', 'aplicando', 'aplicado', 'cancelado')),
  total integer not null default 0,
  conteos jsonb not null default '{}',
  creado_por text not null references "user" (id),
  creado_en timestamptz not null default now(),
  procesado_en timestamptz,       -- una pieza modificada después queda en conflicto al aplicar (guía §4)
  aprobado_por text references "user" (id),
  aprobado_en timestamptz,
  terminado_en timestamptz,
  cancelado_por text references "user" (id),
  lease_hasta timestamptz,
  lease_dueno uuid               -- quién tiene el lease: solo ese lo renueva o lo suelta
);
create index lote_importacion_creado_idx on lote_importacion (creado_en desc);

-- ---------------------------------------------------------------- filas del lote (staging)
-- celdas: la fila tal cual se leyó. datos: lo que el mapeo dejó listo para la ficha. origen: todas las celdas con
-- valor, por encabezado (RF-37). clase: la clasificación (RF-34). decision: la de una persona sobre un duplicado o un
-- conflicto (RF-33). aplicada: ya pasó al catálogo; así un lote cortado se retoma donde quedó.

create table fila_importacion (
  lote_id uuid not null references lote_importacion (id),
  numero integer not null,        -- la fila en la hoja, como la ve el usuario (la 1 es el encabezado)
  celdas text[] not null,
  datos jsonb,
  origen jsonb,
  observaciones jsonb not null default '[]',
  clase text check (clase in ('nueva', 'actualizacion', 'duplicado', 'conflicto', 'rechazada')),
  pieza_id bigint references pieza (id),
  candidatos jsonb not null default '[]',
  decision text check (decision in ('crear', 'actualizar', 'descartar')),
  decision_pieza_id bigint references pieza (id),
  aplicada boolean not null default false,
  resultado text,
  resultado_pieza_id bigint references pieza (id),
  primary key (lote_id, numero)
);
create index fila_importacion_pendiente_idx on fila_importacion (lote_id, numero) where not aplicada;

-- ---------------------------------------------------------------- datos de origen y auditoría
-- Los valores del archivo, por lote, asociados a la pieza (RF-37): [{ loteId, archivo, fila, en, datos }].
alter table pieza add column datos_origen jsonb not null default '[]';

-- La importación agrupa sus registros de auditoría por lote (guía §2).
alter table auditoria add constraint auditoria_lote_fk foreign key (lote_id) references lote_importacion (id);
create index auditoria_lote_idx on auditoria (lote_id) where lote_id is not null;

-- Los criterios de similitud comparan la denominación (RF-33).
create index pieza_denominacion_trgm_idx on pieza using gin (lower(public.matp_unaccent(denominacion)) gin_trgm_ops);

-- Los identificadores que trajo un lote quedan con su lote (fuente = 'lote', RF-31).
alter table identificador add constraint identificador_lote_fk foreign key (lote_id) references lote_importacion (id);
