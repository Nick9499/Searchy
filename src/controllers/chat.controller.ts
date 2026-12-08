import { logger } from '@/config/logger';
import { UnauthorizedError } from '@/errors/app.error';
import {
  getAvailableModels,
  streamChatResponse,
} from '@/services/chat.service';
import type { AuthRequest, ChatStreamEvent } from '@/types';
import type {
  ChatRequestInput,
  ConversationIdParamInput,
  RenameConversationInput,
} from '@/validators/chat.validator';
import type { Response } from 'express';
import * as chatHistoryService from '@/services/chatHistory.service';
import { assertWithinAiLimits } from '@/services/plan.service';

export const chatWithAi = async (
  req: AuthRequest<Record<string, never>, unknown, ChatRequestInput>,
  res: Response,
) => {
  if (!req.userId || !req.orgId) {
    throw new UnauthorizedError();
  }

  const { messages, enableWebSearch, conversationId, model } = req.body;

  await assertWithinAiLimits(req.userId, req.orgId, model);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const abortController = new AbortController();

  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const sendEvent = (event: ChatStreamEvent) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    await streamChatResponse({
      userId: req.userId,
      orgId: req.orgId,
      messages,
      enableWebSearch,
      conversationId,
      sendEvent,
      abortSignal: abortController.signal,
      model,
    });
  } catch (err) {
    if (!abortController.signal.aborted) {
      logger.error({ err }, 'AI chat stream failed');
      sendEvent({
        type: 'error',
        message: err instanceof Error ? err.message : 'AI chat failed',
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
};

export const listConversations = async (req: AuthRequest, res: Response) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const conversations = await chatHistoryService.listUserConversations(
    req.userId,
  );

  res.json({ conversations });
};

export const getConversation = async (
  req: AuthRequest<ConversationIdParamInput>,
  res: Response,
) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const data = await chatHistoryService.getConversationWithMessages(
    req.userId,
    req.params.id,
  );

  res.json(data);
};

export const renameConversation = async (
  req: AuthRequest<ConversationIdParamInput, unknown, RenameConversationInput>,
  res: Response,
) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const conversation = await chatHistoryService.renameConversation(
    req.userId,
    req.params.id,
    req.body.title,
  );

  res.json({ conversation });
};

export const deleteConversation = async (
  req: AuthRequest<ConversationIdParamInput>,
  res: Response,
) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const result = await chatHistoryService.deleteConversation(
    req.userId,
    req.params.id,
  );

  res.json(result);
};

export const listAvailableModels = (_req: AuthRequest, res: Response) => {
  const models = getAvailableModels();
  res.json({ models });
};
