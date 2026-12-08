import type { PlanConfig, SubscriptionPlan } from '@/types/plan.types';
import { ALLOWED_CHAT_MODEL_IDS } from './chat.constant';

export const PLAN_CONFIGS: Record<SubscriptionPlan, PlanConfig> = {
  free: {
    id: 'free',
    label: 'Free',
    allowedModels: ['auto', 'gemini-3.5-flash-lite', 'qwen/qwen3.8-27b'],
    dailyChatLimit: 15,
    weeklyChatLimit: 60,
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    dailyChatLimit: 100,
    weeklyChatLimit: 500,
    allowedModels: ALLOWED_CHAT_MODEL_IDS,
  },
  team: {
    id: 'team',
    label: 'Team',
    dailyChatLimit: 300,
    weeklyChatLimit: 1500,
    allowedModels: ALLOWED_CHAT_MODEL_IDS,
  },
};
