import * as zod from "zod";

/**
 * LeetCode usernames ignore case, so we store and look them up in lowercase.
 * Use this for every username that comes from a client.
 */
const leetcodeUsernameInput = zod.coerce.string().trim().toLowerCase();

/**
 * Health check
 */
export const HealthCheckResponse = zod.object({
  status: zod.string(),
  version: zod.string().optional(),
});

/**
 * Follow schemas
 */
export const ListFollowsResponseItem = zod.object({
  id: zod.number(),
  userId: zod.string(),
  leetcodeUsername: zod.string(),
  displayName: zod.string().nullish(),
  avatarUrl: zod.string().nullish(),
  totalSolved: zod.number().nullish(),
  lastPolledAt: zod.string().nullish(),
  createdAt: zod.string(),
});
export const ListFollowsResponse = zod.array(ListFollowsResponseItem);

export const CreateFollowBody = zod.object({
  leetcodeUsername: zod.string().trim().toLowerCase().min(1),
});

export const DeleteFollowParams = zod.object({
  id: zod.coerce.number(),
});

/**
 * Notifications schemas
 */
export const ListNotificationsQueryParams = zod.object({
  unreadOnly: zod.coerce.boolean().optional(),
});

export const ListNotificationsResponseItem = zod.object({
  id: zod.number(),
  userId: zod.string(),
  message: zod.string(),
  type: zod.string(),
  leetcodeUsername: zod.string().nullish(),
  problemTitle: zod.string().nullish(),
  problemSlug: zod.string().nullish(),
  difficulty: zod.string().nullish(),
  submissionId: zod.string().nullish(),
  read: zod.boolean(),
  solvedAt: zod.string().nullish(),
  createdAt: zod.string(),
});
export const ListNotificationsResponse = zod.array(
  ListNotificationsResponseItem,
);

export const MarkAllNotificationsReadResponse = zod.object({
  success: zod.boolean(),
});

export const MarkNotificationReadParams = zod.object({
  id: zod.coerce.number(),
});

export const MarkNotificationReadResponse = zod.object({
  id: zod.number(),
  userId: zod.string(),
  message: zod.string(),
  type: zod.string(),
  leetcodeUsername: zod.string().nullish(),
  problemTitle: zod.string().nullish(),
  problemSlug: zod.string().nullish(),
  difficulty: zod.string().nullish(),
  submissionId: zod.string().nullish(),
  read: zod.boolean(),
  solvedAt: zod.string().nullish(),
  createdAt: zod.string(),
});

/**
 * Activity schemas
 */
export const ListActivityQueryParams = zod.object({
  limit: zod.coerce.number().optional(),
  myUsername: leetcodeUsernameInput.optional(),
});

export const ListActivityResponseItem = zod
  .object({
    id: zod.number(),
    leetcodeUsername: zod.string(),
    problemSlug: zod.string(),
    problemTitle: zod.string(),
    difficulty: zod.string(),
    solvedAt: zod.string(),
    titleSlug: zod.string().nullish(),
    submissionId: zod.string().nullish(),
  })
  .and(
    zod.object({
      avatarUrl: zod.string().nullish(),
      displayName: zod.string().nullish(),
    }),
  );
export const ListActivityResponse = zod.array(ListActivityResponseItem);

export const GetActivityStatsResponse = zod.object({
  solvedToday: zod.number(),
  solvedThisWeek: zod.number(),
  topDifficulty: zod.string(),
  mostActiveUser: zod.string().nullish(),
  mostActiveDisplayName: zod.string().nullish(),
});

export const GetLeaderboardQueryParams = zod.object({
  scope: zod.enum(["following", "global"]).optional(),
  period: zod.coerce.string().optional(),
});

export const GetLeaderboardResponseItem = zod.object({
  leetcodeUsername: zod.string(),
  displayName: zod.string().nullish(),
  avatarUrl: zod.string().nullish(),
  solvedInPeriod: zod.number(),
  totalSolved: zod.number().nullish(),
  lastSolvedAt: zod.coerce
    .date()
    .nullish()
    .describe("ISO timestamp of the user's most recent accepted submission"),
  avgTimeBetweenSolves: zod
    .number()
    .nullish()
    .describe("Average hours between consecutive accepted submissions"),
  currentStreak: zod.number(),
});
export const GetLeaderboardResponse = zod.array(GetLeaderboardResponseItem);

/**
 * Preferences schemas
 */
export const GetPreferencesResponse = zod.object({
  userId: zod.string(),
  emailEnabled: zod.boolean(),
  digestHour: zod.number(),
  digestMinute: zod.number(),
  lastDigestAt: zod.string().nullish(),
  updatedAt: zod.string(),
  leetcodeUsername: zod.string().nullish(),
  isVerified: zod.boolean().optional(),
  verificationToken: zod.string().nullish(),
  onboardingCompleted: zod.boolean().optional(),
  streakReminderHour: zod.number().nullish(),
});

export const UpdatePreferencesBody = zod.object({
  emailEnabled: zod.boolean().optional(),
  digestHour: zod.number().optional(),
  digestMinute: zod.number().optional(),
  leetcodeUsername: zod.string().nullish(),
  onboardingCompleted: zod.boolean().optional(),
  streakReminderHour: zod.number().int().min(0).max(23).nullish(),
});

export const UpdatePreferencesResponse = zod.object({
  userId: zod.string(),
  emailEnabled: zod.boolean(),
  digestHour: zod.number(),
  digestMinute: zod.number(),
  lastDigestAt: zod.string().nullish(),
  updatedAt: zod.string(),
  leetcodeUsername: zod.string().nullish(),
  isVerified: zod.boolean().optional(),
  verificationToken: zod.string().nullish(),
  onboardingCompleted: zod.boolean().optional(),
  streakReminderHour: zod.number().nullish(),
});

