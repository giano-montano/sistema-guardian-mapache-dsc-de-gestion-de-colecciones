-- Componente `configuracion` (RF-54, RF-55, RF-56, RF-58, RF-59, RNF-06): el catálogo de campos de la ficha, las reglas
-- de los tipos de identificador, los regímenes de tenencia, las reglas de importación y los datos de la institución.
-- Todo es dato, no código: el administrador lo cambia sin redesplegar.
--
-- Pendiente en otras migraciones: el tesauro o diccionario de cada campo (vocabularios), el régimen de cada pieza
-- (piezas), la visibilidad por rol (acceso, RF-57) y el logo de la institución (adjuntos).

-- ---------------------------------------------------------------- regímenes de tenencia (RF-56)

create table regimen_tenencia (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  descripcion text,
  activo boolean not null default true,
  orden integer not null default 0
);

-- Precargados por RF-56. El propietario legal de las piezas en propiedad es la PUCP (RN-06, en institucion).
insert into regimen_tenencia (nombre, descripcion, orden) values
  ('Propiedad', 'Piezas de propiedad de la institución', 1),
  ('Comodato', 'Piezas en comodato: no reciben código I (RN-03) y pueden tener restricciones contractuales (RN-07)', 2),
  ('Préstamo temporal', 'No ingresan al inventario permanente: no reciben código I (RN-04)', 3);

-- ---------------------------------------------------------------- reglas de los tipos de identificador (RF-55)
-- Se agregan sin tocar las columnas de 0001: las reglas nuevas tienen un valor para los tipos que ya existen.

alter table tipo_identificador
  add column correlativo boolean not null default false,
  add column formato text,          -- expresión regular que debe cumplir el valor original; null: libre
  add column formato_etiqueta text, -- cómo se le explica el formato al usuario («4 dígitos»)
  add column orden integer not null default 0,
  add constraint tipo_identificador_correlativo_unico check (not correlativo or unico);

update tipo_identificador set orden = id;

-- Regímenes de tenencia en que aplica cada tipo (RF-04, RF-55). Un tipo sin filas no aplica a ninguno.
create table tipo_identificador_regimen (
  tipo_id bigint not null references tipo_identificador (id),
  regimen_id bigint not null references regimen_tenencia (id),
  primary key (tipo_id, regimen_id)
);

-- Con la configuración precargada, el código I solo aplica a propiedad (RN-03, RN-04); los demás, a todos.
insert into tipo_identificador_regimen (tipo_id, regimen_id)
select t.id, r.id
  from tipo_identificador t
  cross join regimen_tenencia r
 where t.nombre <> 'Código I' or r.nombre = 'Propiedad';

-- ---------------------------------------------------------------- catálogo de campos de la ficha (RF-54)
-- `sistema`: campo estructural, guardado en columnas propias de la pieza (identificadores, colección, tenencia, estado,
-- ubicación). Los demás tipos son de TipoCampo y su valor va en pieza.valores, con la clave del campo.

create table campo_ficha (
  id bigint generated always as identity primary key,
  clave text not null unique check (clave ~ '^[a-z][a-z0-9_]*$'),
  etiqueta text not null,
  tipo text not null check (tipo in ('sistema', 'texto', 'texto_largo', 'numero', 'fecha', 'medida', 'termino', 'diccionario', 'si_no')),
  grupo text not null,
  orden integer not null default 0,
  obligatorio boolean not null default false,
  es_base boolean not null default false, -- un campo base se ajusta, pero no se desactiva
  activo boolean not null default true,
  check (es_base or tipo <> 'sistema'),
  check (activo or not es_base)
);

-- Los campos de la ficha que lista RF-01. Su obligatoriedad, salvo la denominación, depende del museo (P-01).
-- Los de tesauro (procedencia, técnica, materiales) y de diccionario se vinculan a su vocabulario en `vocabularios`.
insert into campo_ficha (clave, etiqueta, tipo, grupo, orden, obligatorio, es_base) values
  ('identificadores', 'Identificadores', 'sistema', 'Identificación', 10, false, true),
  ('denominacion', 'Denominación', 'sistema', 'Identificación', 20, true, true),
  ('coleccion', 'Colección', 'sistema', 'Identificación', 30, false, true),
  ('regimen_tenencia', 'Régimen de tenencia', 'sistema', 'Tenencia', 40, false, true),
  ('forma_adquisicion', 'Forma de adquisición', 'diccionario', 'Tenencia', 50, false, false),
  ('fecha_ingreso', 'Fecha de ingreso', 'fecha', 'Tenencia', 60, false, false),
  ('autor', 'Autor', 'texto', 'Catalogación', 70, false, false),
  ('procedencia', 'Procedencia', 'termino', 'Catalogación', 80, false, false),
  ('epoca', 'Época', 'texto', 'Catalogación', 90, false, false),
  ('clasificacion', 'Clasificación', 'diccionario', 'Catalogación', 100, false, false),
  ('tecnica', 'Técnica', 'termino', 'Catalogación', 110, false, false),
  ('materiales', 'Materiales', 'termino', 'Catalogación', 120, false, false),
  ('medidas', 'Medidas', 'medida', 'Descripción física', 130, false, false),
  ('descripcion', 'Descripción', 'texto_largo', 'Descripción física', 140, false, false),
  ('estado_conservacion', 'Estado de conservación', 'diccionario', 'Descripción física', 150, false, false),
  ('estado', 'Estado de la pieza', 'sistema', 'Estado y ubicación', 160, false, true),
  ('ubicacion', 'Ubicación', 'sistema', 'Estado y ubicación', 170, false, true),
  ('observaciones', 'Observaciones', 'texto_largo', 'Descripción física', 180, false, false);

-- ---------------------------------------------------------------- reglas de importación (RF-58)
-- Una sola fila. Se precarga con aprobación obligatoria (RN-08).

create table regla_importacion (
  id boolean primary key default true check (id),
  requiere_aprobacion boolean not null default true,
  permiso_aprobacion text not null default 'importacion:aprobar' check (permiso_aprobacion ~ '^[a-z_]+:aprobar$')
);
insert into regla_importacion default values;

-- Criterios para marcar posibles duplicados (RF-33). Sin precarga: cuáles usa el museo es la pregunta abierta P-06.
create table criterio_duplicado (
  id bigint generated always as identity primary key,
  campos text[] not null check (cardinality(campos) > 0), -- claves de campo_ficha
  comparacion text not null check (comparacion in ('exacta', 'similitud')),
  umbral numeric(3, 2) check (umbral > 0 and umbral <= 1),
  activo boolean not null default true,
  check ((comparacion = 'similitud') = (umbral is not null))
);

-- ---------------------------------------------------------------- institución (RF-59)
-- Una sola fila. El logo (una clave del bucket) llega con `adjuntos`.

create table institucion (
  id boolean primary key default true check (id),
  nombre text not null,
  sigla text not null,
  propietario_legal text not null,
  datos jsonb not null default '{}' -- dirección, teléfono y otros datos que aparecen en los reportes
);
insert into institucion (nombre, sigla, propietario_legal) values
  ('Museo de Artes y Tradiciones Populares «Luis Repetto Málaga»', 'MATP', 'Pontificia Universidad Católica del Perú');
