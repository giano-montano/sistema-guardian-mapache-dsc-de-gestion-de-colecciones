// Recorridos guiados: señalan una por una las partes de la pantalla real con una explicación corta. Usan driver.js, que
// se carga recién al iniciar uno (no pesa en la primera carga). Si el usuario pidió menos movimiento, no se animan.
import "driver.js/dist/driver.css";

export interface PasoRecorrido {
  /** Selector CSS de lo que se señala. Sin él, el paso se muestra al centro. Si no está en pantalla, se salta. */
  en?: string;
  titulo: string;
  texto: string;
  lado?: "top" | "right" | "bottom" | "left";
}

export async function iniciarRecorrido(pasos: readonly PasoRecorrido[], alTerminar?: () => void) {
  const visibles = pasos.filter((p) => {
    if (!p.en) return true;
    const el = document.querySelector<HTMLElement>(p.en);
    // En el teléfono el menú está fuera de la pantalla: sus pasos se saltan.
    return el !== null && el.checkVisibility({ visibilityProperty: true });
  });
  if (!visibles.length) return;
  const { driver } = await import("driver.js");
  const guia = driver({
    animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    showProgress: visibles.length > 1,
    progressText: "{{current}} de {{total}}",
    nextBtnText: "Siguiente",
    prevBtnText: "Anterior",
    doneBtnText: "Listo",
    overlayColor: "oklch(0.235 0.018 170)",
    overlayOpacity: 0.55,
    stagePadding: 6,
    stageRadius: 8,
    popoverClass: "recorrido",
    onDestroyed: alTerminar,
    steps: visibles.map((p) => ({
      element: p.en,
      popover: { title: p.titulo, description: p.texto, side: p.lado, align: "start" as const },
    })),
  });
  guia.drive();
}

const CLAVE = "matp:recorrido-visto:";

/** Si este usuario ya vio (o descartó) el recorrido de bienvenida en este navegador. */
export function recorridoVisto(usuarioId: string) {
  try {
    return localStorage.getItem(CLAVE + usuarioId) === "si";
  } catch {
    return true; // sin almacenamiento no se puede recordar: mejor no insistir en cada visita
  }
}

export function marcarRecorridoVisto(usuarioId: string) {
  try {
    localStorage.setItem(CLAVE + usuarioId, "si");
  } catch {
    // Sin almacenamiento (ventana privada): se volverá a ofrecer.
  }
}
