import { getAiLimits, getAiUsage } from '@/controllers/aiUsage.controller';
import { authenticate } from '@/middlewares/auth.middleware';
import { validate } from '@/middlewares/validate.middleware';
import { aiUsageQueryConfig } from '@/validators/aiUsage.validator';
import { Router } from 'express';

const router = Router();

router.use(authenticate);

router.get('/usage', validate(aiUsageQueryConfig), getAiUsage);
router.get('/limits', getAiLimits);

export default router;
