-- Componente `vocabularios` (RF-15, RF-16, RF-18 a RF-21): tesauros jerárquicos con sinónimos, diccionarios cerrados y
-- la asignación de términos a las piezas, que conserva el valor original (RF-21, RN-09).
--
-- No se precarga ningún tesauro: cuáles usa el museo es la pregunta abierta P-03. De los diccionarios se crean los que
-- nombra RF-18; solo «Estados de la pieza» lleva valores, los precargados del modelo de estados (RF-22).
-- La importación de tesauros desde archivo (RF-17) llega después de `adjuntos`, porque el archivo se sube al bucket.

-- ---------------------------------------------------------------- tesauros y términos (RF-15, RF-16, RF-20)

create table tesauro (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  fuente text not null check (fuente in ('propio', 'externo')),
  version text,
  activo boolean not null default true
);

create table termino (
  id bigint generated always as identity primary key,
  tesauro_id bigint not null references tesauro (id),
  etiqueta text not null, -- término preferido
  padre_id bigint references termino (id), -- término genérico; la API impide los ciclos (RF-16)
  nota_alcance text,
  codigo_origen text, -- código o URI en el tesauro externo
  activo boolean not null default true, -- inactivo: no se ofrece en registros nuevos (RF-20)
  creado_en timestamptz not null default now(),
  check (padre_id is null or padre_id <> id)
);
create unique index termino_etiqueta_idx on termino (tesauro_id, lower(public.matp_unaccent(etiqueta)));
create index termino_padre_idx on termino (padre_id);

-- Términos no preferidos. `tesauro_id` es una copia del tesauro del término, para que el índice único abarque todo el
-- tesauro: un mismo sinónimo no puede llevar a dos términos preferidos.
create table sinonimo (
  id bigint generated always as identity primary key,
  termino_id bigint not null references termino (id),
  tesauro_id bigint not null references tesauro (id),
  etiqueta text not null
);
create unique index sinonimo_etiqueta_idx on sinonimo (tesauro_id, lower(public.matp_unaccent(etiqueta)));
create index sinonimo_termino_idx on sinonimo (termino_id);

-- ---------------------------------------------------------------- diccionarios cerrados (RF-18)

create table diccionario (
  id bigint generated always as identity primary key,
  clave text not null unique check (clave ~ '^[a-z][a-z0-9_]*$'),
  nombre text not null unique
);

create table valor_diccionario (
  id bigint generated always as identity primary key,
  diccionario_id bigint not null references diccionario (id),
  etiqueta text not null,
  orden integer not null default 0,
  activo boolean not null default true
);
create unique index valor_diccionario_etiqueta_idx on valor_diccionario (diccionario_id, lower(public.matp_unaccent(etiqueta)));

insert into diccionario (clave, nombre) values
  ('estado_pieza', 'Estados de la pieza'),
  ('estado_conservacion', 'Estado de conservación'),
  ('clasificacion', 'Clasificación'),
  ('forma_adquisicion', 'Forma de adquisición'),
  ('tipo_vista', 'Tipo de vista'),
  ('tipo_documento', 'Tipo de documento');

insert into valor_diccionario (diccionario_id, etiqueta, orden)
select d.id, v.etiqueta, v.orden
  from diccionario d
  cross join (values ('Exhibido', 1), ('Almacenado', 2), ('En mantenimiento', 3)) as v(etiqueta, orden)
 where d.clave = 'estado_pieza';

-- ---------------------------------------------------------------- vocabulario de cada campo de la ficha (RF-54)

alter table campo_ficha
  add column tesauro_id bigint references tesauro (id),
  add column diccionario_id bigint references diccionario (id),
  add constraint campo_ficha_tesauro_check check (tesauro_id is null or tipo = 'termino'),
  add constraint campo_ficha_diccionario_check check (diccionario_id is null or tipo in ('diccionario', 'sistema'));

update campo_ficha c set diccionario_id = d.id
  from diccionario d
 where (c.clave, d.clave) in (('estado', 'estado_pieza'), ('estado_conservacion', 'estado_conservacion'),
                              ('clasificacion', 'clasificacion'), ('forma_adquisicion', 'forma_adquisicion'));

-- ---------------------------------------------------------------- términos asignados a las piezas (RF-19, RF-21)
-- Un campo con tesauro puede tener varias asignaciones por pieza (varios materiales). Sin término, es un valor histórico
-- sin normalizar. La FK sin cascada impide eliminar un término en uso (RN-11).

create table asignacion_termino (
  id bigint generated always as identity primary key,
  pieza_id bigint not null references pieza (id),
  campo_id bigint not null references campo_ficha (id),
  termino_id bigint references termino (id),
  valor_original text not null, -- texto histórico (del Excel o como se escribió): siempre se conserva
  asignado_por text references "user" (id),
  asignado_en timestamptz,
  check ((termino_id is null) = (asignado_en is null))
);
create index asignacion_termino_pieza_idx on asignacion_termino (pieza_id);
create index asignacion_termino_termino_idx on asignacion_termino (termino_id);
create index asignacion_termino_pendiente_idx on asignacion_termino (campo_id, valor_original) where termino_id is null;
