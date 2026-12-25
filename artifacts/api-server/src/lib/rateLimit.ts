import { rateLimit } from "express-rate-limit";
import type { Request } from "express";

/**
 * Per-user rate limits. Use after requireAuth, which sets req.userId.
 *
 * Counts live in memory, which is right for the single API process we run.
 * Running several processes would need a shared store (e.g. Redis).
 */
const perUser = {
  windowMs: 10 * 60 * 1_000,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req: Request): string => (req as any).userId as string,
  message: { error: "Too many requests. Please try again in a few minutes." },
} as const;

/**
 * For routes that call LeetCode on the user's behalf. All of them share one
 * budget, because they all spend the same LeetCode rate limit as the poller.
 * Set res.locals.cachedProfile first to let a request through without counting.
 */
export const leetcodeLimiter = rateLimit({
  ...perUser,
  limit: 30,
  skip: (_req, res) => Boolean(res.locals.cachedProfile),
});

/** For creating challenges, which notifies other people. */
export const challengeLimiter = rateLimit({ ...perUser, limit: 10 });

/** For saving and testing push subscriptions. */
export const pushLimiter = rateLimit({ ...perUser, limit: 20 });
