// Esquemas compartidos entre la API y la SPA (D-28): la API valida la entrada con ellos y publica el OpenAPI;
// la SPA valida sus formularios con los mismos. Solo zod: este paquete no puede importar nada de Node ni del DOM.
export * from "./comun";
export * from "./acceso";
export * from "./configuracion";
export * from "./piezas";
export * from "./vocabularios";
export * from "./adjuntos";
export * from "./auditoria";
export * from "./importacion";
export * from "./reportes";
export * from "./ia";
