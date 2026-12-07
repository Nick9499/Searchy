import { z } from 'zod';
import 'dotenv/config';

const envSchema = z.object({
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(1),
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  // Email config (optional with defaults)
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('Searchy <no-reply@searchy.local>'),

  // Google OAuth
  GOOGLE_CLIENT_ID: z.string().optional(),

  // S3 / Object Storage config
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().default('test'),
  S3_SECRET_KEY: z.string().default('test'),
  S3_BUCKET_NAME: z.string().default('searchy-files'),

  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),

  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z
    .string()
    .default('http://localhost:3000/api/integrations/google/callback'),
  FRONTEND_URL: z.string().optional(),

  // Loggin and Grafana Loki
  LOG_LEVEL: z.string().default('info'),
  LOKI_HOST: z.string().optional(),
  LOKI_USER: z.string().optional(),
  LOKI_PASSWORD: z.string().optional(),

  // Cloudflare Turnstile (CAPTCHA)
  TURNSTILE_SECRET_KEY: z.string().optional(),

  // AI Chat (Google Gemini + Tavily Web Search)
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  TAVILY_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  CLOUDFLARE_ACCOUNT_ID: z.string().optional(),
  CLOUDFLARE_API_TOKEN: z.string().optional(),

  // OpenBao (Secrets Management & Transit Encryption)
  OPENBAO_ADDR: z.string().optional(),
  OPENBAO_TOKEN: z.string().optional(),
  OPENBAO_ROLE_ID: z.string().optional(),
  OPENBAO_SECRET_ID: z.string().optional(),
  OPENBAO_TRANSIT_KEY: z.string().default('searchy-app-key'),
  OPENBAO_KV_PATH: z.string().default('secret/data/searchy'),
});

export const env = envSchema.parse(process.env);

export const reloadEnv = () => {
  Object.assign(env, envSchema.parse(process.env));
};
