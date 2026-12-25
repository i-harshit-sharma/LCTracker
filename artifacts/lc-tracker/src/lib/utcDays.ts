import { eachDayOfInterval, subDays } from "date-fns";

/**
 * Today's date in UTC, the days the server counts solves by. Returned as local
 * midnight of that date, so date-fns formats it as the same calendar day.
 */
export function utcToday(): Date {
  const now = new Date();
  return new Date(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/** The last 365 UTC days, oldest first. */
export function lastYearOfDays(): Date[] {
  const end = utcToday();
  return eachDayOfInterval({ start: subDays(end, 364), end });
}
