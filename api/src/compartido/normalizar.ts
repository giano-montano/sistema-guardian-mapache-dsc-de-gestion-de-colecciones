// Normalización de identificadores (RF-31, RF-41). El valor original siempre se conserva (RN-09).
//
// Regla (la del lab): mayúsculas, sin tildes, partido en tramos de letras y de dígitos (así "I-00123", "i 123",
// "I00123" e "I - 0123" quedan iguales) y sin los ceros a la izquierda de cada tramo numérico (el Excel convierte
// "0123" en el número 123).
export function normalizarCodigo(valor: string | number): string {
  const s = String(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  const tramos = s.match(/[A-Z]+|[0-9]+/g) ?? [];
  return tramos.map((t) => (/^[0-9]/.test(t) ? t.replace(/^0+(?=\d)/, "") : t)).join("");
}
