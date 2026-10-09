-- Esquema mínimo del lab (AGENTS.md: pieza, identificador, colección, lote, origen en JSONB),
-- más lo que piden las pruebas: tesauro (RF-42), auditoría (RNF-11, E7), visibilidad (RF-57), medios (E9).
-- Las tablas de BetterAuth las crea su propio migrador (src/cli/migrate.ts).

create extension if not exists pg_trgm;
create extension if not exists unaccent;

-- unaccent no es IMMUTABLE; este envoltorio sí lo es y permite columnas generadas e índices.
-- Todo va calificado con el esquema: al restaurar un pg_dump (E6) el search_path está vacío y una
-- referencia sin esquema dentro de la función rompe las columnas generadas.
create or replace function lab_unaccent(text) returns text
  language sql immutable parallel safe strict
  as $$ select public.unaccent('public.unaccent'::regdictionary, $1) $$;

create or replace function lab_norm(text) returns text
  language sql immutable parallel safe strict
  as $$ select pg_catalog.regexp_replace(pg_catalog.lower(public.lab_unaccent($1)), '\s+', ' ', 'g') $$;

create table if not exists lab_meta (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists collection (
  id bigint generated always as identity primary key,
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists thesaurus_term (
  id bigint generated always as identity primary key,
  parent_id bigint references thesaurus_term(id),
  label text not null,
  label_norm text generated always as (public.lab_norm(label)) stored,
  unique (parent_id, label)
);
create index if not exists thesaurus_term_parent on thesaurus_term(parent_id);
create index if not exists thesaurus_term_label on thesaurus_term(label_norm);

create table if not exists piece (
  id bigint generated always as identity primary key,             -- identificador interno (RF-02)
  collection_id bigint references collection(id),
  term_id bigint references thesaurus_term(id),
  title text,
  description text,
  fields jsonb not null default '{}'::jsonb,                      -- campos mapeados
  source_data jsonb not null default '{}'::jsonb,                 -- columnas sin destino (RF-37)
  search_tsv tsvector generated always as (
    setweight(to_tsvector('spanish', public.lab_unaccent(coalesce(title, ''))), 'A') ||
    setweight(to_tsvector('spanish', public.lab_unaccent(coalesce(description, ''))), 'B') ||
    setweight(to_tsvector('spanish', public.lab_unaccent(coalesce(fields->>'material', '') || ' ' || coalesce(fields->>'procedencia', ''))), 'C')
  ) stored,
  last_batch_id uuid,
  import_row int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz                                          -- baja lógica (RF-13)
);
create index if not exists piece_collection on piece(collection_id) where deleted_at is null;
create index if not exists piece_term on piece(term_id) where deleted_at is null;
create index if not exists piece_tsv on piece using gin(search_tsv);
create index if not exists piece_fields on piece using gin(fields jsonb_path_ops);
create index if not exists piece_title_trgm on piece using gin(public.lab_norm(title) gin_trgm_ops);

create table if not exists piece_identifier (
  id bigint generated always as identity primary key,
  piece_id bigint not null references piece(id),
  type text not null,
  value_original text not null,                                   -- RN-09
  value_normalized text not null,
  uniq boolean not null default false,                            -- regla del tipo (RF-04, RF-55)
  source_batch_id uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists piece_identifier_unique on piece_identifier(type, value_normalized) where uniq;
create unique index if not exists piece_identifier_per_piece on piece_identifier(piece_id, type, value_normalized);
create index if not exists piece_identifier_norm on piece_identifier(value_normalized);
create index if not exists piece_identifier_trgm on piece_identifier using gin(value_normalized gin_trgm_ops);

-- Lote de importación reanudable (RF-28, RF-34..36, RNF-19).
create table if not exists import_batch (
  id uuid primary key default gen_random_uuid(),
  filename text not null,
  file_format text not null,
  status text not null default 'uploaded',  -- uploaded|staging|staged|applying|applied|failed|cancelled
  mode text,
  total_rows int,
  chunk_size int,
  applied_rows int not null default 0,
  counts jsonb not null default '{}'::jsonb,                      -- por clasificación (RF-34)
  stats jsonb not null default '{}'::jsonb,                       -- duración por fase, RSS, CPU
  error text,
  created_by text,
  approved_by text,
  lease_owner text,
  lease_until timestamptz,
  crash_after_chunk int,                                          -- solo lab: simula la caída de la instancia
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  finished_at timestamptz
);

create table if not exists import_file (
  batch_id uuid primary key references import_batch(id),
  bytes bytea not null
);

create table if not exists import_staging (
  batch_id uuid not null references import_batch(id),
  row_num int not null,
  payload jsonb not null,
  classification text,                                            -- new|update|duplicate|conflict|rejected
  target_piece_id bigint,
  primary key (batch_id, row_num)
);

create table if not exists import_chunk (
  batch_id uuid not null references import_batch(id),
  chunk_no int not null,
  row_from int not null,
  row_to int not null,
  status text not null default 'pending',                         -- pending|done
  attempts int not null default 0,
  duration_ms int,
  finished_at timestamptz,
  primary key (batch_id, chunk_no)
);

-- Auditoría (RNF-11). En el lab interesa sobre todo su peso en la cuota de almacenamiento (E7).
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  entity text not null,
  entity_id bigint not null,
  op text not null,
  old jsonb,
  new jsonb,
  user_id text,
  batch_id uuid,
  at timestamptz not null default now()
);
create index if not exists audit_entity on audit_log(entity, entity_id);

-- Autorización (RNF-08, RF-57): colecciones por usuario y campos ocultos por rol.
create table if not exists user_collection_grant (
  user_id text not null,
  collection_id bigint not null references collection(id),
  primary key (user_id, collection_id)
);
create table if not exists role_hidden_field (
  role text not null,
  field_key text not null,
  primary key (role, field_key)
);

-- Medios (E4, E9): la BD solo guarda referencias (RNF-12).
create table if not exists media_object (
  id bigint generated always as identity primary key,
  piece_id bigint not null references piece(id),
  r2_key text not null unique,
  kind text not null default 'original',                          -- original|thumb
  content_type text,
  bytes bigint,
  upload_path text,                                               -- presigned|worker|api
  created_at timestamptz not null default now()
);
create index if not exists media_piece on media_object(piece_id);
