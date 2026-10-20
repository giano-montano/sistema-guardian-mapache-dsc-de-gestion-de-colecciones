// Rutas de la SPA (D-15: todo el enrutamiento es del cliente). Cada pantalla vive en src/paginas/.
// PROTOTIPO DE ARQUITECTURA: solo las pantallas de los componentes de ejemplo (sesión, piezas, consulta y usuarios).
import { Navigate, Route, Routes } from "react-router";
import { Marco } from "@/componentes/Marco";
import { FichaPieza } from "@/paginas/FichaPieza";
import { IniciarSesion } from "@/paginas/IniciarSesion";
import { NuevaPieza } from "@/paginas/NuevaPieza";
import { Piezas } from "@/paginas/Piezas";
import { Usuarios } from "@/paginas/Usuarios";

export function App() {
  return (
    <Routes>
      <Route path="/ingresar" element={<IniciarSesion />} />
      <Route element={<Marco />}>
        <Route index element={<Navigate to="/piezas" replace />} />
        <Route path="/piezas" element={<Piezas />} />
        <Route path="/piezas/nueva" element={<NuevaPieza />} />
        <Route path="/piezas/:id" element={<FichaPieza />} />
        <Route path="/usuarios" element={<Usuarios />} />
        <Route path="*" element={<p className="text-muted-foreground">Esta página no existe.</p>} />
      </Route>
    </Routes>
  );
}
