import { describe, expect, it } from "vitest";
import { normalizarCodigo } from "./normalizar";

describe("normalizarCodigo", () => {
  it.each([
    ["I-00123", "I123"],
    ["i 123", "I123"],
    ["I - 0123", "I123"],
    ["00045", "45"],
    ["Có-07a", "CO7A"],
    [123, "123"],
    ["0", "0"],
  ])("%s → %s", (entrada, esperado) => {
    expect(normalizarCodigo(entrada)).toBe(esperado);
  });
});
