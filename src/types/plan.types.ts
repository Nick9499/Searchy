export type SubscriptionPlan = 'free' | 'pro' | 'team';

export type SubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled';

export interface PlanConfig {
  id: SubscriptionPlan;
  label: string;
  dailyChatLimit: number;
  weeklyChatLimit: number;
  allowedModels: readonly string[];
}

export interface UsageWindowStatus {
  used: number;
  limit: number;
  remaining: number;
  percentage: number;
  resetsAt: string;
}

export interface UserAiLimitsResponse {
  plan: SubscriptionPlan;
  planLabel: string;
  status: SubscriptionStatus;
  daily: UsageWindowStatus;
  weekly: UsageWindowStatus;
  allowedModels: readonly string[];
}
