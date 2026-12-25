import { useState } from "react";
import { Link } from "wouter";
import { Plus } from "lucide-react";
import { useListChallenges } from "@workspace/api-client-react";
import { ChallengeStandings } from "@/components/ChallengeStandings";
import { CreateChallengeForm } from "@/components/CreateChallengeForm";
import { Navbar } from "@/components/Navbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDates, STATUS_LABEL } from "@/lib/challenge";

export default function ChallengesPage() {
  const { data: challenges, isLoading, isError } = useListChallenges();
  const [creating, setCreating] = useState<boolean>(false);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="mx-auto max-w-3xl px-4 py-6 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Challenges</h1>
            <p className="text-sm text-muted-foreground">
              Most problems solved by the end date wins.
            </p>
          </div>
          {!creating && (
            <Button
              size="sm"
              onClick={() => setCreating(true)}
              data-testid="button-new-challenge"
            >
              <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
              New challenge
            </Button>
          )}
        </div>

        {creating && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">New challenge</CardTitle>
            </CardHeader>
            <CardContent>
              <CreateChallengeForm onCancel={() => setCreating(false)} />
            </CardContent>
          </Card>
        )}

        {isLoading ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : isError ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            Could not load your challenges. Please try again.
          </p>
        ) : !challenges?.length ? (
          !creating && (
            <p className="py-16 text-center text-sm text-muted-foreground">
              No challenges yet. Start one with people you follow.
            </p>
          )
        ) : (
          challenges.map((challenge) => (
            <Card
              key={challenge.id}
              data-testid={`challenge-card-${challenge.id}`}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <CardTitle className="min-w-0 text-base">
                    <Link
                      href={`/challenges/${challenge.id}`}
                      className="break-words hover:text-primary transition-colors"
                    >
                      {challenge.name}
                    </Link>
                  </CardTitle>
                  <Badge
                    variant={
                      challenge.status === "active" ? "default" : "secondary"
                    }
                    className="shrink-0"
                  >
                    {STATUS_LABEL[challenge.status]}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDates(challenge)}
                </p>
              </CardHeader>
              <CardContent>
                <ChallengeStandings challenge={challenge} />
              </CardContent>
            </Card>
          ))
        )}
      </main>
    </div>
  );
}
