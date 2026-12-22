// Dates as the railways count them: whole days, in India.
const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A moment's date in India, as YYYY-MM-DD. */
export function isoDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

/** The date `mins` minutes into a journey that starts at 00:00 on `iso`. */
export function dayAfter(iso: string, mins: number) {
  const d = at(iso);
  d.setUTCDate(d.getUTCDate() + Math.floor(mins / 1440));
  return d.toISOString().slice(0, 10);
}

/** "Sat 11 Oct" */
export function dayLabel(iso: string) {
  const d = at(iso);
  return `${WEEK[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** 0 = Monday, as the timetable counts. */
export const weekday = (iso: string) => (at(iso).getUTCDay() + 6) % 7;

/** Whole days from `a` to `b`. */
export const daysBetween = (a: string, b: string) => Math.round((at(b).getTime() - at(a).getTime()) / 86400_000);
