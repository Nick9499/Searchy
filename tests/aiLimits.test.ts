import app from '@/app';
import { db } from '@/db';
import { aiUsageLogs, organizations, subscriptions, users } from '@/db/schema';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/storage.service', () => ({
  ensureBucketExists: vi.fn().mockResolvedValue(undefined),
  uploadToS3: vi.fn().mockResolvedValue(undefined),
  uploadStreamToS3: vi.fn().mockResolvedValue(undefined),
  deleteFromS3: vi.fn().mockResolvedValue(undefined),
  getPresignedDownloadUrl: vi
    .fn()
    .mockResolvedValue('https://mock-s3.example.com/file'),
}));

vi.mock('@/utils/email', () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
}));

describe('AI Usage Limits & Plans API', () => {
  let orgId = '';
  let memberId = '';
  let memberToken = '';
  let adminToken = '';

  const memberEmail = 'ailimits.member@example.com';
  const adminEmail = 'ailimits.admin@example.com';
  const orgSlug = 'ai-limits-test-org';
  const password = 'Password123!';

  beforeAll(async () => {
    await db.delete(users).where(eq(users.email, memberEmail));
    await db.delete(users).where(eq(users.email, adminEmail));
    await db.delete(organizations).where(eq(organizations.slug, orgSlug));

    const [org] = await db
      .insert(organizations)
      .values({ name: 'AI Limits Test Org', slug: orgSlug })
      .returning();
    orgId = org.id;

    const passwordHash = await bcrypt.hash(password, 10);

    const [member] = await db
      .insert(users)
      .values({
        name: 'Limits Member',
        email: memberEmail,
        password: passwordHash,
        isVerified: true,
        lastVerifiedAt: new Date(),
        orgId,
        role: 'member',
      })
      .returning();
    memberId = member.id;

    await db.insert(users).values({
      name: 'Limits SuperAdmin',
      email: adminEmail,
      password: passwordHash,
      isVerified: true,
      lastVerifiedAt: new Date(),
      orgId,
      role: 'super_admin',
    });

    const memberLogin = await request(app)
      .post('/api/users/login')
      .send({ email: memberEmail, password });
    memberToken = memberLogin.body.token;

    const adminLogin = await request(app)
      .post('/api/users/login')
      .send({ email: adminEmail, password });
    adminToken = adminLogin.body.token;
  });

  afterAll(async () => {
    if (memberId) {
      await db.delete(aiUsageLogs).where(eq(aiUsageLogs.userId, memberId));
    }
    await db.delete(users).where(eq(users.email, memberEmail));
    await db.delete(users).where(eq(users.email, adminEmail));
    if (orgId) {
      await db.delete(subscriptions).where(eq(subscriptions.orgId, orgId));
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
  });

  it('should reject unauthenticated requests to GET /api/ai/limits', async () => {
    const res = await request(app).get('/api/ai/limits');
    expect(res.status).toBe(401);
  });

  it('should return Free plan defaults for a new org', async () => {
    const res = await request(app)
      .get('/api/ai/limits')
      .set('Authorization', `Bearer ${memberToken}`);

    expect(res.status).toBe(200);
    expect(res.body.plan).toBe('free');
    expect(res.body.daily.limit).toBe(15);
    expect(res.body.weekly.limit).toBe(60);
    expect(res.body.daily.used).toBe(0);
    expect(res.body.daily.remaining).toBe(15);
  });

  it('should return 403 when Free plan requests a Pro model', async () => {
    const res = await request(app)
      .post('/api/chat')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        messages: [{ role: 'user', content: 'Hello' }],
        model: 'gemini-3.6-flash',
      });

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/Pro.*Team plan/i);
  });

  it('should return 429 with resetsAt when Free daily limit is reached', async () => {
    await db.insert(aiUsageLogs).values(
      Array.from({ length: 15 }, () => ({
        userId: memberId,
        orgId,
        feature: 'chat',
        model: 'gemini-3.5-flash-lite',
        provider: 'google',
        status: 'success' as const,
      })),
    );

    const limitsRes = await request(app)
      .get('/api/ai/limits')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(limitsRes.status).toBe(200);
    expect(limitsRes.body.daily.used).toBe(15);
    expect(limitsRes.body.daily.remaining).toBe(0);

    const chatRes = await request(app)
      .post('/api/chat')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        messages: [{ role: 'user', content: 'Over limit' }],
        model: 'auto',
      });

    expect(chatRes.status).toBe(429);
    expect(chatRes.body.code).toBe('AI_LIMIT_EXCEEDED');
    expect(chatRes.body.window).toBe('daily');
    expect(chatRes.body.resetsAt).toBeDefined();
  });

  it('should block non-admin from changing org plan and allow super_admin to upgrade to pro', async () => {
    const forbiddenRes = await request(app)
      .patch(`/api/admin/organizations/${orgId}/plan`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ plan: 'pro' });
    expect(forbiddenRes.status).toBe(403);

    const upgradeRes = await request(app)
      .patch(`/api/admin/organizations/${orgId}/plan`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ plan: 'pro', status: 'active' });
    expect(upgradeRes.status).toBe(200);
    expect(upgradeRes.body.subscription.plan).toBe('pro');

    const limitsRes = await request(app)
      .get('/api/ai/limits')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(limitsRes.status).toBe(200);
    expect(limitsRes.body.plan).toBe('pro');
    expect(limitsRes.body.daily.limit).toBe(100);
    expect(limitsRes.body.weekly.limit).toBe(500);
    expect(limitsRes.body.allowedModels).toContain('gemini-3.6-flash');
  });
});
