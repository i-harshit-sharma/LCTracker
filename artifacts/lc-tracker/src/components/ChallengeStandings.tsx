import { Link } from "wouter";
import type { Challenge } from "@workspace/api-client-react";
import { useMyProfile } from "@/hooks/use-my-profile";

interface ChallengeStandingsProps {
  challenge: Challenge;
  /** Line colors by username, when a chart is shown next to the standings */
  colors?: Record<string, string>;
}

export function ChallengeStandings({
  challenge,
  colors,
}: ChallengeStandingsProps) {
  const { myUsername } = useMyProfile();
  const { goal, standings, status } = challenge;

  return (
    <ol className="space-y-1">
      {standings.map((s) => {
        const isMe = s.leetcodeUsername === myUsername;
        const won = status === "finished" && s.rank === 1 && s.solved > 0;
        return (
          <li
            key={s.leetcodeUsername}
            className={`rounded-md px-3 py-2 ${isMe ? "bg-primary/5 ring-1 ring-inset ring-primary/20" : ""}`}
            data-testid={`standing-${s.leetcodeUsername}`}
          >
            <div className="flex items-center gap-3 text-sm">
              <span className="w-5 shrink-0 text-right text-muted-foreground tabular-nums">
                {s.rank}
              </span>
              {colors && (
                <span
                  aria-hidden="true"
                  className="h-0.5 w-4 shrink-0 rounded-full"
                  style={{ backgroundColor: colors[s.leetcodeUsername] }}
                />
              )}
              <Link
                href={`/profiles/${s.leetcodeUsername}`}
                className="min-w-0 truncate font-medium hover:text-primary transition-colors"
              >
                {s.displayName || s.leetcodeUsername}
              </Link>
              {isMe && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  You
                </span>
              )}
              {won && (
                <span className="shrink-0 text-xs font-medium text-primary">
                  🏆 Winner
                </span>
              )}
              <span className="ml-auto shrink-0 font-semibold tabular-nums">
                {s.solved}
                {goal && (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    / {goal}
                  </span>
                )}
              </span>
            </div>
            {goal && (
              <div
                aria-hidden="true"
                className="ml-8 mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-primary"
                  style={{
                    width: `${Math.min(100, (s.solved / goal) * 100)}%`,
                    backgroundColor: colors?.[s.leetcodeUsername],
                  }}
                />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
