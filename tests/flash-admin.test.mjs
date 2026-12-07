import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FLASH_MULTIPLIERS,
  parseFlashPercent,
  parseFlashProbabilities,
  flashPercentText,
  flashMoney,
} from "../src/flash-admin.mjs";

test("Flash percentages parse hundredths exactly and reject unsafe input", () => {
  for (const [text, expected] of [
    ["0", 0],
    ["0,01", 1],
    ["1.5", 150],
    ["18,25", 1825],
    ["99.99", 9999],
    ["100,00", 10000],
    [" 50 ", 5000],
  ])
    assert.equal(parseFlashPercent(text), expected);
  for (const text of [
    "",
    "1e2",
    "-1",
    "+1",
    "100,01",
    "1,005",
    "50%",
    "1,000.00",
    "NaN",
    "Infinity",
    "0.",
  ])
    assert.equal(parseFlashPercent(text), null, text);
  for (const bps of [0, 1, 10, 101, 150, 1825, 9999, 10000])
    assert.equal(parseFlashPercent(flashPercentText(bps)), bps);
});
test("Flash probabilities allow zero only with an exact total across five factors", () => {
  const valid = parseFlashProbabilities(["50", "25", "18", "6", "1"]);
  assert.equal(valid.error, "");
  assert.equal(valid.totalBps, 10000);
  assert.deepEqual(
    valid.probabilities.map((row) => row.multiplierBps),
    FLASH_MULTIPLIERS,
  );
  assert.equal(parseFlashProbabilities(["100", "0", "0", "0", "0"]).error, "");
  assert.equal(
    parseFlashProbabilities(["33,33", "33,33", "33,33", "0", "0"]).totalBps,
    9999,
  );
  assert.ok(
    parseFlashProbabilities(["33,33", "33,33", "33,33", "0", "0"]).error,
  );
  assert.equal(
    parseFlashProbabilities(["50", "25", "18", "6", "1,001"]).probabilities,
    null,
  );
  assert.equal(parseFlashProbabilities(["100"]).probabilities, null);
});
test("Flash money keeps every minor unit above Number safe limits and negative house differences", () => {
  assert.equal(flashMoney("0"), "$ 0,00");
  assert.equal(flashMoney("1"), "$ 0,01");
  assert.equal(flashMoney("270000"), "$ 2.700,00");
  assert.equal(flashMoney("-70000"), "−$ 700,00");
  assert.equal(
    flashMoney("900719925474099312345"),
    "$ 9.007.199.254.740.993.123,45",
  );
  for (const value of ["1.5", "1e9", "", "-", "NaN", 123])
    assert.throws(() => flashMoney(value), RangeError);
});
