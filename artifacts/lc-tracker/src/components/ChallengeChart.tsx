import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChallengeDetail } from "@workspace/api-client-react";
import { runningTotals } from "@/lib/challenge";

interface ChallengeChartProps {
  challenge: ChallengeDetail;
  colors: Record<string, string>;
}

const tick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

const shorten = (name: string): string =>
  name.length > 12 ? `${name.slice(0, 11)}…` : name;

/** Running totals per participant. The standings above it act as the legend. */
export function ChallengeChart({ challenge, colors }: ChallengeChartProps) {
  const points = useMemo(() => runningTotals(challenge), [challenge]);
  const last = points.length - 1;

  // Name the lines at their ends if there are few and the names won't collide
  const scores = challenge.standings.map((s) => s.solved);
  const minGap = Math.max(...scores) * 0.1;
  const labelled =
    scores.length <= 4 &&
    scores.every((s, i) => i === 0 || scores[i - 1] - s > minGap);

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={points}
          margin={{ top: 8, right: labelled ? 96 : 12, bottom: 0, left: -20 }}
        >
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis
            dataKey="day"
            tick={tick}
            tickLine={false}
            axisLine={{ stroke: "hsl(var(--border))" }}
            minTickGap={32}
          />
          <YAxis
            allowDecimals={false}
            tick={tick}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            itemSorter={(item) => -Number(item.value)}
            cursor={{ stroke: "hsl(var(--muted-foreground))" }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-md">
                  <p className="mb-1 text-muted-foreground">{label}</p>
                  {payload.map((item) => (
                    <p
                      key={String(item.dataKey)}
                      className="flex items-center gap-2"
                    >
                      <span
                        className="h-0.5 w-3 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-semibold tabular-nums">
                        {item.value}
                      </span>
                      {item.name}
                    </p>
                  ))}
                </div>
              ) : null
            }
          />
          {challenge.standings.map(
            ({ leetcodeUsername: name, displayName }) => (
              <Line
                key={name}
                dataKey={name}
                name={displayName || name}
                stroke={colors[name]}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                isAnimationActive={false}
                activeDot={{ r: 4 }}
                dot={({ cx, cy, index }) =>
                  index === last ? (
                    <g key={name}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={4}
                        fill={colors[name]}
                        stroke="hsl(var(--card))"
                        strokeWidth={2}
                      />
                      {labelled && (
                        <text
                          x={cx + 10}
                          y={cy + 4}
                          fontSize={12}
                          fill="hsl(var(--foreground))"
                        >
                          {shorten(displayName || name)}
                        </text>
                      )}
                    </g>
                  ) : (
                    <g key={`${name}-${index}`} />
                  )
                }
              />
            ),
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
