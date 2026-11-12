import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { createBrowserRouter, RouterProvider } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { App } from "./App";
import "./index.css";

const cliente = new QueryClient({
  // Un error de la API (403, 404, 409) no se arregla reintentando.
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

// Un router de datos, porque el aviso de salir sin guardar (useBlocker) lo necesita. Las rutas siguen en App.tsx.
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <>
        <App />
        <Toaster richColors position="top-right" />
      </>
    ),
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* Tema claro u oscuro: sigue al del equipo hasta que la persona elige uno, y se recuerda en este navegador. */}
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey="matp:tema"
      disableTransitionOnChange
    >
      <QueryClientProvider client={cliente}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
