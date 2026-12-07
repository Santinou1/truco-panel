import { FLASH_MULTIPLIERS, flashMoney } from "./flash-admin.mjs";
const integers = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
function countValue(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value))
    throw new RangeError(
      "El conteo debe ser una cadena de enteros no negativos.",
    );
  return BigInt(value);
}
export const flashHistoryCount = (value) => integers.format(countValue(value));
// Hundredths of percent, rounded half up entirely in integer arithmetic.
export function flashObservedFrequency(appearances, totalDraws) {
  const count = countValue(appearances),
    total = countValue(totalDraws);
  if (total === 0n) return null;
  if (count > total)
    throw new RangeError("El conteo no puede superar el total de sorteos.");
  const scaled = (count * 20000n + total) / (total * 2n);
  const fraction = String(scaled % 100n)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return String(scaled / 100n) + (fraction ? "," + fraction : "") + "%";
}
export function flashHistoryMultiplier(multiplierBps) {
  return FLASH_MULTIPLIERS.includes(multiplierBps)
    ? `×${multiplierBps / 10000}`
    : "No registrado";
}
export function flashHistoryStatus(status) {
  return (
    { active: "En juego", finished: "Finalizada", cancelled: "Cancelada" }[
      status
    ] ?? "No registrado"
  );
}
export function flashHistoryPotStatus(status) {
  return (
    {
      funded: "Entradas reservadas",
      settled: "Liquidada",
      refunded: "Entradas devueltas",
    }[status] ?? "No registrado"
  );
}
export function flashHistoryPayout(match) {
  return match.potStatus === "settled" && match.payoutMinor !== null
    ? flashMoney(match.payoutMinor)
    : null;
}

export function flashHistoryPlayerName(player) {
  return player.displayName ?? player.username ?? "Usuario sin nombre";
}
