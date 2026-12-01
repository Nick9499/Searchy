import { ALLOWED_CHAT_MODEL_IDS } from '@/constants/chat.constant';
import z from 'zod';

export const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1, 'Message content cannot be empty'),
});

export const chatRequestSchema = z.object({
  conversationId: z.uuid('Invalid conversation ID').optional(),
  messages: z
    .array(chatMessageSchema)
    .min(1, 'At least one message is required'),
  enableWebSearch: z.boolean().default(true),
  model: z.enum(ALLOWED_CHAT_MODEL_IDS).default('auto'),
});

export const conversationIdParamsSchema = z.object({
  id: z.uuid('Invalid conversation ID'),
});

export const conversationIdParamConfig = z.object({
  params: conversationIdParamsSchema,
});

export const renameConversationBodySchema = z.object({
  title: z.string().min(1, 'Title cannot be empty').max(120),
});

export const renameConversationConfig = z.object({
  params: conversationIdParamsSchema,
  body: renameConversationBodySchema,
});

export type ChatRequestInput = z.infer<typeof chatRequestSchema>;
export type ConversationIdParamInput = z.infer<
  typeof conversationIdParamsSchema
>;
export type RenameConversationInput = z.infer<
  typeof renameConversationBodySchema
>;
