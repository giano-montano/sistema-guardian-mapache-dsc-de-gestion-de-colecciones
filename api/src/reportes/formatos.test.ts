// Pruebas del PDF de los reportes (RF-48): una tabla de verdad que pasa de página, sin BD.
import { describe, expect, it } from "vitest";
import { aPdf, type Documento } from "./formatos";

const texto = (pdf: Uint8Array) => new TextDecoder("latin1").decode(pdf);
const paginas = (pdf: Uint8Array) => texto(pdf).match(/\/Type \/Page\b/g)?.length ?? 0;

function documento(columnas: number, filas: number): Documento {
  return {
    cabecera: { titulo: "Inventario", generadoEn: new Date().toISOString(), filtros: ["Todas"], total: filas },
    cifras: [
      ["Piezas", String(filas)],
      ["Incompletas", "0"],
    ],
    grafico: { titulo: "Piezas por colección", barras: [{ etiqueta: "Textiles › Mantas", valor: filas }] },
    secciones: [
      {
        columnas: Array.from({ length: columnas }, (_, i) => `Columna ${i + 1}`),
        filas: Array.from({ length: filas }, (_, n) =>
          Array.from({ length: columnas }, (_, i) => (i === 0 ? `Pieza sintética ${n}` : String(n))),
        ),
      },
    ],
  };
}

describe("reporte en PDF", () => {
  it("una tabla larga sigue en otras páginas, vertical con pocas columnas", async () => {
    const pdf = await aPdf(documento(5, 150), "Museo sintético", null);
    expect(texto(pdf.slice(0, 5))).toBe("%PDF-");
    expect(paginas(pdf)).toBeGreaterThan(1);
    expect(texto(pdf)).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
  });

  it("con seis columnas o más va horizontal", async () => {
    const pdf = await aPdf(documento(6, 3), "Museo sintético", null);
    expect(paginas(pdf)).toBe(1);
    expect(texto(pdf)).toMatch(/\/MediaBox \[0 0 841\.89 595\.28\]/);
  });

  it("una tabla sin filas no falla", async () => {
    const pdf = await aPdf(documento(5, 0), "Museo sintético", null);
    expect(paginas(pdf)).toBe(1);
  });
});
