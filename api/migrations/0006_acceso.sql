-- Componentes `acceso` y `auditoria`: visibilidad de campos por rol (RF-57) y auditoría inalterable (RNF-10, RNF-11).

-- ---------------------------------------------------------------- visibilidad de campos por rol (RF-57)
-- Cada fila es algo que el rol NO ve: la clave de un campo de la ficha, o `fotos` / `documentos` (guía §4). Sin filas,
-- el rol ve todo. No se precarga nada: qué ocultar a quién lo decide el museo (P-05). La API valida las claves.

create table visibilidad_rol (
  rol_id bigint not null references rol (id),
  clave text not null check (clave ~ '^[a-z][a-z0-9_]*$'),
  primary key (rol_id, clave)
);

-- ---------------------------------------------------------------- auditoría inalterable (RNF-11)
-- Nadie la edita ni la borra, tampoco la API, que hoy se conecta con el dueño de la BD. Un usuario de BD que solo
-- inserte y lea es lo ideal, pero depende de la infraestructura de cada plataforma; mientras tanto, este trigger.

create function public.matp_auditoria_inalterable() returns trigger
language plpgsql as $$
begin
  raise exception 'La auditoría no se modifica ni se borra (RNF-11)';
end;
$$;

create trigger auditoria_inalterable
  before update or delete on auditoria
  for each row execute function public.matp_auditoria_inalterable();

create trigger auditoria_inalterable_truncate
  before truncate on auditoria
  for each statement execute function public.matp_auditoria_inalterable();

-- La consulta de la auditoría por usuario y por fecha (RNF-11).
create index auditoria_fecha_idx on auditoria (fecha desc, id desc);
