import { db } from '@/db';
import { chatConversations, chatMessages } from '@/db/schema';
import { NotFoundError } from '@/errors/app.error';
import type { ChatRole, ChatSource, ChatToolCallRecord } from '@/types';
import { and, asc, desc, eq } from 'drizzle-orm';

const derivedConversationTitle = (message: string): string => {
  const cleaned = message.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New chat';
  return cleaned.length > 60 ? `${cleaned.slice(0, 57)}...` : cleaned;
};

export const getOrCreateConversation = async (
  userId: string,
  orgId: string,
  conversationId: string | undefined,
  firstUserMessage: string,
) => {
  if (conversationId) {
    const [existing] = await db
      .select({
        id: chatConversations.id,
        title: chatConversations.title,
      })
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.id, conversationId),
          eq(chatConversations.userId, userId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError('Conversation not found');
    }

    return existing;
  }

  const [created] = await db
    .insert(chatConversations)
    .values({
      orgId,
      userId,
      title: derivedConversationTitle(firstUserMessage),
    })
    .returning({ id: chatConversations.id, title: chatConversations.title });

  return created;
};

export const saveChatMessage = async ({
  content,
  conversationId,
  role,
  model,
  reasoning,
  sources,
  toolCalls,
}: {
  conversationId: string;
  role: ChatRole;
  content: string;
  reasoning?: string | null;
  sources?: ChatSource[] | null;
  toolCalls?: ChatToolCallRecord[] | null;
  model?: string | null;
}) => {
  const [saved] = await db
    .insert(chatMessages)
    .values({
      conversationId,
      content,
      role,
      model: model ?? null,
      reasoning: reasoning ?? null,
      sources: sources && sources.length > 0 ? sources : null,
      toolCalls: toolCalls && toolCalls.length > 0 ? toolCalls : null,
    })
    .returning();

  await db
    .update(chatConversations)
    .set({ updatedAt: new Date() })
    .where(eq(chatConversations.id, conversationId));

  return saved;
};

export const listUserConversations = async (userId: string) => {
  return db
    .select({
      id: chatConversations.id,
      title: chatConversations.title,
      createdAt: chatConversations.createdAt,
      updatedAt: chatConversations.updatedAt,
    })
    .from(chatConversations)
    .where(eq(chatConversations.userId, userId))
    .orderBy(desc(chatConversations.updatedAt));
};

export const getConversationWithMessages = async (
  userId: string,
  conversationId: string,
) => {
  const [conversation] = await db
    .select({
      id: chatConversations.id,
      title: chatConversations.title,
      createdAt: chatConversations.createdAt,
      updatedAt: chatConversations.updatedAt,
    })
    .from(chatConversations)
    .where(
      and(
        eq(chatConversations.userId, userId),
        eq(chatConversations.id, conversationId),
      ),
    )
    .limit(1);

  if (!conversation) {
    throw new NotFoundError('Conversation not found');
  }

  const messages = await db
    .select({
      id: chatMessages.id,
      role: chatMessages.role,
      content: chatMessages.content,
      reasoning: chatMessages.reasoning,
      sources: chatMessages.sources,
      toolCalls: chatMessages.toolCalls,
      model: chatMessages.model,
      createdAt: chatMessages.createdAt,
    })
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId))
    .orderBy(asc(chatMessages.createdAt));

  return { conversation, messages };
};

export const renameConversation = async (
  userId: string,
  conversationId: string,
  title: string,
) => {
  const [updated] = await db
    .update(chatConversations)
    .set({ title, updatedAt: new Date() })
    .where(
      and(
        eq(chatConversations.id, conversationId),
        eq(chatConversations.userId, userId),
      ),
    )
    .returning({
      id: chatConversations.id,
      title: chatConversations.title,
      updatedAt: chatConversations.updatedAt,
    });

  if (!updated) {
    throw new NotFoundError('Conversation not found');
  }

  return updated;
};

export const deleteConversation = async (
  userId: string,
  conversationId: string,
) => {
  const [deleted] = await db
    .delete(chatConversations)
    .where(
      and(
        eq(chatConversations.id, conversationId),
        eq(chatConversations.userId, userId),
      ),
    )
    .returning({ id: chatConversations.id });

  if (!deleted) {
    throw new NotFoundError('Conversation not found');
  }

  return { message: 'Conversation deleted successfully' };
};
