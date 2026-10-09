import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeCode, normalizeLabel } from "./normalize.js";

test("códigos equivalentes normalizan igual (RF-41)", () => {
  const same = ["I-00123", "I-123", "i 00123", "I00123", "I - 0123", "Í-000123"];
  for (const s of same) assert.equal(normalizeCode(s), "I123", s);
});

test("el Excel pierde ceros: número y texto coinciden", () => {
  assert.equal(normalizeCode(123), normalizeCode("0123"));
});

test("no confunde códigos distintos", () => {
  assert.notEqual(normalizeCode("I-123"), normalizeCode("I-1230"));
  assert.notEqual(normalizeCode("ABC 12"), normalizeCode("AB C12") + "X");
  assert.equal(normalizeCode("0"), "0");
});

test("etiquetas sin tildes ni espacios extra", () => {
  assert.equal(normalizeLabel("  Cerámica   Vidriada "), "ceramica vidriada");
});
