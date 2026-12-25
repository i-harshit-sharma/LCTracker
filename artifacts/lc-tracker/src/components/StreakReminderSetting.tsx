import { useQueryClient } from "@tanstack/react-query";
import {
  getGetPreferencesQueryKey,
  useGetPreferences,
  useUpdatePreferences,
} from "@workspace/api-client-react";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { formatUtcHourLocal, suggestReminderHour } from "@/lib/reminderTime";

const HOURS = Array.from({ length: 24 }, (_, i) => i);

/** Turns the daily streak reminder push on or off and sets its time. */
export function StreakReminderSetting() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: prefs } = useGetPreferences();
  const updatePrefs = useUpdatePreferences();

  if (!prefs) return null;
  const hour = prefs.streakReminderHour ?? null;

  const save = (streakReminderHour: number | null) => {
    updatePrefs.mutate(
      { data: { streakReminderHour } },
      {
        onSuccess: (updated) => {
          queryClient.setQueryData(getGetPreferencesQueryKey(), updated);
          toast({ title: "Streak reminder saved" });
        },
        onError: () => {
          toast({
            title: "Failed to save streak reminder",
            variant: "destructive",
          });
        },
      },
    );
  };

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <label
            htmlFor="toggle-streak-reminder"
            className="text-sm font-medium"
          >
            Streak reminder
          </label>
          <p className="text-xs text-muted-foreground mt-0.5">
            Get a push if you have a streak and haven't solved anything yet that
            day
          </p>
        </div>
        <Switch
          id="toggle-streak-reminder"
          checked={hour !== null}
          disabled={updatePrefs.isPending}
          onCheckedChange={(on) => save(on ? suggestReminderHour() : null)}
        />
      </div>

      {hour !== null && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <label htmlFor="streak-reminder-hour" className="text-sm">
              Remind me at
            </label>
            <select
              id="streak-reminder-hour"
              value={hour}
              disabled={updatePrefs.isPending}
              onChange={(e) => save(Number(e.target.value))}
              className="h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {formatUtcHourLocal(h)}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-muted-foreground">
            Your local time. Streak days follow UTC, like LeetCode, so each day
            ends at {formatUtcHourLocal(0)} for you.
          </p>
        </div>
      )}
    </div>
  );
}
