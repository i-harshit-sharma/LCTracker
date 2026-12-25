import { useMemo } from "react";
import { Link, useLocation, useParams } from "wouter";
import { ArrowLeft } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListChallengesQueryKey,
  useDeleteChallenge,
  useGetChallenge,
  useLeaveChallenge,
} from "@workspace/api-client-react";
import { ChallengeChart } from "@/components/ChallengeChart";
import { ChallengeStandings } from "@/components/ChallengeStandings";
import { Navbar } from "@/components/Navbar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import {
  formatDates,
  formatDeadline,
  participantColors,
  STATUS_LABEL,
} from "@/lib/challenge";

export default function ChallengePage() {
  const id = Number(useParams<{ id: string }>().id);
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { data: challenge, isLoading } = useGetChallenge(id);
  const deleteChallenge = useDeleteChallenge();
  const leaveChallenge = useLeaveChallenge();
  const colors = useMemo(
    () => (challenge ? participantColors(challenge) : {}),
    [challenge],
  );

  const isCreator = challenge?.isCreator;
  const removal = isCreator ? deleteChallenge : leaveChallenge;
  const onRemove = () => {
    removal.mutate(
      { id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getListChallengesQueryKey(),
          });
          setLocation("/challenges");
        },
        onError: (err) => {
          toast({
            title: `Failed to ${isCreator ? "delete" : "leave"} the challenge`,
            description: err.data?.error,
            variant: "destructive",
          });
        },
      },
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="mx-auto max-w-3xl px-4 py-6 space-y-6">
        <Link
          href="/challenges"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          All challenges
        </Link>

        {isLoading ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : !challenge ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            Challenge not found.
          </p>
        ) : (
          <>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 break-words text-2xl font-bold">
                  {challenge.name}
                </h1>
                <Badge
                  variant={
                    challenge.status === "active" ? "default" : "secondary"
                  }
                >
                  {STATUS_LABEL[challenge.status]}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {formatDates(challenge)}
                {(challenge.status === "upcoming" ||
                  challenge.status === "active") &&
                  ` · ${formatDeadline(challenge)}`}
              </p>
            </div>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Problems solved</CardTitle>
                {challenge.status === "counting" && (
                  <p className="text-xs text-muted-foreground">
                    Time is up. The last solves are still being collected.
                  </p>
                )}
              </CardHeader>
              <CardContent className="space-y-6">
                <ChallengeStandings
                  challenge={challenge}
                  colors={challenge.status === "upcoming" ? undefined : colors}
                />
                {challenge.status !== "upcoming" && (
                  <ChallengeChart challenge={challenge} colors={colors} />
                )}
              </CardContent>
            </Card>

            {(isCreator || challenge.status !== "finished") && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/30"
                    disabled={removal.isPending}
                    data-testid="button-remove-challenge"
                  >
                    {isCreator ? "Delete challenge" : "Leave challenge"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {isCreator
                        ? "Delete this challenge?"
                        : "Leave this challenge?"}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {isCreator
                        ? "It disappears for everyone taking part. This can't be undone."
                        : "You won't be able to rejoin."}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={onRemove}
                      data-testid="button-confirm-remove"
                    >
                      {isCreator ? "Delete" : "Leave"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </>
        )}
      </main>
    </div>
  );
}
