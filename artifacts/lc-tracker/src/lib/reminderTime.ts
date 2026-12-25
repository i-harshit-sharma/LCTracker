/** Formats a UTC hour as a time on the user's own clock, e.g. "7:30 PM". */
export function formatUtcHourLocal(utcHour: number): string {
  const date = new Date();
  date.setUTCHours(utcHour, 0, 0, 0);
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * The UTC hour to suggest for the streak reminder: around 8 PM local time.
 * Where that falls early in a new UTC day (the Americas), someone who solved
 * that afternoon would be reminded anyway, so suggest two hours before the UTC
 * day ends instead.
 */
export function suggestReminderHour(): number {
  const evening = new Date();
  evening.setHours(20, 0, 0, 0);
  const utcHour = evening.getUTCHours();
  return utcHour < 8 ? 22 : utcHour;
}
