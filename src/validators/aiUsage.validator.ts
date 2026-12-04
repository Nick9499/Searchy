import z from 'zod';

export const aiUsageQuerySchema = z.object({
  range: z.enum(['7d', '30d', '90d']),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const aiUsageQueryConfig = {
  query: aiUsageQuerySchema,
};

export type AiUsageQueryInput = z.infer<typeof aiUsageQuerySchema>;
