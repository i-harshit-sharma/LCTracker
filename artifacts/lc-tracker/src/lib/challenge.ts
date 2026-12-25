import { addDays, eachDayOfInterval, format, min, parseISO } from "date-fns";
import type { Challenge, ChallengeDetail } from "@workspace/api-client-react";
import { utcToday } from "./utcDays";

export const STATUS_LABEL: Record<Challenge["status"], string> = {
  upcoming: "Upcoming",
  active: "Active",
  counting: "Final count",
  finished: "Finished",
};

/**
 * One color per participant, up to the maximum of 8. Checked for color vision
 * deficiency in this order on the dark card background; don't reorder.
 */
const COLORS = [
  "#338ced",
  "#e76624",
  "#00a888",
  "#d28e05",
  "#e24d8b",
  "#0aac23",
  "#9887ef",
  "#eb6263",
];

/** Colors by username. They follow the name, so a rank change keeps them. */
export function participantColors(
  challenge: Challenge,
): Record<string, string> {
  const names = challenge.standings.map((s) => s.leetcodeUsername).sort();
  return Object.fromEntries(names.map((name, i) => [name, COLORS[i]]));
}

/** e.g. "Dec 26 – Jan 31, 2027" */
export function formatDates({ startDate, endDate }: Challenge): string {
  return `${format(parseISO(startDate), "MMM d")} – ${format(parseISO(endDate), "MMM d, yyyy")}`;
}

/** The moment the challenge starts or ends, on the user's own clock. */
export function formatDeadline(challenge: Challenge): string {
  const upcoming = challenge.status === "upcoming";
  // A date without a time is midnight UTC; the end date is included
  const moment = upcoming
    ? new Date(challenge.startDate)
    : new Date(new Date(challenge.endDate).getTime() + 24 * 60 * 60 * 1_000);
  return `${upcoming ? "Starts" : "Ends"} ${format(moment, "MMM d, h:mm a")} your time`;
}

export type SeriesPoint = { day: string } & Record<string, number | string>;

/** Running totals per day, from the day before the start (all zero) to today. */
export function runningTotals(challenge: ChallengeDetail): SeriesPoint[] {
  const start = parseISO(challenge.startDate);
  const end = min([parseISO(challenge.endDate), utcToday()]);
  if (end < start) return [];

  const solved = new Map(
    challenge.dailySolves.map((d) => [
      `${d.date} ${d.leetcodeUsername}`,
      d.solved,
    ]),
  );
  const names = challenge.standings.map((s) => s.leetcodeUsername);
  const totals = Object.fromEntries(names.map((name) => [name, 0]));
  const points: SeriesPoint[] = [
    { day: format(addDays(start, -1), "MMM d"), ...totals },
  ];
  for (const day of eachDayOfInterval({ start, end })) {
    const date = format(day, "yyyy-MM-dd");
    for (const name of names) {
      totals[name] += solved.get(`${date} ${name}`) ?? 0;
    }
    points.push({ day: format(day, "MMM d"), ...totals });
  }
  return points;
}
