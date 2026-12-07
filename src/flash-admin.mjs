export const FLASH_MULTIPLIERS = Object.freeze([
  15000, 20000, 30000, 50000, 100000,
]);

// Parse decimal text as integer hundredths, without float rounding or exponents.
export function parseFlashPercent(value) {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= 10000 ? bps : null;
}

export function flashPercentText(bps) {
  const fraction = String(bps % 100)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return String(Math.floor(bps / 100)) + (fraction ? "," + fraction : "");
}

export function parseFlashProbabilities(values) {
  if (values.length !== FLASH_MULTIPLIERS.length)
    return {
      probabilities: null,
      totalBps: null,
      error: "Completá los cinco porcentajes.",
    };
  const parsed = values.map(parseFlashPercent);
  if (parsed.some((value) => value === null))
    return {
      probabilities: null,
      totalBps: null,
      error:
        "Cada porcentaje debe estar entre 0 y 100, con hasta dos decimales.",
    };
  const probabilities = FLASH_MULTIPLIERS.map((multiplierBps, index) => ({
    multiplierBps,
    probabilityBps: parsed[index],
  }));
  const totalBps = parsed.reduce((sum, value) => sum + value, 0);
  return {
    probabilities,
    totalBps,
    error:
      totalBps === 10000
        ? ""
        : "Los cinco porcentajes deben sumar exactamente 100%.",
  };
}

const wholePesos = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
export function flashMoney(value) {
  if (typeof value !== "string" || !/^-?\d+$/.test(value))
    throw new RangeError("El importe debe ser una cadena de centavos enteros.");
  const minor = BigInt(value);
  const absolute = minor < 0n ? -minor : minor;
  return `${minor < 0n ? "−" : ""}$ ${wholePesos.format(absolute / 100n)},${String(absolute % 100n).padStart(2, "0")}`;
}
