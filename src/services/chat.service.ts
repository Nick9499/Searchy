import { env } from '@/config/env';
import {
  CHAT_MODEL_FAST,
  CHAT_MODEL_REASONING,
  CHAT_MODELS,
  COMPLEX_QUERY_PATTERN,
  HEARTBEAT_INTERVAL_MS,
  SYSTEM_PROMPT,
} from '@/constants/chat.constant';
import { BadRequestError } from '@/errors/app.error';
import type {
  ChatMessage,
  ChatSource,
  ChatStreamEvent,
  ChatToolCallRecord,
  StreamContext,
  TavilySearchResponse,
} from '@/types';
import {
  buildUserReadTools,
  buildUserWriteTools,
  buildWebSearchTools,
} from './chatTools.service';
import { google } from '@ai-sdk/google';
import { stepCountIs, streamText, type TextStreamPart, type ToolSet } from 'ai';
import { logger } from '@/config/logger';
import {
  getOrCreateConversation,
  saveChatMessage,
} from './chatHistory.service';
import { groq } from '@ai-sdk/groq';

export const getAvailableModels = () => {
  const hasGoogle = Boolean(env.GOOGLE_GENERATIVE_AI_API_KEY);
  const hasGroq = Boolean(env.GROQ_API_KEY);

  return CHAT_MODELS.filter((m) => {
    if (m.provider === 'auto') return hasGoogle || hasGroq;
    if (m.provider === 'google') return hasGoogle;
    if (m.provider === 'groq') return hasGroq;
    return false;
  });
};

const resolveModelInstane = (
  messages: ChatMessage[],
  requestModel?: string,
) => {
  const selectedId =
    requestModel && requestModel !== 'auto'
      ? requestModel
      : selectChatModel(messages);

  const meta = CHAT_MODELS.find((m) => m.id === selectedId);

  if (meta?.provider === 'groq') {
    if (!env.GROQ_API_KEY) {
      throw new BadRequestError(
        'Groq Api key is not configured (missing GROQ_API_KEY)',
      );
    }
    return { modelId: selectedId, model: groq(selectedId), isGoogle: false };
  }

  if (!env.GOOGLE_GENERATIVE_AI_API_KEY) {
    throw new BadRequestError(
      'AI chat is not configured (missing GOOGLE_GENERATIVE_AI_API_KEY)',
    );
  }
  return { modelId: selectedId, model: google(selectedId), isGoogle: true };
};

const selectChatModel = (messages: ChatMessage[]): string => {
  const lastUserMessage = [...messages]
    .reverse()
    .find((m) => m.role === 'user');

  const text = lastUserMessage?.content ?? '';

  if (text.length > 200 || COMPLEX_QUERY_PATTERN.test(text)) {
    return CHAT_MODEL_REASONING;
  }

  return CHAT_MODEL_FAST;
};

const isTavilyOutput = (output: unknown): output is TavilySearchResponse => {
  return (
    typeof output === 'object' &&
    output !== null &&
    'result' in output &&
    Array.isArray(output.result)
  );
};

const handleStreamPart = (
  part: TextStreamPart<ToolSet>,
  ctx: StreamContext,
) => {
  if (part.type === 'reasoning-delta') {
    ctx.onReasoning(part.text);
    ctx.sendEvent({ type: 'reasoning', content: part.text });
  }

  if (part.type === 'tool-call') {
    const status = `Running ${part.toolName}...`;
    ctx.setStatus(status);
    ctx.collectedToolCalls.push({ toolName: part.toolName, args: part.input });
    ctx.sendEvent({ type: 'heartbeat', timestamp: Date.now(), status });
    ctx.sendEvent({
      type: 'tool_call',
      toolName: part.toolName,
      args: part.input,
    });
    return;
  }

  if (part.type === 'tool-result') {
    ctx.setStatus('Synthesizing answer...');

    const matchingCall = [...ctx.collectedToolCalls]
      .reverse()
      .find((t) => t.toolName === part.toolName && t.result === undefined);

    if (matchingCall) {
      matchingCall.result = part.output;
    }

    if (part.toolName === 'web_search' && isTavilyOutput(part.output)) {
      for (const item of part.output.results) {
        ctx.collectedSources.push({ title: item.title, url: item.url });
      }
    }

    ctx.sendEvent({
      type: 'tool_result',
      toolName: part.toolName,
      result: part.output,
    });
    return;
  }

  if (part.type === 'text-delta') {
    ctx.setStatus('Streaming response...');
    ctx.onText(part.text);
    ctx.sendEvent({ type: 'text', content: part.text });
    return;
  }

  if (part.type === 'source' && part.sourceType === 'url') {
    ctx.collectedSources.push({
      title: part.title,
      url: part.url,
    });
    return;
  }

  if (part.type === 'finish') {
    if (ctx.collectedSources.length > 0) {
      ctx.sendEvent({ type: 'sources', sources: ctx.collectedSources });
    }

    ctx.sendEvent({ type: 'done', finishReason: part.finishReason });
    return;
  }

  if (part.type === 'error') {
    logger.error({ err: part.error }, 'Gemini stream error');
    ctx.sendEvent({
      type: 'error',
      message:
        part.error instanceof Error
          ? part.error.message
          : 'AI generation failed',
    });
  }
};

