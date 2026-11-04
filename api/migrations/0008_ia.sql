-- Componente `ia` (RIA-02, D-02, D-04): los embeddings de las piezas, en la misma BD con pgvector. Es una tabla propia
-- del componente: no cambia ninguna tabla ni regla del núcleo (RNF-16). Si se borra, el núcleo no lo nota.

create extension if not exists vector;

-- Un vector por pieza, de bge-m3 en Workers AI (1024 dimensiones, D-02). `huella` es el md5 del texto que se usó:
-- si el texto de la pieza cambia, se vuelve a calcular. `modelo` permite cambiar de modelo y recalcular todo.
-- `firma` resume los campos de la ficha y lo que los roles ocultan cuando se calculó: si cambia (un rol oculta un
-- campo, RF-57), el vector deja de usarse hasta recalcularlo. `version` es el `modificado_en` de la pieza que se leyó.
create table embedding_pieza (
  pieza_id bigint primary key references pieza (id),
  vector vector(1024) not null,
  modelo text not null,
  huella text not null,
  firma text not null,
  version timestamptz not null
);

-- Búsqueda por similitud de coseno (RIA-02).
create index embedding_pieza_vector_idx on embedding_pieza using hnsw (vector vector_cosine_ops);
