import { UnauthorizedError } from '@/errors/app.error';
import type { AuthRequest } from '@/types';
import type {
  AcceptInviteInput,
  CreateInviteInput,
  InviteIdParamInput,
} from '@/validators/invite.validator';
import * as inviteService from '@/services/invite.service';
import type { Request, Response } from 'express';
import { AUTH_COOKIE_NAME, COOKIE_OPTIONS } from '@/constants';

export const inviteToOrg = async (
  req: AuthRequest<Record<string, never>, unknown, CreateInviteInput>,
  res: Response,
) => {
  if (!req.userId || !req.orgId) {
    throw new UnauthorizedError();
  }

  const invite = await inviteService.createAndSendInvite({
    email: req.body.email,
    orgId: req.orgId,
    role: req.body.role,
    invitedBy: req.userId,
  });

  res.status(201).json({
    message: 'Invitation sent successfully',
    invite,
  });
};

export const listOrgInvites = async (req: AuthRequest, res: Response) => {
  if (!req.orgId) {
    throw new UnauthorizedError();
  }

  const invites = await inviteService.listPendingOrgInvites(req.orgId);
  res.json({ invites });
};

export const revokeInvite = async (
  req: AuthRequest<InviteIdParamInput>,
  res: Response,
) => {
  if (!req.orgId) {
    throw new UnauthorizedError();
  }

  const result = await inviteService.revokeOrgInvites(
    req.orgId,
    req.params.inviteId,
  );

  res.json(result);
};

export const acceptInvite = async (
  req: Request<Record<string, never>, unknown, AcceptInviteInput>,
  res: Response,
) => {
  const result = await inviteService.acceptOrgInvite(req.body, req);

  res.status(201).cookie(AUTH_COOKIE_NAME, result.token, COOKIE_OPTIONS).json({
    message: 'Account created and verified successfully',
    token: result.token,
    user: result.user,
  });
};
