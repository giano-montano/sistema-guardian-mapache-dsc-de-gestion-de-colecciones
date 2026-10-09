// Normalización de identificadores (RF-31, RF-41). El valor original siempre se conserva (RN-09).
//
// Regla: mayúsculas, sin tildes, se separa en tramos de letras y de dígitos (así "I-00123",
// "i 123", "I00123" e "I - 0123" quedan iguales) y se quitan los ceros a la izquierda de cada
// tramo numérico (el Excel convierte "0123" en el número 123).
export function normalizeCode(raw: string | number): string {
  const s = String(raw).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const parts = s.match(/[A-Z]+|[0-9]+/g) ?? [];
  return parts.map((t) => (/^[0-9]/.test(t) ? t.replace(/^0+(?=\d)/, "") : t)).join("");
}

// Normalización de texto para comparar etiquetas (colecciones, términos del tesauro, encabezados).
export function normalizeLabel(raw: string): string {
  return String(raw)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
