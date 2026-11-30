import { env } from '@/config/env';
import { INVITE_EXPIRY_HOURS, INVITE_TOKEN_BYTES } from '@/constants';
import { db } from '@/db';
import { organizations, orgInvites, users } from '@/db/schema';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@/errors/app.error';
import type { UserRole } from '@/types';
import { sendEmail } from '@/utils/email';
import type { AcceptInviteInput } from '@/validators/invite.validator';
import bcrypt from 'bcryptjs';
import { and, eq, gt, isNull } from 'drizzle-orm';
import crypto from 'node:crypto';
import { createSession } from './session.service';
import type { Request } from 'express';

const hasInviteToken = (rawToken: string): string => {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
};

export const createAndSendInvite = async ({
  orgId,
  email,
  role,
  invitedBy,
}: {
  orgId: string;
  email: string;
  role: UserRole;
  invitedBy?: string;
}) => {
  const [existingUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existingUser) {
    throw new ConflictError('A user with this email already exists');
  }

  const [org] = await db
    .select({ id: organizations.id, name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);

  if (!org) {
    throw new NotFoundError('Organization not found');
  }

  await db
    .delete(orgInvites)
    .where(
      and(
        eq(orgInvites.orgId, orgId),
        eq(orgInvites.email, email),
        isNull(orgInvites.acceptedAt),
      ),
    );

  const rawToken = crypto.randomBytes(INVITE_TOKEN_BYTES).toString('hex');
  const tokenHash = hasInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_EXPIRY_HOURS * 60 * 60 * 1000);

  const [invite] = await db
    .insert(orgInvites)
    .values({
      orgId,
      email,
      role,
      invitedBy,
      tokenHash,
      expiresAt,
    })
    .returning({
      id: organizations.id,
      email: orgInvites.email,
      role: orgInvites.role,
      expiresAt: orgInvites.expiresAt,
    });

  const baseUrl = env.FRONTEND_URL || 'http://localhost:5173';
  const inviteUrl = `${baseUrl}/accept-invite?token=${rawToken}`;

  await sendEmail({
    to: email,
    subject: `You've been invited to join ${org.name} on Searchy`,
    text: `You have been invited to join ${org.name} as ${role}.\n\nClick the link below to set up your account (valid
        for ${INVITE_EXPIRY_HOURS} hours):\n${inviteUrl}\n\nIf you did not expect this invitation, you can safely ignore
        this email.`,
  });

  return invite;
};

export const listPendingOrgInvites = async (orgId: string) => {
  return db
    .select({
      id: orgInvites.id,
      email: orgInvites.email,
      role: orgInvites.role,
      expiresAt: orgInvites.expiresAt,
      createAt: orgInvites.createAt,
    })
    .from(orgInvites)
    .where(
      and(
        eq(orgInvites.orgId, orgId),
        isNull(orgInvites.acceptedAt),
        gt(orgInvites.expiresAt, new Date()),
      ),
    );
};

export const revokeOrgInvites = async (orgId: string, inviteId: string) => {
  const [deleted] = await db
    .delete(orgInvites)
    .where(
      and(
        and(
          eq(orgInvites.orgId, orgId),
          eq(orgInvites.id, inviteId),
          isNull(orgInvites.acceptedAt),
        ),
      ),
    )
    .returning({ id: orgInvites.id });

  if (!deleted) {
    throw new NotFoundError('Pending invite not found');
  }

  return { message: 'Invite revoked successfully' };
};

export const acceptOrgInvite = async (
  input: AcceptInviteInput,
  req: Request,
) => {
  const tokenHash = hasInviteToken(input.token);

  const [invite] = await db
    .select()
    .from(orgInvites)
    .where(
      and(
        eq(orgInvites.tokenHash, tokenHash),
        isNull(orgInvites.acceptedAt),
        gt(orgInvites.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!invite) {
    throw new BadRequestError('Invalid or expired invite link');
  }

  const [existingUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, invite.email))
    .limit(1);

  if (existingUser) {
    throw new ConflictError('An account with this email already exists');
  }

  const hashedPassword = await bcrypt.hash(input.password, 10);

  const [newUser] = await db
    .insert(users)
    .values({
      email: invite.email,
      name: input.name,
      password: hashedPassword,
      orgId: invite.orgId,
      role: invite.role,
      isVerified: true,
      lastVerifiedAt: new Date(),
    })
    .returning({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      orgId: users.orgId,
    });

  await db
    .update(orgInvites)
    .set({ acceptedAt: new Date() })
    .where(eq(orgInvites.id, invite.id));

  const token = await createSession(newUser, req);
  return { token, user: newUser };
};

export const findPendingInviteByEmail = async (email: string) => {
  const [invite] = await db
    .select({
      id: orgInvites.id,
      orgId: orgInvites.orgId,
      role: orgInvites.role,
    })
    .from(orgInvites)
    .where(
      and(
        eq(orgInvites.email, email),
        isNull(orgInvites.acceptedAt),
        gt(orgInvites.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return invite ?? null;
};

export const markInviteAccepted = async (inviteId: string) => {
  await db
    .update(orgInvites)
    .set({ acceptedAt: new Date() })
    .where(eq(orgInvites.id, inviteId));
};
