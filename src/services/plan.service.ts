import { PLAN_CONFIGS } from '@/constants/plan.constant';
import { db } from '@/db';
import { aiUsageLogs, organizations, subscriptions } from '@/db/schema';
import {
  ForbiddenError,
  NotFoundError,
  TooManyRequestError,
} from '@/errors/app.error';
import type {
  SubscriptionPlan,
  SubscriptionStatus,
  UsageWindowStatus,
  UserAiLimitsResponse,
} from '@/types/plan.types';
import { and, count, eq, gte } from 'drizzle-orm';

const getDailyWindow = () => {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);

  const resetAt = new Date(start);
  resetAt.setUTCDate(start.getUTCDate() + 1);

  return { start, resetAt };
};

const getWeeklyWindow = () => {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);

  const dayOfWeek = start.getUTCDay();
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  start.setUTCDate(start.getUTCDate() - diffToMonday);

  const resetsAt = new Date(start);
  resetsAt.setUTCDate(start.getUTCDate() + 7);

  return { start, resetsAt };
};

const buildWindowStatus = (
  used: number,
  limit: number,
  resetsAt: Date,
): UsageWindowStatus => ({
  used,
  limit,
  remaining: Math.max(limit - used, 0),
  percentage: limit > 0 ? Math.min(Math.round((used / limit) * 100), 100) : 100,
  resetsAt: resetsAt.toISOString(),
});

export const getOrgSubscription = async (
  orgId: string,
): Promise<{ plan: SubscriptionPlan; status: SubscriptionStatus }> => {
  const [sub] = await db
    .select({
      plan: subscriptions.plan,
      status: subscriptions.status,
    })
    .from(subscriptions)
    .where(eq(subscriptions.orgId, orgId))
    .limit(1);

  if (!sub) {
    return { plan: 'free', status: 'active' };
  }

  const isEntitled = sub.status === 'active' || sub.status === 'trialing';
  return {
    plan: isEntitled ? sub.plan : 'free',
    status: sub.status,
  };
};

export const getUserAiLimits = async (
  userId: string,
  orgId: string,
): Promise<UserAiLimitsResponse> => {
  const dailyWindow = getDailyWindow();
  const weeklyWindow = getWeeklyWindow();

  const [{ plan, status }, [dailyResult], [weeklyResult]] = await Promise.all([
    getOrgSubscription(orgId),
    db
      .select({ total: count() })
      .from(aiUsageLogs)
      .where(
        and(
          eq(aiUsageLogs.userId, userId),
          eq(aiUsageLogs.feature, 'chat'),
          eq(aiUsageLogs.status, 'success'),
          gte(aiUsageLogs.createdAt, dailyWindow.start),
        ),
      ),
    db
      .select({ total: count() })
      .from(aiUsageLogs)
      .where(
        and(
          eq(aiUsageLogs.userId, userId),
          eq(aiUsageLogs.feature, 'chat'),
          eq(aiUsageLogs.status, 'success'),
          gte(aiUsageLogs.createdAt, weeklyWindow.start),
        ),
      ),
  ]);

  const config = PLAN_CONFIGS[plan];

  return {
    plan: config.id,
    planLabel: config.label,
    status,
    daily: buildWindowStatus(
      dailyResult?.total ?? 0,
      config.dailyChatLimit,
      dailyWindow.resetAt,
    ),
    weekly: buildWindowStatus(
      weeklyResult?.total ?? 0,
      config.weeklyChatLimit,
      weeklyWindow.resetsAt,
    ),
    allowedModels: config.allowedModels,
  };
};

export const assertWithinAiLimits = async (
  userId: string,
  orgId: string,
  requestModel?: string,
) => {
  const limits = await getUserAiLimits(userId, orgId);

  if (
    requestModel &&
    requestModel !== 'auto' &&
    !limits.allowedModels.includes(requestModel)
  ) {
    throw new ForbiddenError(
      `Model ${requestModel} requires a Pro or a Team plan `,
    );
  }

  if (limits.daily.used >= limits.daily.limit) {
    throw new TooManyRequestError(
      `Daily Ai limit reached (${limits.daily.used}/${limits.daily.limit}). Resets at ${limits.daily.resetsAt} `,
      {
        code: 'AI_LIMIT_EXCEEDED',
        window: 'daily',
        plan: limits.plan,
        resetsAt: limits.daily.resetsAt,
      },
    );
  }

  if (limits.weekly.used >= limits.weekly.limit) {
    throw new TooManyRequestError(
      `Weekly Ai limit reached (${limits.weekly.used}/${limits.weekly.limit}). Resets at ${limits.weekly.resetsAt} `,
      {
        code: 'AI_LIMIT_EXCEEDED',
        window: 'weekly',
        plan: limits.plan,
        resetsAt: limits.weekly.resetsAt,
      },
    );
  }

  return limits;
};

export const updateOrgPlan = async (
  orgId: string,
  plan: SubscriptionPlan,
  status: SubscriptionStatus = 'active',
) => {
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);

  if (!org) {
    throw new NotFoundError('Organization not found');
  }

  const now = new Date();
  const [updated] = await db
    .insert(subscriptions)
    .values({
      orgId,
      plan,
      status,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: subscriptions.orgId,
      set: {
        plan,
        status,
        updatedAt: now,
      },
    })
    .returning();

  return updated;
};
