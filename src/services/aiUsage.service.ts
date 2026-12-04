import { logger } from '@/config/logger';
import { db } from '@/db';
import { aiUsageLogs } from '@/db/schema';
import type {
  AiUsageBreakdownItem,
  AiUsageDailyPoint,
  AiUsageModelBreakdownItem,
  AiUsageRange,
  AiUsageSummary,
  RecordAiUsageInput,
} from '@/types';
import { and, count, desc, eq, gte } from 'drizzle-orm';

const RANGE_DAYS: Record<AiUsageRange, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

const toDateKey = (date: Date) => date.toISOString().slice(0, 10);

const getDaysAgo = (days: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return d;
};

export const recordAiUsage = async (input: RecordAiUsageInput) => {
  await recordAiUsageBatch([input]);
};

export const recordAiUsageBatch = async (inputs: RecordAiUsageInput[]) => {
  if (inputs.length === 0) return;

  try {
    await db.insert(aiUsageLogs).values(
      inputs.map((item) => ({
        userId: item.userId,
        orgId: item.orgId,
        conversationId: item.conversationId ?? null,
        feature: item.feature,
        model: item.model,
        provider: item.provider,
        status: item.status,
        latencyMs: item.latencyMs ?? null,
        metadata: item.metadata ?? null,
      })),
    );
  } catch (err) {
    logger.warn({ err }, 'Failed to record AI usage log');
  }
};

export const getUserAiUsage = async (
  userId: string,
  {
    limit = 20,
    page = 1,
    range = '30d',
  }: { range?: AiUsageRange; page?: number; limit?: number },
) => {
  const days = RANGE_DAYS[range];
  const startDate = getDaysAgo(days);
  const todayKey = toDateKey(new Date());
  const weekStart = getDaysAgo(7);

  const rangeFilter = and(
    eq(aiUsageLogs.userId, userId),
    gte(aiUsageLogs.createdAt, startDate),
  );

  const [logsInRange, [{ total: totalLogsCount }], recentLogs] =
    await Promise.all([
      db
        .select({
          feature: aiUsageLogs.feature,
          model: aiUsageLogs.model,
          provider: aiUsageLogs.provider,
          status: aiUsageLogs.status,
          latencyMs: aiUsageLogs.latencyMs,
          createdAt: aiUsageLogs.createdAt,
        })
        .from(aiUsageLogs)
        .where(rangeFilter),
      db.select({ total: count() }).from(aiUsageLogs).where(rangeFilter),
      db
        .select({
          id: aiUsageLogs.id,
          conversationId: aiUsageLogs.conversationId,
          feature: aiUsageLogs.feature,
          model: aiUsageLogs.model,
          provider: aiUsageLogs.provider,
          status: aiUsageLogs.status,
          latencyMs: aiUsageLogs.latencyMs,
          metadata: aiUsageLogs.metadata,
          createdAt: aiUsageLogs.createdAt,
        })
        .from(aiUsageLogs)
        .where(rangeFilter)
        .orderBy(desc(aiUsageLogs.createdAt))
        .limit(limit)
        .offset((page - 1) * limit),
    ]);

  const dailyMap = new Map<string, AiUsageDailyPoint>();

  for (let i = 0; i < days; i++) {
    const d = new Date(startDate);
    d.setUTCDate(startDate.getUTCDate() + i);
    const key = toDateKey(d);
    dailyMap.set(key, { date: key, total: 0, chat: 0, tools: 0 });
  }

  const featureCounts = new Map<string, number>();
  const modelCounts = new Map<string, AiUsageModelBreakdownItem>();

  let todayRequests = 0;
  let weekRequests = 0;
  let successCount = 0;
  let latencySum = 0;
  let latencyCount = 0;

  for (const row of logsInRange) {
    const dateKey = toDateKey(row.createdAt);
    const point = dailyMap.get(dateKey);

    if (point) {
      point.total += 1;
      if (row.feature === 'chat') {
        point.chat += 1;
      } else {
        point.tools += 1;
      }
    }

    if (dateKey === todayKey) todayRequests += 1;
    if (row.createdAt >= weekStart) weekRequests += 1;
    if (row.status === 'success') successCount += 1;

    if (row.latencyMs !== null) {
      latencySum += row.latencyMs;
      latencyCount += 1;
    }

    featureCounts.set(row.feature, (featureCounts.get(row.feature) ?? 0) + 1);

    const modelKey = `${row.provider}:${row.model}`;
    const existingModel = modelCounts.get(modelKey);

    if (existingModel) {
      existingModel.count += 1;
    } else {
      modelCounts.set(modelKey, {
        model: row.model,
        provider: row.provider,
        count: 1,
      });
    }
  }

  const byFeature: AiUsageBreakdownItem[] = [...featureCounts.entries()]
    .map(([name, itemCount]) => ({ name, count: itemCount }))
    .sort((a, b) => b.count - a.count);

  const byModel: AiUsageModelBreakdownItem[] = [...modelCounts.values()].sort(
    (a, b) => b.count - a.count,
  );

  const totalRequests = logsInRange.length;
  const summary: AiUsageSummary = {
    totalRequests,
    todayRequests,
    weekRequests,
    successRate:
      totalRequests > 0
        ? Math.round((successCount / totalRequests) * 100)
        : 100,
    avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
    topFeature: byFeature[0]?.name ?? null,
    topModel: byModel[0]?.model ?? null,
  };

  return {
    range,
    summary,
    dailySeries: [...dailyMap.values()],
    byFeature,
    byModel,
    recentLogs,
    pagination: {
      page,
      limit,
      total: totalLogsCount,
      totalPages: Math.max(1, Math.ceil(totalLogsCount / limit)),
    },
  };
};
