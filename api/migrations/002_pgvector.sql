-- E3, variante A (pgvector). Opcional: si el proveedor no tiene la extensión, esta migración se
-- salta y queda registrada como tal (pgvector no es filtro excluyente, solo desempate).
-- La dimensión se fija al crear la tabla de vectores (src/cli/embed-build.ts), porque depende de D-02.
-- @optional
create extension if not exists vector;
