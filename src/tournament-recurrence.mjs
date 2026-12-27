const argentinaTime = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});

const interval = days => days === 1 ? "Todos los días" : `Cada ${days} días`;

// The editor takes local time. Show the fixed wall clock the server will use.
export function recurrencePreview(days, startsAt) {
  if (!Number.isInteger(days) || days < 1 || days > 365)
    return "Ingresá un número entero de 1 a 365.";
  if (!startsAt || Number.isNaN(Date.parse(startsAt))) return `${interval(days)} a la misma hora de Argentina.`;
  return `${interval(days)} a las ${argentinaTime.format(new Date(startsAt))} (hora argentina).`;
}

/** @param {import("./tournaments").TournamentSummary} tournament */
export function recurrenceLabel({ status, repeatEveryDays, recurrenceActive }) {
  if (!repeatEveryDays) return "";
  if (status === "draft") return `${interval(repeatEveryDays)} · Se activa al publicar`;
  if (recurrenceActive) return `${interval(repeatEveryDays)} · Repetición activa`;
  return "Repetición detenida";
}