export const streamChatResponse = async ({
  userId,
  orgId,
  conversationId,
  messages,
  enableWebSearch,
  sendEvent,
  abortSignal,
  model: requestedModel,
}: {
  userId: string;
  orgId: string;
  conversationId?: string;
  messages: ChatMessage[];
  enableWebSearch: boolean;
  sendEvent: (event: ChatStreamEvent) => void;
  abortSignal?: AbortSignal;
  model?: string;
}) => {
  const {
    model: modelInstance,
    modelId: selectedModel,
    isGoogle,
  } = resolveModelInstane(messages, requestedModel);

  const latestUserMessage =
    [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';

  const conversation = await getOrCreateConversation(
    userId,
    orgId,
    conversationId,
    latestUserMessage,
  );

  await saveChatMessage({
    conversationId: conversation.id,
    role: 'user',
    content: latestUserMessage,
  });

  sendEvent({
    type: 'conversation',
    conversationId: conversation.id,
    title: conversation.title,
    model: selectedModel,
  });

  let currentStatus = 'Thinking...',
    reasoningBuffer = '',
    textBuffer = '';
  const collectedSources: ChatSource[] = [];
  const collectedToolCalls: ChatToolCallRecord[] = [];

  sendEvent({
    type: 'heartbeat',
    timestamp: Date.now(),
    status: currentStatus,
  });

  const heartbeatTimer = setInterval(() => {
    sendEvent({
      type: 'heartbeat',
      timestamp: Date.now(),
      status: currentStatus,
    });
  }, HEARTBEAT_INTERVAL_MS);

  try {
    const tools = {
      ...buildUserReadTools(userId),
      ...buildUserWriteTools(userId),
      ...(enableWebSearch && env.TAVILY_API_KEY ? buildWebSearchTools() : {}),
    };

    const result = streamText({
      model: modelInstance,
      system: SYSTEM_PROMPT,
      messages,
      tools,
      stopWhen: stepCountIs(8),
      maxRetries: 2,
      abortSignal,
      ...(isGoogle
        ? {
            providerOptions: {
              google: {
                thinkingConfig: {
                  includeThoughts: true,
                  thinkingBudget: 4096,
                },
              },
            },
          }
        : {}),
    });

    const ctx: StreamContext = {
      sendEvent,
      setStatus: (status) => {
        currentStatus = status;
      },
      collectedSources,
      collectedToolCalls,
      onReasoning: (chunk) => {
        reasoningBuffer += chunk;
      },
      onText: (chunk) => {
        textBuffer += chunk;
      },
    };

    for await (const part of result.stream) {
      handleStreamPart(part, ctx);
    }
  } finally {
    clearInterval(heartbeatTimer);

    if (textBuffer.trim().length > 0) {
      await saveChatMessage({
        content: textBuffer,
        conversationId: conversation.id,
        role: 'assistant',
        model: selectedModel,
        reasoning: reasoningBuffer || null,
        sources: collectedSources,
        toolCalls: collectedToolCalls,
      }).catch((err) =>
        logger.error({ err }, 'Failed to save assistant chat message'),
      );
    }
  }
};
