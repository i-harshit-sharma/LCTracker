import { useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import {
  getListChallengesQueryKey,
  useCreateChallenge,
  useListFollows,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMyProfile } from "@/hooks/use-my-profile";
import { useToast } from "@/hooks/use-toast";
import { utcToday } from "@/lib/utcDays";

/** Participants besides the creator */
const MAX_FRIENDS = 7;

export function CreateChallengeForm({ onCancel }: { onCancel: () => void }) {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { myUsername } = useMyProfile();
  const { data: follows } = useListFollows();
  const createChallenge = useCreateChallenge();

  const today = format(utcToday(), "yyyy-MM-dd");
  const [name, setName] = useState<string>("");
  const [startDate, setStartDate] = useState<string>(today);
  const [endDate, setEndDate] = useState<string>(
    format(addDays(utcToday(), 29), "yyyy-MM-dd"),
  );
  const [goal, setGoal] = useState<string>("");
  const [friends, setFriends] = useState<string[]>([]);

  const candidates = [
    ...new Set(follows?.map((f) => f.leetcodeUsername.toLowerCase())),
  ]
    .filter((u) => u !== myUsername)
    .sort();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    createChallenge.mutate(
      {
        data: {
          name,
          startDate,
          endDate,
          goal: goal ? Number(goal) : null,
          usernames: friends,
        },
      },
      {
        onSuccess: (challenge) => {
          queryClient.invalidateQueries({
            queryKey: getListChallengesQueryKey(),
          });
          setLocation(`/challenges/${challenge.id}`);
        },
        onError: (err) => {
          toast({
            title: "Failed to create the challenge",
            description: err.data?.error,
            variant: "destructive",
          });
        },
      },
    );
  };

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4"
      data-testid="form-create-challenge"
    >
      <div className="space-y-1.5">
        <Label htmlFor="challenge-name">Name</Label>
        <Input
          id="challenge-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="January race"
          maxLength={60}
          required
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="challenge-start">First day</Label>
          <Input
            id="challenge-start"
            type="date"
            className="[color-scheme:dark]"
            value={startDate}
            min={today}
            onChange={(e) => setStartDate(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="challenge-end">Last day</Label>
          <Input
            id="challenge-end"
            type="date"
            className="[color-scheme:dark]"
            value={endDate}
            min={startDate}
            onChange={(e) => setEndDate(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="challenge-goal">Goal per person (optional)</Label>
          <Input
            id="challenge-goal"
            type="number"
            min={1}
            max={1000}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="50 problems"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Days follow UTC, like LeetCode. Whoever solves the most problems wins.
      </p>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">
          Friends ({friends.length} of up to {MAX_FRIENDS})
        </legend>
        {follows && !candidates.length ? (
          <p className="text-sm text-muted-foreground">
            You can challenge people you follow.{" "}
            <Link href="/follows" className="text-primary hover:underline">
              Follow someone first
            </Link>
          </p>
        ) : (
          <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
            {candidates.map((username) => {
              const checked = friends.includes(username);
              return (
                <label
                  key={username}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/30"
                >
                  <Checkbox
                    checked={checked}
                    disabled={!checked && friends.length >= MAX_FRIENDS}
                    onCheckedChange={() =>
                      setFriends(
                        checked
                          ? friends.filter((f) => f !== username)
                          : [...friends, username],
                      )
                    }
                    data-testid={`checkbox-friend-${username}`}
                  />
                  <span className="truncate">{username}</span>
                </label>
              );
            })}
          </div>
        )}
      </fieldset>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={!friends.length || createChallenge.isPending}
          data-testid="button-create-challenge"
        >
          {createChallenge.isPending ? "Creating…" : "Create challenge"}
        </Button>
      </div>
    </form>
  );
}