export const VerifyLeetcodeUsernameResponse = zod.object({
  userId: zod.string(),
  emailEnabled: zod.boolean(),
  digestHour: zod.number(),
  digestMinute: zod.number(),
  lastDigestAt: zod.string().nullish(),
  updatedAt: zod.string(),
  leetcodeUsername: zod.string().nullish(),
  isVerified: zod.boolean().optional(),
  verificationToken: zod.string().nullish(),
  onboardingCompleted: zod.boolean().optional(),
  streakReminderHour: zod.number().nullish(),
});

/**
 * Push notification schemas
 */
export const GetVapidPublicKeyResponse = zod.object({
  publicKey: zod.string(),
});

export const SavePushSubscriptionBody = zod.object({
  endpoint: zod.string(),
  p256dh: zod.string(),
  auth: zod.string(),
});

export const SavePushSubscriptionResponse = zod.object({
  success: zod.boolean(),
});

export const DeletePushSubscriptionBody = zod.object({
  endpoint: zod.string(),
});

export const DeletePushSubscriptionResponse = zod.object({
  success: zod.boolean(),
});

/**
 * Profile schemas
 */
export const GetLeetcodeProfileParams = zod.object({
  username: leetcodeUsernameInput.min(1),
});

export const GetLeetcodeProfileResponse = zod.object({
  leetcodeUsername: zod.string(),
  displayName: zod.string().nullish(),
  avatarUrl: zod.string().nullish(),
  totalSolved: zod.number().nullish(),
  easySolved: zod.number().nullish(),
  mediumSolved: zod.number().nullish(),
  hardSolved: zod.number().nullish(),
  recentProblems: zod.array(
    zod.object({
      id: zod.number(),
      leetcodeUsername: zod.string(),
      problemSlug: zod.string(),
      problemTitle: zod.string(),
      difficulty: zod.string(),
      solvedAt: zod.string(),
      titleSlug: zod.string().nullish(),
      submissionId: zod.string().nullish(),
    }),
  ),
  following: zod.array(
    zod.object({
      username: zod.string(),
      displayName: zod.string().nullish(),
      avatarUrl: zod.string().nullish(),
    }),
  ),
  streak: zod.object({
    current: zod.number(),
    longest: zod.number(),
    solvedToday: zod.boolean(),
  }),
});

export const GetDbProfileSummaryParams = zod.object({
  username: leetcodeUsernameInput.min(1),
});

export const GetDbProfileSummaryQueryParams = zod.object({
  period: zod.coerce.string().optional(),
});

export const GetDbProfileSummaryResponse = zod.object({
  leetcodeUsername: zod.string(),
  displayName: zod.string().nullish(),
  avatarUrl: zod.string().nullish(),
  totalSolved: zod.number().nullish(),
  solvedInPeriod: zod.number(),
  inDatabase: zod.boolean(),
  recentSlugs: zod.array(zod.string()).optional(),
  currentStreak: zod.number().optional(),
});

export const GetProfileHeatmapParams = zod.object({
  username: leetcodeUsernameInput.min(1),
});

export const GetProfileHeatmapResponseItem = zod.object({
  date: zod.string(),
  count: zod.number(),
});
export const GetProfileHeatmapResponse = zod.array(
  GetProfileHeatmapResponseItem,
);

export const SaveProfileToDbParams = zod.object({
  username: leetcodeUsernameInput.min(1),
});

export const SaveProfileToDbResponse = zod.object({
  leetcodeUsername: zod.string(),
  displayName: zod.string().nullish(),
  avatarUrl: zod.string().nullish(),
  totalSolved: zod.number().nullish(),
  solvedInPeriod: zod.number(),
  inDatabase: zod.boolean(),
  recentSlugs: zod.array(zod.string()).optional(),
  currentStreak: zod.number().optional(),
});

/**
 * Challenge schemas. Dates are UTC days as YYYY-MM-DD, both inclusive.
 */
export const ChallengeParams = zod.object({
  id: zod.coerce.number().int().positive(),
});

export const CreateChallengeBody = zod
  .object({
    name: zod
      .string()
      .trim()
      .min(1, "Give the challenge a name")
      .max(60, "The name can have up to 60 characters"),
    startDate: zod.string().date("Pick a start date"),
    endDate: zod.string().date("Pick an end date"),
    goal: zod
      .number()
      .int("The goal must be a whole number")
      .min(1, "The goal must be at least 1")
      .max(1000, "The goal can be up to 1000")
      .nullish(),
    /** People the creator follows. The creator always takes part. */
    usernames: zod
      .array(zod.string().trim().toLowerCase().min(1))
      .min(1, "Pick at least one other person")
      .max(7, "A challenge can have up to 8 people"),
  })
  .refine((c) => c.endDate >= c.startDate, "The end date is before the start");

export const ListChallengesResponseItem = zod.object({
  id: zod.number(),
  name: zod.string(),
  goal: zod.number().nullable(),
  startDate: zod.string(),
  endDate: zod.string(),
  status: zod
    .enum(["upcoming", "active", "counting", "finished"])
    .describe(
      '"counting": over, but the last solves are still being collected',
    ),
  isCreator: zod.boolean(),
  standings: zod.array(
    zod.object({
      leetcodeUsername: zod.string(),
      displayName: zod.string().nullable(),
      avatarUrl: zod.string().nullable(),
      solved: zod.number(),
      rank: zod.number(),
    }),
  ),
});
export const ListChallengesResponse = zod.array(ListChallengesResponseItem);

export const GetChallengeResponse = ListChallengesResponseItem.extend({
  dailySolves: zod.array(
    zod.object({
      date: zod.string(),
      leetcodeUsername: zod.string(),
      solved: zod.number(),
    }),
  ),
});
