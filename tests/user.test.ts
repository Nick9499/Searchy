import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { generateSync } from 'otplib';
import { db } from '@/db';
import { DEFAULT_ORG_ID, orgInvites, otps, users } from '@/db/schema';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import app from '@/app';

vi.mock('@/utils/email', () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/utils/otp', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/utils/otp')>();
  return {
    ...original,
    generateOtp: vi.fn(() => '123456'),
  };
});

// --- Mock Google auth library ---
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken() {
      return Promise.resolve({
        getPayload: () => ({
          email: 'google@example.com',
          name: 'Google User',
          sub: 'google-uid-12345',
        }),
      });
    }
  },
}));

// --- Test constants ---
const TEST_EMAIL = 'auth.test@example.com';
const TEST_PASSWORD = 'password123';
const TEST_NAME = 'Auth Test User';
const TEST_OTP = '123456';

// --- Shared state between tests ---
let authToken = '';
let _userId = '';

describe('User Auth & Account Management', () => {
  const createVerifiedUserAndLogin = async (
    name: string,
    email: string,
    password: string,
    role: 'member' | 'org_admin' | 'super_admin' = 'member',
  ): Promise<string> => {
    const hashedPassword = await bcrypt.hash(password, 10);
    await db.insert(users).values({
      name,
      email,
      password: hashedPassword,
      role,
      isVerified: true,
      lastVerifiedAt: new Date(),
    });
    const loginRes = await request(app)
      .post('/api/users/login')
      .send({ email, password });
    return loginRes.body.token;
  };

  const cleanup = async () => {
    const testEmails = [
      TEST_EMAIL,
      'google@example.com',
      'invited.test@example.com',
      'orgadmin.invite@example.com',
      'revoke.test@example.com',
    ];
    for (const email of testEmails) {
      await db.delete(orgInvites).where(eq(orgInvites.email, email));
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, email));
      if (user) {
        await db.delete(otps).where(eq(otps.email, email));
        await db.delete(users).where(eq(users.id, user.id));
      }
    }
  };

  beforeAll(async () => {
    await cleanup();
    const hashedPassword = await bcrypt.hash(TEST_PASSWORD, 10);
    const [seeded] = await db
      .insert(users)
      .values({
        name: TEST_NAME,
        email: TEST_EMAIL,
        password: hashedPassword,
        isVerified: false,
      })
      .returning({ id: users.id });
    _userId = seeded.id;
  });
  afterAll(async () => await cleanup());

  // ---- SIGNUP (DISABLED) ----
  describe('POST /api/users/signup', () => {
    it('should reject public signup when invite-only is enabled (403)', async () => {
      const res = await request(app)
        .post('/api/users/signup')
        .send({ name: TEST_NAME, email: TEST_EMAIL, password: TEST_PASSWORD });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('invite-only');
    });
  });

  // ---- LOGIN (unverified) ----
  describe('POST /api/users/login - unverified account', () => {
    it('should block login and resend OTP for unverified account (403)', async () => {
      const res = await request(app)
        .post('/api/users/login')
        .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

      expect(res.status).toBe(403);
      expect(res.body.requiresVerification).toBe(true);
    });

    it('should reject wrong password (401)', async () => {
      const res = await request(app)
        .post('/api/users/login')
        .send({ email: TEST_EMAIL, password: 'wrongpassword' });

      expect(res.status).toBe(401);
    });
  });

  // ---- VERIFY OTP ----
  describe('POST /api/users/verify-otp', () => {
    it('should reject invalid OTP (400)', async () => {
      const res = await request(app)
        .post('/api/users/verify-otp')
        .send({ email: TEST_EMAIL, code: '000000', purpose: 'VERIFY_EMAIL' });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Invalid or expired OTP');
    });

    it('should verify email with correct OTP and return JWT (200)', async () => {
      await request(app)
        .post('/api/users/resend-otp')
        .send({ email: TEST_EMAIL, purpose: 'VERIFY_EMAIL' });

      const res = await request(app)
        .post('/api/users/verify-otp')
        .send({ email: TEST_EMAIL, code: TEST_OTP, purpose: 'VERIFY_EMAIL' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      expect(res.body.message).toBe('Verification successful');
      authToken = res.body.token;
    });
  });

  // ---- RESEND OTP ----
  describe('POST /api/users/resend-otp', () => {
    it('should resend OTP for existing user (200)', async () => {
      const res = await request(app)
        .post('/api/users/resend-otp')
        .send({ email: TEST_EMAIL, purpose: 'VERIFY_EMAIL' });

      expect(res.status).toBe(200);
    });

    it('should return 200 even for unknown email (security)', async () => {
      const res = await request(app)
        .post('/api/users/resend-otp')
        .send({ email: 'nobody@example.com', purpose: 'VERIFY_EMAIL' });

      expect(res.status).toBe(200);
    });
  });

  // ---- LOGIN (verified) ----
  describe('POST /api/users/login - verified account', () => {
    it('should login successfully and return JWT (200)', async () => {
      const res = await request(app)
        .post('/api/users/login')
        .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      authToken = res.body.token;
    });

    it('should reject invalid credentials (401)', async () => {
      const res = await request(app)
        .post('/api/users/login')
        .send({ email: TEST_EMAIL, password: 'wrongpassword' });

      expect(res.status).toBe(401);
    });
  });

  // ---- FORGOT PASSWORD ----
  describe('POST /api/users/forgot-password', () => {
    it('should always return 200 regardless of email existence (security)', async () => {
      const res = await request(app)
        .post('/api/users/forgot-password')
        .send({ email: 'doesnotexist@example.com' });

      expect(res.status).toBe(200);
    });

    it('should send reset OTP for existing user (200)', async () => {
      const res = await request(app)
        .post('/api/users/forgot-password')
        .send({ email: TEST_EMAIL });

      expect(res.status).toBe(200);
    });
  });

  // ---- RESET PASSWORD ----
  describe('POST /api/users/reset-password', () => {
    it('should reject invalid reset OTP (400)', async () => {
      const res = await request(app)
        .post('/api/users/reset-password')
        .send({ email: TEST_EMAIL, code: '000000', newPassword: 'newpass123' });

      expect(res.status).toBe(400);
    });

    it('should reset password with valid OTP (200)', async () => {
      await request(app)
        .post('/api/users/forgot-password')
        .send({ email: TEST_EMAIL });

      const res = await request(app)
        .post('/api/users/reset-password')
        .send({ email: TEST_EMAIL, code: TEST_OTP, newPassword: 'newpass123' });

      expect(res.status).toBe(200);
      expect(res.body.message).toContain('Password reset successfully');
    });

    it('should login with new password after reset (200)', async () => {
      const res = await request(app)
        .post('/api/users/login')
        .send({ email: TEST_EMAIL, password: 'newpass123' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      authToken = res.body.token;
    });
  });

  // ---- GOOGLE SIGN IN ----
  describe('POST /api/users/google', () => {
    it('should reject uninvited Google user (403)', async () => {
      const res = await request(app)
        .post('/api/users/google')
        .send({ idToken: 'mock-google-token' });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('invite-only');
    });

    it('should allow invited Google user, mark invite accepted, and return JWT (200)', async () => {
      const tokenHash = crypto
        .createHash('sha256')
        .update('google-invite-token')
        .digest('hex');

      await db.insert(orgInvites).values({
        orgId: DEFAULT_ORG_ID,
        email: 'google@example.com',
        role: 'member',
        tokenHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });

      const res = await request(app)
        .post('/api/users/google')
        .send({ idToken: 'mock-google-token' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      expect(res.body.user.email).toBe('google@example.com');
    });

    it('should return JWT for existing Google user without duplicate (200)', async () => {
      const res = await request(app)
        .post('/api/users/google')
        .send({ idToken: 'mock-google-token' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');

      const found = await db
        .select()
        .from(users)
        .where(eq(users.email, 'google@example.com'));

      expect(found.length).toBe(1);
    });
  });

  // ---- AUTHENTICATED ROUTES ----
  describe('GET /api/users/me', () => {
    it('should return authenticated user profile (200)', async () => {
      const res = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ email: TEST_EMAIL });
      expect(res.body.user).not.toHaveProperty('password');
    });

    it('should reject request without token (401)', async () => {
      const res = await request(app).get('/api/users/me');
      expect(res.status).toBe(401);
    });
  });

  describe('PATCH /api/users/me', () => {
    it('should update user name (200)', async () => {
      const res = await request(app)
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: 'Updated Name' });

      expect(res.status).toBe(200);
      expect(res.body.user.name).toBe('Updated Name');
    });

    it('should reject empty update body (400)', async () => {
      const res = await request(app)
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});

      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /api/users/me', () => {
    it('should delete authenticated user account (200)', async () => {
      const res = await request(app)
        .delete('/api/users/me')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Account deleted');
    });
  });

  // ---- LOGOUT ----
  describe('POST /api/users/logout', () => {
    it('should reject logout without authentication', async () => {
      const res = await request(app).post('/api/users/logout');
      expect(res.status).toBe(401);
    });

    it('should logout user and clear cookie', async () => {
      // Create a temporary authenticated user to test logout
      const tempEmail = 'logout.test@example.com';
      const tempToken = await createVerifiedUserAndLogin(
        'Logout User',
        tempEmail,
        'Password123!',
      );

      const res = await request(app)
        .post('/api/users/logout')
        .set('Authorization', `Bearer ${tempToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Logged out successfully');
      expect(res.headers['set-cookie']).toBeDefined();

      // Clean up temp user
      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.email, tempEmail));
      if (u) {
        await db.delete(otps).where(eq(otps.email, tempEmail));
        await db.delete(users).where(eq(users.id, u.id));
      }
    });
  });

  // ---- LOGOUT ALL DEVICES ----
  describe('POST /api/users/logout-all', () => {
    it('should reject logout-all without authentication', async () => {
      const res = await request(app).post('/api/users/logout-all');
      expect(res.status).toBe(401);
    });

    it('should invalidate tokens across all devices', async () => {
      // 1. Create and verify a test user
      const multiDeviceEmail = 'multidevice@example.com';
      const deviceAToken = await createVerifiedUserAndLogin(
        'Multi Device User',
        multiDeviceEmail,
        'Password123!',
      );

      // 2. Simulate Device B logging in
      const loginRes = await request(app).post('/api/users/login').send({
        email: multiDeviceEmail,
        password: 'Password123!',
      });
      const deviceBToken = loginRes.body.token;

      // Both tokens work
      const testA = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${deviceAToken}`);
      expect(testA.status).toBe(200);

      // 3. Device A triggers logout-all
      const logoutAllRes = await request(app)
        .post('/api/users/logout-all')
        .set('Authorization', `Bearer ${deviceAToken}`);
      expect(logoutAllRes.status).toBe(200);
      expect(logoutAllRes.body.message).toBe(
        'Logged out of all devices successfully',
      );

      // 4. Device B is now rejected because tokenVersion is outdated
      const testB = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${deviceBToken}`);
      expect(testB.status).toBe(401);

      // Clean up
      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.email, multiDeviceEmail));
      if (u) {
        await db.delete(otps).where(eq(otps.email, multiDeviceEmail));
        await db.delete(users).where(eq(users.id, u.id));
      }
    });
  });

  // ---- TWO-FACTOR AUTHENTICATION (2FA) LIFECYCLE ----
  describe('2FA Lifecycle', () => {
    const twoFaEmail = 'twofa.user@example.com';
    let userToken: string;
    let totpSecret: string;
    let recoveryCodes: string[] = [];

    beforeAll(async () => {
      userToken = await createVerifiedUserAndLogin(
        '2FA User',
        twoFaEmail,
        'Password123!',
      );
    });

    afterAll(async () => {
      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.email, twoFaEmail));
      if (u) {
        await db.delete(otps).where(eq(otps.email, twoFaEmail));
        await db.delete(users).where(eq(users.id, u.id));
      }
    });

    it('POST /api/users/2fa/setup - should generate TOTP secret and QR Code', async () => {
      const res = await request(app)
        .post('/api/users/2fa/setup')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.secret).toBeDefined();
      expect(res.body.qrCodeUrl).toContain('data:image/png;base64');
      totpSecret = res.body.secret;
    });

    it('POST /api/users/2fa/enable - should reject invalid code', async () => {
      const res = await request(app)
        .post('/api/users/2fa/enable')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ code: '000000' });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Invalid 2FA code');
    });

    it('POST /api/users/2fa/enable - should enable 2FA with valid code and return recovery codes', async () => {
      const validCode = generateSync({ secret: totpSecret });

      const res = await request(app)
        .post('/api/users/2fa/enable')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ code: validCode });

      expect(res.status).toBe(200);
      expect(res.body.recoveryCodes).toHaveLength(8);
      recoveryCodes = res.body.recoveryCodes;
    });

    it('POST /api/users/login - should require 2FA and return tempToken', async () => {
      const res = await request(app).post('/api/users/login').send({
        email: twoFaEmail,
        password: 'Password123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.requires2FA).toBe(true);
      expect(res.body.tempToken).toBeDefined();
    });

    it('POST /api/users/2fa/verify - should complete login with valid 6-digit TOTP code', async () => {
      const loginRes = await request(app).post('/api/users/login').send({
        email: twoFaEmail,
        password: 'Password123!',
      });
      const tempToken = loginRes.body.tempToken;
      const validCode = generateSync({ secret: totpSecret });

      const res = await request(app).post('/api/users/2fa/verify').send({
        tempToken,
        code: validCode,
      });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
      expect(res.headers['set-cookie']).toBeDefined();
    });

    it('POST /api/users/2fa/verify - should complete login with backup recovery code', async () => {
      const loginRes = await request(app).post('/api/users/login').send({
        email: twoFaEmail,
        password: 'Password123!',
      });
      const tempToken = loginRes.body.tempToken;
      const backupCode = recoveryCodes[0];

      const res = await request(app).post('/api/users/2fa/verify').send({
        tempToken,
        code: backupCode,
      });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();

      // Trying the same used recovery code again should fail
      const loginRes2 = await request(app).post('/api/users/login').send({
        email: twoFaEmail,
        password: 'Password123!',
      });
      const reuseRes = await request(app).post('/api/users/2fa/verify').send({
        tempToken: loginRes2.body.tempToken,
        code: backupCode,
      });
      expect(reuseRes.status).toBe(401);
    });

    it('POST /api/users/2fa/verify - should accept code from previous 30s window (epochTolerance)', async () => {
      const loginRes = await request(app).post('/api/users/login').send({
        email: twoFaEmail,
        password: 'Password123!',
      });
      const tempToken = loginRes.body.tempToken;

      // Code from 45 seconds ago (expired on user's app, but within 60s tolerance)
      const pastEpoch = Math.floor(Date.now() / 1000) - 45;
      const expiredCode = generateSync({
        secret: totpSecret,
        epoch: pastEpoch,
      });

      const res = await request(app).post('/api/users/2fa/verify').send({
        tempToken,
        code: expiredCode,
      });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
    });

    it('POST /api/users/2fa/disable - should disable 2FA with password and code', async () => {
      const validCode = generateSync({ secret: totpSecret });

      const res = await request(app)
        .post('/api/users/2fa/disable')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          password: 'Password123!',
          code: validCode,
        });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('2FA has been disabled successfully');

      // Next login should not require 2FA
      const loginRes = await request(app).post('/api/users/login').send({
        email: twoFaEmail,
        password: 'Password123!',
      });
      expect(loginRes.body.token).toBeDefined();
      expect(loginRes.body.requires2FA).toBeUndefined();
    });
  });

  // ---- SESSION & DEVICE MANAGEMENT ----
  describe('Session Management', () => {
    const sessionEmail = 'session.test@example.com';
    let tokenDevice1: string;
    let tokenDevice2: string;

    beforeAll(async () => {
      tokenDevice1 = await createVerifiedUserAndLogin(
        'Session Test User',
        sessionEmail,
        'Password123!',
      );

      // Simulate second device login
      const loginRes = await request(app)
        .post('/api/users/login')
        .set('User-Agent', 'Mobile-Safari/17.0')
        .send({
          email: sessionEmail,
          password: 'Password123!',
        });
      tokenDevice2 = loginRes.body.token;
    });

    afterAll(async () => {
      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.email, sessionEmail));
      if (u) {
        await db.delete(otps).where(eq(otps.email, sessionEmail));
        await db.delete(users).where(eq(users.id, u.id));
      }
    });

    it('GET /api/users/sessions - should reject unauthenticated request (401)', async () => {
      const res = await request(app).get('/api/users/sessions');
      expect(res.status).toBe(401);
    });

    it('GET /api/users/sessions - should list active sessions and mark current device', async () => {
      const res = await request(app)
        .get('/api/users/sessions')
        .set('Authorization', `Bearer ${tokenDevice1}`);

      expect(res.status).toBe(200);
      expect(res.body.sessions).toBeInstanceOf(Array);
      expect(res.body.sessions.length).toBe(2);

      const current = res.body.sessions.find(
        (s: { current: boolean }) => s.current === true,
      );
      expect(current).toBeDefined();
      expect(current.id).toBe(tokenDevice1);

      const other = res.body.sessions.find(
        (s: { current: boolean }) => s.current === false,
      );
      expect(other).toBeDefined();
      expect(other.id).toBe(tokenDevice2);
      expect(other.userAgent).toContain('Mobile-Safari');
    });

    it('DELETE /api/users/sessions/:sessionId - should reject unauthenticated request (401)', async () => {
      const res = await request(app).delete(
        `/api/users/sessions/${tokenDevice2}`,
      );
      expect(res.status).toBe(401);
    });

    it('DELETE /api/users/sessions/:sessionId - should return 404 for unknown session', async () => {
      const res = await request(app)
        .delete('/api/users/sessions/nonexistent-session-id')
        .set('Authorization', `Bearer ${tokenDevice1}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Session not found');
    });

    it('DELETE /api/users/sessions/:sessionId - should revoke specific device session', async () => {
      const res = await request(app)
        .delete(`/api/users/sessions/${tokenDevice2}`)
        .set('Authorization', `Bearer ${tokenDevice1}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Session revoked successfully');

      // Device 2 should now be unauthorized
      const checkDevice2 = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${tokenDevice2}`);
      expect(checkDevice2.status).toBe(401);

      // Device 1 should still be authorized
      const checkDevice1 = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${tokenDevice1}`);
      expect(checkDevice1.status).toBe(200);

      // Sessions list should now only contain 1 session
      const sessionsRes = await request(app)
        .get('/api/users/sessions')
        .set('Authorization', `Bearer ${tokenDevice1}`);
      expect(sessionsRes.body.sessions.length).toBe(1);
    });
  });

  // ---- INVITE-ONLY ONBOARDING ----
  describe('Invite-Only Onboarding (/api/invites)', () => {
    let orgAdminToken = '';
    let createdInviteId = '';

    beforeAll(async () => {
      orgAdminToken = await createVerifiedUserAndLogin(
        'Org Admin',
        'orgadmin.invite@example.com',
        'Password123!',
        'org_admin',
      );
    });

    it('POST /api/invites - should allow org_admin to invite a new member (201)', async () => {
      const res = await request(app)
        .post('/api/invites')
        .set('Authorization', `Bearer ${orgAdminToken}`)
        .send({ email: 'invited.test@example.com', role: 'member' });

      expect(res.status).toBe(201);
      expect(res.body.invite.email).toBe('invited.test@example.com');
      expect(res.body.invite.role).toBe('member');
      createdInviteId = res.body.invite.id;
    });

    it('GET /api/invites - should list pending invites for the org (200)', async () => {
      const res = await request(app)
        .get('/api/invites')
        .set('Authorization', `Bearer ${orgAdminToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.invites)).toBe(true);
      expect(
        res.body.invites.some(
          (inv: { id: string }) => inv.id === createdInviteId,
        ),
      ).toBe(true);
    });

    it('POST /api/invites/accept - should reject invalid invite token (400)', async () => {
      const res = await request(app).post('/api/invites/accept').send({
        token: 'invalid-token-123',
        name: 'Invited User',
        password: 'password123',
      });

      expect(res.status).toBe(400);
    });

    it('POST /api/invites/accept - should accept valid invite and log user in (201)', async () => {
      const rawToken = 'valid-invite-token-test';
      const tokenHash = crypto
        .createHash('sha256')
        .update(rawToken)
        .digest('hex');

      await db
        .update(orgInvites)
        .set({ tokenHash })
        .where(eq(orgInvites.id, createdInviteId));

      const res = await request(app).post('/api/invites/accept').send({
        token: rawToken,
        name: 'Invited User',
        password: 'password123',
      });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('token');
      expect(res.body.user.email).toBe('invited.test@example.com');
      expect(res.body.user.role).toBe('member');
      expect(res.headers['set-cookie']).toBeDefined();
    });

    it('DELETE /api/invites/:inviteId - should revoke a pending invite (200)', async () => {
      const createRes = await request(app)
        .post('/api/invites')
        .set('Authorization', `Bearer ${orgAdminToken}`)
        .send({ email: 'revoke.test@example.com', role: 'member' });

      expect(createRes.status).toBe(201);
      const revokeId = createRes.body.invite.id;

      const delRes = await request(app)
        .delete(`/api/invites/${revokeId}`)
        .set('Authorization', `Bearer ${orgAdminToken}`);

      expect(delRes.status).toBe(200);
      expect(delRes.body.message).toBe('Invite revoked successfully');
    });
  });
});
