export type ChatRole = 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatSource {
  title?: string;
  url: string;
}

export interface ChatToolCallRecord {
  toolName: string;
  args: unknown;
  result?: unknown;
}

export type ChatStreamEvent =
  | {
      type: 'conversation';
      conversationId: string;
      title: string;
      model: string;
    }
  | { type: 'heartbeat'; timestamp: number; status: string }
  | { type: 'reasoning'; content: string }
  | { type: 'tool_call'; toolName: string; args: unknown }
  | { type: 'tool_result'; toolName: string; result: unknown }
  | { type: 'text'; content: string }
  | { type: 'sources'; sources: ChatSource[] }
  | { type: 'done'; finishReason: string }
  | { type: 'error'; message: string };

export interface StreamContext {
  sendEvent: (event: ChatStreamEvent) => void;
  setStatus: (status: string) => void;
  collectedSources: ChatSource[];
  collectedToolCalls: ChatToolCallRecord[];
  onReasoning: (chunk: string) => void;
  onText: (chunk: string) => void;
}

export interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
  score?: number;
}

export interface TavilySearchResponse {
  answer?: string;
  results: TavilySearchResult[];
}

export type ChatProvider = 'google' | 'groq';

export interface ChatModelOption {
  id: string;
  label: string;
  provider: ChatProvider | 'auto';
  description: string;
}

export type GenerateFileFormat = 'md' | 'txt' | 'csv' | 'json' | 'html';

export interface CreateGeneratedFileInput {
  name: string;
  content: string;
  format: GenerateFileFormat;
  folderId?: string | null;
}
