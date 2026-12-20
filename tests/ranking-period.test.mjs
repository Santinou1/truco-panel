import { test } from "node:test";
import assert from "node:assert/strict";
import { argentinaDay, expectedPeriod, periodLabel } from "../scripts/ranking-period.mjs";

test("El estreno abarca ocho días y termina a medianoche argentina", () => {
  assert.throws(() => expectedPeriod("2026-12-12T02:59:59.999Z"), RangeError);
  const first = expectedPeriod("2026-12-12T03:00:00Z");
  assert.equal(first.isFirstPeriod, true);
  assert.equal(periodLabel(first), "Período del 12 de diciembre al 19 de diciembre.");
  assert.deepEqual(expectedPeriod("2026-12-20T02:59:59.999Z"), first);
  assert.equal(argentinaDay("2026-12-20T02:59:59.999Z"), "2026-12-19");
  const next = expectedPeriod("2026-12-20T03:00:00Z");
  assert.equal(next.isFirstPeriod, false);
  assert.equal(next.weekStartsAt, first.weekEndsAt);
  assert.equal(next.weekEndsAt, "2026-12-27T03:00:00.000Z");
  assert.equal(argentinaDay(next.weekEndsAt), "2026-12-27");
});

test("Una competencia atraviesa el cambio de año y cierra al terminar el sábado", () => {
  const week = expectedPeriod("2027-01-01T00:00:00Z");
  assert.equal(week.weekStartsAt, "2026-12-27T03:00:00.000Z");
  assert.equal(week.weekEndsAt, "2027-01-03T03:00:00.000Z");
  assert.equal(periodLabel(week), "Período del 27 de diciembre al 2 de enero.");
  assert.equal(expectedPeriod(week.weekEndsAt).weekStartsAt, week.weekEndsAt);
});
