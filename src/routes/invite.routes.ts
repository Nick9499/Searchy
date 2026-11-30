import {
  acceptInvite,
  inviteToOrg,
  listOrgInvites,
  revokeInvite,
} from '@/controllers/invite.controller';
import { authenticate, requireOrgAdmin } from '@/middlewares/auth.middleware';
import { verifyBotProtection } from '@/middlewares/botProtection.middleware';
import { authLimiter } from '@/middlewares/rateLimiter.middleware';
import { validate } from '@/middlewares/validate.middleware';
import {
  acceptInviteSchema,
  createInviteSchema,
  inviteIdParamConfig,
} from '@/validators/invite.validator';
import { Router } from 'express';

const router = Router();

router.post(
  '/accept',
  authLimiter,
  verifyBotProtection,
  validate(acceptInviteSchema),
  acceptInvite,
);

router.use(authenticate, requireOrgAdmin);

router.get('/', listOrgInvites);
router.post('/', validate(createInviteSchema), inviteToOrg);
router.delete('/:inviteId', validate(inviteIdParamConfig), revokeInvite);

export default router;
