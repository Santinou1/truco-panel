import { test } from "node:test";
import assert from "node:assert/strict";
import { recurrenceLabel, recurrencePreview } from "../src/tournament-recurrence.mjs";

test("el intervalo usa días enteros y muestra la hora de Argentina aun con otro huso", () => {
  assert.equal(recurrencePreview(1, "2027-01-02T00:15:00Z"), "Todos los días a las 21:15 (hora argentina).");
  assert.equal(recurrencePreview(7, "2027-01-01T22:30:00-05:00"), "Cada 7 días a las 00:30 (hora argentina).");
  assert.equal(recurrencePreview(365, ""), "Cada 365 días a la misma hora de Argentina.");
  for (const days of [0, -1, 1.5, 366, NaN]) assert.match(recurrencePreview(days, ""), /entero de 1 a 365/);
});

test("solo una serie publicada y activa anuncia próximas repeticiones", () => {
  assert.equal(recurrenceLabel({ status: "registration" }), "");
  assert.equal(recurrenceLabel({ status: "draft", repeatEveryDays: null }), "");
  const series = { repeatEveryDays: 2, recurrenceActive: false };
  assert.equal(recurrenceLabel({ ...series, status: "draft" }), "Cada 2 días · Se activa al publicar");
  for (const status of ["registration", "postponed", "running", "cancelled", "finished"]) {
    assert.equal(recurrenceLabel({ ...series, status, recurrenceActive: true }), "Cada 2 días · Repetición activa");
    assert.equal(recurrenceLabel({ ...series, status }), "Repetición detenida");
  }
});
