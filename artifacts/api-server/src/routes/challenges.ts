/**
 * challenges.ts — REST routes for challenges
 *
 * GET    /api/challenges            challenges the user created or takes part in
 * POST   /api/challenges            create one with people the user follows
 * GET    /api/challenges/:id        one challenge, with solves per day
 * DELETE /api/challenges/:id        delete it (creator only)
 * POST   /api/challenges/:id/leave  leave it (everyone else)
 */

import { Router, type IRouter } from "express";

import {
  db,
  challengesTable,
  challengeParticipantsTable,
  followsTable,
  userPreferencesTable,
  and,
  desc,
  eq,
  inArray,
  isNull,
  or,
  type Challenge,
} from "@workspace/db";
import {
  ChallengeParams,
  CreateChallengeBody,
  GetChallengeResponse,
  ListChallengesResponse,
  ListChallengesResponseItem,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import {
  getDailySolves,
  getStandings,
  notifyParticipants,
  type Standing,
} from "../lib/challenges";
import { challengeLimiter } from "../lib/rateLimit";
import { DAY_MS } from "../lib/streak";
import posthog from "../lib/posthog";

const router: IRouter = Router();

const MAX_OPEN_CHALLENGES = 10;
const MAX_DAYS = 366;

const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

/** The user's own LeetCode username, if they have verified it. */
async function getVerifiedUsername(userId: string): Promise<string | null> {
  const [prefs] = await db
    .select({ username: userPreferencesTable.leetcodeUsername })
    .from(userPreferencesTable)
    .where(
      and(
        eq(userPreferencesTable.userId, userId),
        eq(userPreferencesTable.isVerified, true),
      ),
    )
    .limit(1);
  return prefs?.username ?? null;
}

/** The user's challenges, or just the one with `id`. */
async function findChallenges(
  userId: string,
  id?: number,
): Promise<Challenge[]> {
  const username = await getVerifiedUsername(userId);
  const joined = username
    ? await db
        .select({ id: challengeParticipantsTable.challengeId })
        .from(challengeParticipantsTable)
        .where(eq(challengeParticipantsTable.leetcodeUsername, username))
    : [];
  return db
    .select()
    .from(challengesTable)
    .where(
      and(
        or(
          eq(challengesTable.creatorUserId, userId),
          inArray(
            challengesTable.id,
            joined.map((j) => j.id),
          ),
        ),
        id === undefined ? undefined : eq(challengesTable.id, id),
      ),
    )
    .orderBy(desc(challengesTable.endsAt), desc(challengesTable.id))
    .limit(50);
}

function toResponse(
  challenge: Challenge,
  userId: string,
  standings: Standing[] = [],
) {
  const now = new Date();
  const status = challenge.finishedAt
    ? "finished"
    : now < challenge.startsAt
      ? "upcoming"
      : now < challenge.endsAt
        ? "active"
        : "counting";
  return {
    id: challenge.id,
    name: challenge.name,
    goal: challenge.goal,
    startDate: isoDate(challenge.startsAt),
    endDate: isoDate(new Date(challenge.endsAt.getTime() - DAY_MS)),
    status,
    isCreator: challenge.creatorUserId === userId,
    standings,
  };
}

router.get("/challenges", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as any).userId as string;
  const challenges = await findChallenges(userId);
  const standings = await getStandings(challenges.map((c) => c.id));
  res.json(
    ListChallengesResponse.parse(
      challenges.map((c) => toResponse(c, userId, standings.get(c.id))),
    ),
  );
});

