import {
  chatWithAi,
  deleteConversation,
  getConversation,
  listAvailableModels,
  listConversations,
  renameConversation,
} from '@/controllers/chat.controller';
import { authenticate } from '@/middlewares/auth.middleware';
import { validate } from '@/middlewares/validate.middleware';
import {
  chatRequestSchema,
  conversationIdParamConfig,
  renameConversationConfig,
} from '@/validators/chat.validator';
import { Router } from 'express';

const router = Router();

router.use(authenticate);

router.post('/', validate(chatRequestSchema), chatWithAi);

router.get('/conversations', listConversations);
router.get(
  '/conversations/:id',
  validate(conversationIdParamConfig),
  getConversation,
);
router.patch(
  '/conversations/:id',
  validate(renameConversationConfig),
  renameConversation,
);
router.delete(
  '/conversations/:id',
  validate(conversationIdParamConfig),
  deleteConversation,
);

router.get('/models', listAvailableModels);

export default router;
