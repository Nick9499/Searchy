export type AiUsageRange = '7d' | '30d' | '90d';

export type AiUsageStatus = 'success' | 'error';

export type AiUsageFeature =
  | 'chat'
  | 'web_search'
  | 'create_file'
  | 'create_pdf'
  | 'create_docx'
  | 'create_xlsx'
  | 'create_pptx'
  | 'generate_image'
  | 'create_folder'
  | 'drive_read';

export interface RecordAiUsageInput {
  userId: string;
  orgId: string;
  conversationId?: string | null;
  feature: AiUsageFeature;
  model: string;
  provider: string;
  status: AiUsageStatus;
  latencyMs?: number | null;
  metadata?: Record<string, unknown> | null;
}

export interface AiUsageDailyPoint {
  date: string;
  total: number;
  chat: number;
  tools: number;
}

export interface AiUsageBreakdownItem {
  name: string;
  count: number;
}

export interface AiUsageModelBreakdownItem {
  model: string;
  provider: string;
  count: number;
}

export interface AiUsageSummary {
  totalRequests: number;
  todayRequests: number;
  weekRequests: number;
  successRate: number;
  avgLatencyMs: number;
  topFeature: string | null;
  topModel: string | null;
}
