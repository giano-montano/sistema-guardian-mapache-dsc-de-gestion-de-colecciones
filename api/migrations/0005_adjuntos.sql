-- Componente `adjuntos`: fotografías (RF-10) y documentos (RF-11) de las piezas, y el logo de la institución (RF-59).
-- Los archivos viven en el bucket de medios; la BD guarda solo la referencia y los metadatos (RNF-12, A-03). La app
-- nunca borra objetos: retirar un adjunto es una baja lógica de la referencia, con motivo.

create table adjunto (
  id bigint generated always as identity primary key,
  pieza_id bigint not null references pieza (id),
  clase text not null check (clase in ('foto', 'documento')),
  clave text not null unique,     -- la arma la API a partir de la pieza: p/<pieza>/fotos/<uuid>.jpg
  clave_miniatura text,           -- la miniatura WebP que genera el navegador, solo de las fotos
  nombre_archivo text not null,
  tipo_contenido text not null,
  bytes bigint not null check (bytes > 0),
  -- Foto: el tipo de vista (diccionario `tipo_vista`). Documento: su tipo (diccionario `tipo_documento`).
  tipo_id bigint references valor_diccionario (id),
  fecha date,                     -- la del documento
  descripcion text,
  orden integer not null default 0,
  principal boolean not null default false,
  subido_por text not null references "user" (id),
  subido_en timestamptz not null default now(),
  retirado_en timestamptz,
  retirado_motivo text,
  check ((retirado_en is null) = (retirado_motivo is null)),
  check (clase = 'foto' or (not principal and clave_miniatura is null)),
  check (clase = 'documento' or fecha is null)
);
-- Una sola imagen principal por pieza, entre las fotos vigentes (RF-10).
create unique index adjunto_principal_idx on adjunto (pieza_id) where principal and retirado_en is null;
create index adjunto_pieza_idx on adjunto (pieza_id, clase, orden) where retirado_en is null;

-- El logo de la institución que muestran la interfaz y los reportes (RF-59). Null: sin logo.
alter table institucion add column logo_clave text;
