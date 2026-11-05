-- Componente `piezas`: colecciones (RF-07, RF-08), régimen de tenencia de la pieza (RF-09), estado (RF-22, RF-23),
-- catálogo de ubicaciones (RF-24) y ubicación de la pieza (RF-25, RF-26), información incompleta (RF-27) y curación
-- (RF-40). Los demás campos de la ficha siguen en pieza.valores, validados contra campo_ficha (RF-12, RF-54).

-- ---------------------------------------------------------------- permisos de colecciones (RF-07)
-- La ERS pide «Colecciones: crear / editar». Los roles precargados son un borrador (P-04): el administrador tiene
-- todo y el responsable de colecciones puede crearlas y editarlas.

alter table permiso drop constraint permiso_modulo_check;
alter table permiso add constraint permiso_modulo_check
  check (modulo in ('piezas', 'vocabularios', 'estado_ubicacion', 'importacion', 'consulta', 'seguridad', 'configuracion', 'colecciones'));

insert into permiso (rol_id, modulo, accion)
select r.id, 'colecciones', a.accion
  from rol r
  cross join unnest(array['ver', 'crear', 'editar', 'aprobar', 'exportar']) as a(accion)
 where r.nombre = 'Administrador del sistema';

insert into permiso (rol_id, modulo, accion)
select r.id, 'colecciones', a.accion
  from rol r
  cross join unnest(array['ver', 'crear', 'editar']) as a(accion)
 where r.nombre = 'Responsable de colecciones';

-- ---------------------------------------------------------------- colecciones y subcolecciones (RF-07, RF-09)
-- Sin límite de cantidad ni de niveles. La API impide los ciclos. El régimen de la colección es el que recibe por
-- omisión una pieza nueva de esa colección.

create table coleccion (
  id bigint generated always as identity primary key,
  nombre text not null,
  padre_id bigint references coleccion (id),
  descripcion text,
  regimen_id bigint references regimen_tenencia (id),
  condiciones_uso text, -- RF-09: restricciones de fotografía, publicación, etc.
  activo boolean not null default true,
  check (padre_id is null or padre_id <> id)
);
create unique index coleccion_nombre_idx on coleccion (coalesce(padre_id, 0), lower(public.matp_unaccent(nombre)));

-- ---------------------------------------------------------------- catálogo de ubicaciones (RF-24)
-- Jerárquico: el primer nivel es la sede o el ambiente, y los niveles siguientes (mueble, contenedor…) son opcionales.
-- El nombre del nivel es dato: se crean niveles nuevos sin cambiar código. Las salas de exhibición son ambientes.

create table ubicacion (
  id bigint generated always as identity primary key,
  nombre text not null,
  padre_id bigint references ubicacion (id),
  nivel text not null,
  orden integer not null default 0,
  activo boolean not null default true,
  check (padre_id is null or padre_id <> id)
);
create unique index ubicacion_nombre_idx on ubicacion (coalesce(padre_id, 0), lower(public.matp_unaccent(nombre)));

-- La ruta completa para mostrar, del primer nivel al último: «Sede central › Depósito 2 › Estante A». La usan la
-- ficha, los listados y los reportes por ubicación (RF-47). Lo mismo para las subcolecciones.
create function public.matp_ruta_ubicacion(p_id bigint) returns text
language sql stable as $$
  with recursive r (id, padre_id, nombre, n) as (
    select id, padre_id, nombre, 0 from public.ubicacion where id = p_id
    union all
    select u.id, u.padre_id, u.nombre, r.n + 1 from public.ubicacion u join r on u.id = r.padre_id
  )
  select string_agg(nombre, ' › ' order by n desc) from r
$$;

create function public.matp_ruta_coleccion(p_id bigint) returns text
language sql stable as $$
  with recursive r (id, padre_id, nombre, n) as (
    select id, padre_id, nombre, 0 from public.coleccion where id = p_id
    union all
    select c.id, c.padre_id, c.nombre, r.n + 1 from public.coleccion c join r on c.id = r.padre_id
  )
  select string_agg(nombre, ' › ' order by n desc) from r
$$;

-- ---------------------------------------------------------------- la pieza
-- Columnas nuevas, todas opcionales: las piezas existentes quedan sin colección, régimen, estado ni ubicación.
-- `estado_id` es un valor del diccionario del campo «estado» (RF-22); la API verifica que sea de ese diccionario.
-- `revision`: null si la pieza no pasa por curación (las registradas a mano); la importación la deja pendiente (RF-40).

alter table pieza
  add column coleccion_id bigint references coleccion (id),
  add column regimen_id bigint references regimen_tenencia (id),
  add column condiciones_uso text,
  add column estado_id bigint references valor_diccionario (id),
  add column ubicacion_id bigint references ubicacion (id),
  add column revision text check (revision in ('pendiente', 'en_revision', 'validado')),
  add column validado_por text references "user" (id),
  add column validado_en timestamptz,
  add constraint pieza_validado_check check ((coalesce(revision, '') = 'validado') = (validado_en is not null)),
  add constraint pieza_validado_por_check check ((validado_en is null) = (validado_por is null));

create index pieza_coleccion_idx on pieza (coleccion_id);
create index pieza_estado_idx on pieza (estado_id);
create index pieza_ubicacion_idx on pieza (ubicacion_id);
create index pieza_revision_idx on pieza (revision) where revision is not null;

-- ---------------------------------------------------------------- historiales (RF-23, RF-26)
-- Solo se insertan. El de estados lleva motivo obligatorio; el de ubicaciones se escribe solo, sin formulario de traslado.

create table historial_estado (
  id bigint generated always as identity primary key,
  pieza_id bigint not null references pieza (id),
  anterior_id bigint references valor_diccionario (id),
  nuevo_id bigint not null references valor_diccionario (id),
  motivo text not null check (motivo <> ''),
  usuario_id text not null references "user" (id),
  en timestamptz not null default now()
);
create index historial_estado_pieza_idx on historial_estado (pieza_id, en);

create table historial_ubicacion (
  id bigint generated always as identity primary key,
  pieza_id bigint not null references pieza (id),
  anterior_id bigint references ubicacion (id),
  nuevo_id bigint not null references ubicacion (id),
  usuario_id text not null references "user" (id),
  en timestamptz not null default now()
);
create index historial_ubicacion_pieza_idx on historial_ubicacion (pieza_id, en);

-- ---------------------------------------------------------------- información incompleta (RF-27)
-- Los campos obligatorios y activos del catálogo que una pieza no tiene. Es una vista, no una columna: si el
-- administrador cambia la obligatoriedad de un campo, cuenta de inmediato para todas las piezas sin recalcular nada.
-- La leen `piezas` (para validar la curación) y `consulta` (ficha y listados).

create view pieza_faltante as
select p.id as pieza_id, c.id as campo_id, c.clave, c.etiqueta, c.orden
  from pieza p
  join campo_ficha c on c.activo and c.obligatorio
 where not case
         when c.clave = 'denominacion' then true
         when c.clave = 'identificadores' then exists (select 1 from identificador i where i.pieza_id = p.id)
         when c.clave = 'coleccion' then p.coleccion_id is not null
         when c.clave = 'regimen_tenencia' then p.regimen_id is not null
         when c.clave = 'estado' then p.estado_id is not null
         when c.clave = 'ubicacion' then p.ubicacion_id is not null
         when c.tipo = 'termino' then exists (select 1 from asignacion_termino a where a.pieza_id = p.id and a.campo_id = c.id)
         else coalesce(p.valores ->> c.clave, '') <> ''
       end;
