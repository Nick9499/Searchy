import { UnauthorizedError } from '@/errors/app.error';
import type { AuthRequest } from '@/types';
import { aiUsageQuerySchema } from '@/validators/aiUsage.validator';
import * as aiUsageService from '@/services/aiUsage.service';
import type { Response } from 'express';

export const getAiUsage = async (req: AuthRequest, res: Response) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const { limit, page, range } = aiUsageQuerySchema.parse(req.query);

  const usage = await aiUsageService.getUserAiUsage(req.userId, {
    limit,
    page,
    range,
  });

  res.json(usage);
};