router.post(
  "/challenges",
  requireAuth,
  challengeLimiter,
  async (req, res): Promise<void> => {
    const userId = (req as any).userId as string;

    const parsed = CreateChallengeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].message });
      return;
    }
    const { name, goal, startDate, endDate } = parsed.data;
    const startsAt = new Date(startDate);
    const endsAt = new Date(new Date(endDate).getTime() + DAY_MS);
    if (startDate < isoDate(new Date())) {
      res.status(400).json({ error: "The start date is in the past" });
      return;
    }
    if (endsAt.getTime() - startsAt.getTime() > MAX_DAYS * DAY_MS) {
      res.status(400).json({ error: "A challenge can last up to a year" });
      return;
    }

    const me = await getVerifiedUsername(userId);
    if (!me) {
      res.status(403).json({ error: "Verify your LeetCode username first" });
      return;
    }

    // Followed people only: their solves are tracked, and strangers can't be added
    const follows = await db
      .select({ username: followsTable.leetcodeUsername })
      .from(followsTable)
      .where(eq(followsTable.userId, userId));
    const followed = new Set(follows.map((f) => f.username.toLowerCase()));
    const others = [...new Set(parsed.data.usernames)].filter((u) => u !== me);
    const stranger = others.find((u) => !followed.has(u));
    if (stranger || !others.length) {
      res.status(400).json({
        error: stranger
          ? `You don't follow ${stranger}`
          : "Pick at least one other person",
      });
      return;
    }

    const open = await db
      .select({ id: challengesTable.id })
      .from(challengesTable)
      .where(
        and(
          eq(challengesTable.creatorUserId, userId),
          isNull(challengesTable.finishedAt),
        ),
      );
    if (open.length >= MAX_OPEN_CHALLENGES) {
      res.status(409).json({
        error: `You already have ${MAX_OPEN_CHALLENGES} open challenges`,
      });
      return;
    }

    const challenge = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(challengesTable)
        .values({
          name,
          goal: goal ?? null,
          startsAt,
          endsAt,
          creatorUserId: userId,
        })
        .returning();
      await tx.insert(challengeParticipantsTable).values(
        [me, ...others].map((leetcodeUsername) => ({
          challengeId: created.id,
          leetcodeUsername,
        })),
      );
      return created;
    });

    notifyParticipants(
      challenge,
      others,
      me,
      () => `${me} added you to the challenge "${name}"`,
    ).catch((err) =>
      req.log.error(
        { err, challengeId: challenge.id },
        "Failed to announce new challenge",
      ),
    );

    const standings = await getStandings([challenge.id]);
    res
      .status(201)
      .json(
        ListChallengesResponseItem.parse(
          toResponse(challenge, userId, standings.get(challenge.id)),
        ),
      );

    posthog.capture({
      distinctId: userId,
      event: "Challenge Created",
      properties: { participants: others.length + 1, hasGoal: goal != null },
    });
  },
);

router.get("/challenges/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as any).userId as string;
  const params = ChallengeParams.safeParse(req.params);
  const [challenge] = params.success
    ? await findChallenges(userId, params.data.id)
    : [];
  if (!challenge) {
    res.status(404).json({ error: "Challenge not found" });
    return;
  }

  const [standings, dailySolves] = await Promise.all([
    getStandings([challenge.id]),
    getDailySolves(challenge),
  ]);
  res.json(
    GetChallengeResponse.parse({
      ...toResponse(challenge, userId, standings.get(challenge.id)),
      dailySolves,
    }),
  );
});

router.delete(
  "/challenges/:id",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = (req as any).userId as string;
    const params = ChallengeParams.safeParse(req.params);
    const [deleted] = params.success
      ? await db
          .delete(challengesTable)
          .where(
            and(
              eq(challengesTable.id, params.data.id),
              eq(challengesTable.creatorUserId, userId),
            ),
          )
          .returning({ id: challengesTable.id })
      : [];
    if (!deleted) {
      res.status(404).json({ error: "Challenge not found" });
      return;
    }
    res.sendStatus(204);
  },
);

router.post(
  "/challenges/:id/leave",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = (req as any).userId as string;
    const params = ChallengeParams.safeParse(req.params);
    const [challenge] = params.success
      ? await findChallenges(userId, params.data.id)
      : [];
    const me = await getVerifiedUsername(userId);
    if (!challenge || !me) {
      res.status(404).json({ error: "Challenge not found" });
      return;
    }
    if (challenge.creatorUserId === userId || challenge.finishedAt) {
      res.status(409).json({
        error: challenge.finishedAt
          ? "This challenge is over"
          : "You created this challenge. Delete it instead.",
      });
      return;
    }
    await db
      .delete(challengeParticipantsTable)
      .where(
        and(
          eq(challengeParticipantsTable.challengeId, challenge.id),
          eq(challengeParticipantsTable.leetcodeUsername, me),
        ),
      );
    res.sendStatus(204);
  },
);

export default router;
