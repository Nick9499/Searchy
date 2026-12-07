import { env, reloadEnv } from '@/config/env';
import { logger } from '@/config/logger';
import type { OpenBaoTokenCache } from '@/types';

let cachedAppRoleToken: OpenBaoTokenCache | null = null;

const getBaseUrl = () => env.OPENBAO_ADDR?.trim().replace(/\/+$/, '') ?? '';

export const isOpenBaoConfigured = () => {
  const addr = getBaseUrl();
  const hasAppRole = Boolean(
    env.OPENBAO_ROLE_ID?.trim() && env.OPENBAO_SECRET_ID?.trim(),
  );
  const hasToken = Boolean(env.OPENBAO_TOKEN?.trim());

  return Boolean(addr && (hasAppRole || hasToken));
};

const loginWithAppRole = async (): Promise<string> => {
  const baseUrl = getBaseUrl();
  const resp = await fetch(`${baseUrl}/v1/auth/approle/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role_id: env.OPENBAO_ROLE_ID,
      secret_id: env.OPENBAO_SECRET_ID,
    }),
  });

  if (!resp.ok) {
    throw new Error(`OpenBao AppRole login failed (${resp.status})`);
  }

  const data = (await resp.json()) as {
    auth?: { client_token?: string; lease_duration?: number };
  };

  const token = data?.auth?.client_token;

  if (!token) {
    throw new Error('OpenBao AppRole login did not return a client_token');
  }

  const ttlMs = Math.max((data.auth?.lease_duration ?? 3600) - 60, 60) * 1000;

  cachedAppRoleToken = {
    token,
    expiresAt: Date.now() * ttlMs,
  };

  return token;
};

const getClientToken = async (forceRefresh = false): Promise<string> => {
  const hasAppRole = Boolean(
    env.OPENBAO_ROLE_ID?.trim() && env.OPENBAO_SECRET_ID?.trim(),
  );

  if (hasAppRole) {
    if (
      !forceRefresh &&
      cachedAppRoleToken &&
      Date.now() < cachedAppRoleToken.expiresAt
    ) {
      return cachedAppRoleToken.token;
    }
    return loginWithAppRole();
  }

  const staticToken = env.OPENBAO_TOKEN?.trim();
  if (!staticToken) {
    throw new Error('No OpenBao token or AppRole credentials configured');
  }

  return staticToken;
};

const openBaoRequest = async <T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {},
): Promise<T> => {
  const baseUrl = getBaseUrl();
  const makeCall = async (forceRefresh: boolean) => {
    const token = await getClientToken(forceRefresh);
    return fetch(`${baseUrl}/v1/${path.replace(/^\/+/, '')}`, {
      method: options.method ?? 'GET',
      headers: {
        'X-Vault-Token': token,
        'Content-Type': 'application/json',
      },
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    });
  };
  let resp = await makeCall(false);

  if (resp.status === 403 && env.OPENBAO_ROLE_ID && env.OPENBAO_SECRET_ID) {
    resp = await makeCall(true);
  }

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`OpenBao request ${path} failed (${resp.status}): ${text}`);
  }

  return (await resp.json()) as T;
};

export const encryptSecret = async (plaintext: string): Promise<string> => {
  if (!isOpenBaoConfigured() || plaintext.startsWith('vault:v')) {
    return plaintext;
  }

  const encoded = Buffer.from(plaintext, 'utf-8').toString('base64');
  const res = await openBaoRequest<{ data?: { ciphertext?: string } }>(
    `transit/encrypt/${env.OPENBAO_TRANSIT_KEY}`,
    { method: 'POST', body: { plaintext: encoded } },
  );

  if (!res.data?.ciphertext) {
    throw new Error('OpenBao transit encrypt did not return ciphertext');
  }

  return res.data?.ciphertext;
};

export const decryptSecret = async (value: string): Promise<string> => {
  if (!value.startsWith('vault:v')) {
    return value;
  }

  if (!isOpenBaoConfigured) {
    throw new Error('OpenBao is required to decrypt stored vault ciphertext');
  }

  const res = await openBaoRequest<{ data?: { plaintext?: string } }>(
    `transit/decrypt/${env.OPENBAO_TRANSIT_KEY}`,
    {
      method: 'POST',
      body: { ciphertext: value },
    },
  );

  if (!res.data?.plaintext) {
    throw new Error('OpenBao transit decrypt did not return plaintext');
  }

  return Buffer.from(res.data.plaintext, 'base64').toString('utf-8');
};

export const loadOpenBaoSecret = async () => {
  if (!isOpenBaoConfigured) {
    return;
  }

  try {
    const kvPath = env.OPENBAO_KV_PATH.replace(/^\/+/, '');
    const res = await openBaoRequest<{
      data?: { data?: Record<string, unknown> };
    }>(kvPath);

    const secrets = res.data?.data;
    if (!secrets) return;

    let loadedCount = 0;
    for (const [key, val] of Object.entries(secrets)) {
      if (typeof val === 'string' && !process.env[key]) {
        process.env[key] = val;
        loadedCount += 1;
      }
    }
    reloadEnv();
    logger.info({ loadedCount, kvPath }, 'Loaded runtime secrets from OpenBao');
  } catch (err) {
    logger.warn(
      { err },
      'OpenBao KV secrets unavailable at startup (falling back to env)',
    );
  }
};

export const getOpenBaoHealth = async () => {
  const baseUrl = getBaseUrl();
  if (!baseUrl) {
    return { configured: false };
  }

  try {
    const resp = await fetch(
      `${baseUrl}/v1/sys/health?standbyok=true&sealedcode=200&unitcode=200`,
    );

    const data = (await resp.json()) as {
      initialized?: boolean;
      sealed?: boolean;
      standby?: boolean;
      version?: string;
    };

    return {
      configured: isOpenBaoConfigured(),
      reachable: resp.ok,
      initialized: data.initialized ?? false,
      sealed: data.sealed ?? true,
      standby: data.standby ?? false,
      version: data.version ?? null,
    };
  } catch (err) {
    return {
      configured: isOpenBaoConfigured(),
      reachable: false,
      error: err instanceof Error ? err.message : 'OpenBao unreachable',
    };
  }
};
