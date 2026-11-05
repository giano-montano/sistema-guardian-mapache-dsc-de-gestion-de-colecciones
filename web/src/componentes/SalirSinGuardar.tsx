// Aviso al salir de un formulario con cambios sin guardar (RNF-02: evitar flujos que faciliten la pérdida de información).
// Cubre los enlaces de la app y también cerrar la pestaña o recargar.
import { type RefObject, useEffect } from "react";
import { useBlocker } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** `guardado`: se marca justo antes de navegar después de guardar, para que esa salida no pregunte. */
export function SalirSinGuardar({ hayCambios, guardado }: { hayCambios: boolean; guardado: RefObject<boolean> }) {
  const bloqueo = useBlocker(() => hayCambios && !guardado.current);
  useEffect(() => {
    const avisar = (e: BeforeUnloadEvent) => {
      if (hayCambios && !guardado.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [hayCambios, guardado]);

  return (
    <Dialog open={bloqueo.state === "blocked"} onOpenChange={(abierto) => !abierto && bloqueo.reset?.()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>¿Salir sin guardar?</DialogTitle>
          <DialogDescription>Tienes cambios en este formulario que todavía no se guardaron.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => bloqueo.reset?.()}>
            Seguir editando
          </Button>
          <Button variant="destructive" onClick={() => bloqueo.proceed?.()}>
            Salir sin guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
