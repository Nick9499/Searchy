import z from 'zod';

export const createInviteSchema = z.object({
  email: z.email('Invalid email address'),
  role: z.enum(['org_admin', 'member']).default('member'),
});

export const acceptInviteSchema = z.object({
  token: z.string().min(1, 'Invite token is required'),
  name: z.string().min(2, 'Name must be at least 2 characters').max(100),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export const inviteIdParamsSchema = z.object({
  inviteId: z.uuid('Invalid invite ID'),
});

export const inviteIdParamConfig = z.object({
  params: inviteIdParamsSchema,
});

export type CreateInviteInput = z.infer<typeof createInviteSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
export type InviteIdParamInput = z.infer<typeof inviteIdParamsSchema>;
