// Independent expectations for the browser suite. The launch competition lasted
// eight days. All later periods start on Sunday at midnight in Buenos Aires.
export const launchDay = "2026-12-12";
export const launch = {
  startsAt: "2026-12-12T03:00:00.000Z",
  firstPrizeAt: "2026-12-20T02:59:59.000Z",
  isFirstPeriod: true,
  weekStartsAt: "2026-12-12T03:00:00.000Z",
  weekEndsAt: "2026-12-20T03:00:00.000Z",
};
const firstSunday = Date.parse(launch.weekEndsAt);
const weekMs = 7 * 24 * 60 * 60 * 1000;
const timeZone = "America/Argentina/Buenos_Aires";
const localDay = new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});

export function argentinaDay(instant) {
  return localDay.format(new Date(instant));
}

export function expectedPeriod(instant) {
  const time = new Date(instant).getTime();
  if (!Number.isFinite(time) || time < Date.parse(launch.startsAt))
    throw new RangeError("Fecha fuera del calendario del ranking");
  if (time < firstSunday) return launch;
  const start = firstSunday + Math.floor((time - firstSunday) / weekMs) * weekMs;
  return {
    ...launch,
    isFirstPeriod: false,
    weekStartsAt: new Date(start).toISOString(),
    weekEndsAt: new Date(start + weekMs).toISOString(),
  };
}

export function periodLabel(period, admin = false) {
  const format = new Intl.DateTimeFormat("es-AR", admin
    ? { timeZone, dateStyle: "medium" }
    : { timeZone, day: "numeric", month: "long" });
  const start = format.format(Date.parse(period.weekStartsAt));
  const end = format.format(Date.parse(period.weekEndsAt) - 1);
  return `Período del ${start} al ${end}.` +
    (admin ? " Cierre a las 23:59:59, hora argentina." : "");
}
