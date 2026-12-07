import assert from "node:assert/strict";
import { test } from "node:test";
import {
  flashHistoryCount,
  flashObservedFrequency,
  flashHistoryMultiplier,
  flashHistoryStatus,
  flashHistoryPotStatus,
  flashHistoryPayout,
  flashHistoryPlayerName,
} from "../src/flash-history.mjs";
test("Historical frequencies use exact string counts, including huge totals and zero denominators", () => {
  assert.equal(flashObservedFrequency("0", "0"), null);
  assert.equal(flashObservedFrequency("0", "9"), "0%");
  assert.equal(flashObservedFrequency("1", "3"), "33,33%");
  assert.equal(flashObservedFrequency("2", "3"), "66,67%");
  assert.equal(flashObservedFrequency("1", "32"), "3,13%");
  assert.equal(flashObservedFrequency("1", "20001"), "0%");
  assert.equal(
    flashObservedFrequency("900719925474099312345", "1801439850948198624690"),
    "50%",
  );
  assert.equal(
    flashHistoryCount("900719925474099312345"),
    "900.719.925.474.099.312.345",
  );
  // Unknown draws remain in the server denominator instead of renormalizing known factors.
  assert.equal(flashObservedFrequency("2", "4"), "50%");
  for (const bad of ["-1", "1.5", "1e3", "", 12])
    assert.throws(() => flashHistoryCount(bad), RangeError);
  assert.throws(() => flashObservedFrequency("2", "1"), RangeError);
});
test("Historical missing multipliers and status never become a fabricated bonus", () => {
  assert.equal(flashHistoryMultiplier(15000), "×1.5");
  assert.equal(flashHistoryMultiplier(30000), "×3");
  for (const missing of [null, undefined, 0, -1, 40000])
    assert.equal(flashHistoryMultiplier(missing), "No registrado");
  assert.equal(flashHistoryStatus("active"), "En juego");
  assert.equal(flashHistoryStatus("cancelled"), "Cancelada");
  assert.equal(flashHistoryPotStatus("refunded"), "Entradas devueltas");
});
test("Only confirmed settlement payouts are displayed; a real zero remains a zero", () => {
  assert.equal(
    flashHistoryPayout({ potStatus: "funded", payoutMinor: null }),
    null,
  );
  assert.equal(
    flashHistoryPayout({ potStatus: "funded", payoutMinor: "450000" }),
    null,
  );
  assert.equal(
    flashHistoryPayout({ potStatus: "refunded", payoutMinor: null }),
    null,
  );
  assert.equal(
    flashHistoryPayout({ potStatus: "settled", payoutMinor: null }),
    null,
  );
  assert.equal(
    flashHistoryPayout({ potStatus: "settled", payoutMinor: "0" }),
    "$ 0,00",
  );
  assert.equal(
    flashHistoryPayout({ potStatus: "settled", payoutMinor: "450000" }),
    "$ 4.500,00",
  );
});

test("Historical nullable names use the stored username or an explicit unnamed label", () => {
  assert.equal(
    flashHistoryPlayerName({
      displayName: "Nombre histórico",
      username: "OtroAlias",
    }),
    "Nombre histórico",
  );
  assert.equal(
    flashHistoryPlayerName({ displayName: null, username: "AliasHistórico" }),
    "AliasHistórico",
  );
  assert.equal(
    flashHistoryPlayerName({ displayName: null, username: null }),
    "Usuario sin nombre",
  );
});
