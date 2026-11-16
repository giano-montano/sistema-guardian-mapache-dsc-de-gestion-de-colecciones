// Rutas de la SPA (D-15: todo el enrutamiento es del cliente). Cada pantalla vive en src/paginas/.
// Hay pantallas de sesión, piezas y colecciones, consulta, reportes, importación, seguridad (usuarios, roles y auditoría),
// configuración y vocabularios; las demás llegan con su componente.
import { Navigate, Route, Routes } from "react-router";
import { Marco } from "@/componentes/Marco";
import { Colecciones } from "@/paginas/Colecciones";
import { Campos } from "@/paginas/configuracion/Campos";
import { Configuracion } from "@/paginas/configuracion/Configuracion";
import { Institucion } from "@/paginas/configuracion/Institucion";
import { Regimenes } from "@/paginas/configuracion/Regimenes";
import { Respaldo } from "@/paginas/configuracion/Respaldo";
import { ReglasImportacion } from "@/paginas/configuracion/ReglasImportacion";
import { TiposIdentificador } from "@/paginas/configuracion/TiposIdentificador";
import { Ubicaciones } from "@/paginas/configuracion/Ubicaciones";
import { CompararPiezas } from "@/paginas/CompararPiezas";
import { MapaUbicaciones } from "@/paginas/MapaUbicaciones";
import { FichaPieza } from "@/paginas/FichaPieza";
import { Cargas } from "@/paginas/importacion/Cargas";
import { Importacion } from "@/paginas/importacion/Importacion";
import { Lote } from "@/paginas/importacion/Lote";
import { Plantillas } from "@/paginas/importacion/Plantillas";
import { IniciarSesion } from "@/paginas/IniciarSesion";
import { NuevaPieza } from "@/paginas/NuevaPieza";
import { DocumentacionApi } from "@/paginas/DocumentacionApi";
import { EditarPieza } from "@/paginas/EditarPieza";
import { Inicio } from "@/paginas/Inicio";
import { ListaTrabajo } from "@/paginas/ListaTrabajo";
import { IndiceIa } from "@/paginas/configuracion/IndiceIa";
import { Piezas } from "@/paginas/Piezas";
import { Reportes } from "@/paginas/Reportes";
import { Auditoria } from "@/paginas/seguridad/Auditoria";
import { Roles } from "@/paginas/seguridad/Roles";
import { Seguridad } from "@/paginas/seguridad/Seguridad";
import { Usuarios } from "@/paginas/Usuarios";
import { Diccionarios } from "@/paginas/vocabularios/Diccionarios";
import { Normalizacion } from "@/paginas/vocabularios/Normalizacion";
import { Tesauros } from "@/paginas/vocabularios/Tesauros";
import { Vocabularios } from "@/paginas/vocabularios/Vocabularios";

export function App() {
  return (
    <Routes>
      <Route path="/ingresar" element={<IniciarSesion />} />
      <Route element={<Marco />}>
        <Route index element={<Inicio />} />
        <Route path="/piezas" element={<Piezas />} />
        <Route path="/piezas/nueva" element={<NuevaPieza />} />
        {/* La búsqueda por significado ya es parte de la caja de Piezas (EI-01): se conserva el enlace antiguo. */}
        <Route path="/piezas/significado" element={<Navigate to="/piezas" replace />} />
        <Route path="/piezas/pendientes-de-codigo" element={<ListaTrabajo lista="codigo" />} />
        <Route path="/piezas/incompletas" element={<ListaTrabajo lista="incompletas" />} />
        <Route path="/piezas/sin-fotos" element={<ListaTrabajo lista="fotos" />} />
        <Route path="/piezas/curacion" element={<ListaTrabajo lista="curacion" />} />
        <Route path="/piezas/comparar" element={<CompararPiezas />} />
        <Route path="/ubicaciones" element={<MapaUbicaciones />} />
        <Route path="/piezas/:id" element={<FichaPieza />} />
        <Route path="/piezas/:id/editar" element={<EditarPieza />} />
        <Route path="/documentacion-api" element={<DocumentacionApi />} />
        <Route path="/colecciones" element={<Colecciones />} />
        <Route path="/reportes" element={<Reportes />} />
        <Route path="/usuarios" element={<Navigate to="/seguridad/usuarios" replace />} />
        <Route path="/seguridad" element={<Seguridad />}>
          <Route index element={<Navigate to="usuarios" replace />} />
          <Route path="usuarios" element={<Usuarios />} />
          <Route path="roles" element={<Roles />} />
          <Route path="auditoria" element={<Auditoria />} />
        </Route>
        <Route path="/configuracion" element={<Configuracion />}>
          <Route index element={<Navigate to="campos" replace />} />
          <Route path="campos" element={<Campos />} />
          <Route path="identificadores" element={<TiposIdentificador />} />
          <Route path="tenencia" element={<Regimenes />} />
          <Route path="ubicaciones" element={<Ubicaciones />} />
          <Route path="importacion" element={<ReglasImportacion />} />
          <Route path="institucion" element={<Institucion />} />
          <Route path="respaldo" element={<Respaldo />} />
          <Route path="ia" element={<IndiceIa />} />
        </Route>
        <Route path="/importacion" element={<Importacion />}>
          <Route index element={<Navigate to="cargas" replace />} />
          <Route path="cargas" element={<Cargas />} />
          <Route path="plantillas" element={<Plantillas />} />
        </Route>
        <Route path="/importacion/lotes/:id" element={<Lote />} />
        <Route path="/vocabularios" element={<Vocabularios />}>
          <Route path="tesauros" element={<Tesauros />} />
          <Route path="diccionarios" element={<Diccionarios />} />
          <Route path="normalizacion" element={<Normalizacion />} />
        </Route>
        <Route path="*" element={<p className="text-muted-foreground">Esta página no existe.</p>} />
      </Route>
    </Routes>
  );
}
