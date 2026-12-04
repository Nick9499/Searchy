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

export type GenerateFileFormat = 'md' | 'txt' | 'csv' | 'json' | 'html' | 'svg';

export interface CreateGeneratedFileInput {
  name: string;
  content: string;
  format: GenerateFileFormat;
  folderId?: string | null;
}

export type DocumentTheme = 'indigo' | 'emerald' | 'ocean' | 'sunset' | 'slate';

export interface DocumentThemePalette {
  primary: string;
  secondary: string;
  lightBg: string;
  darkBg: string;
  textDark: string;
  textMuted: string;
  border: string;
}

export interface DocumentStat {
  label: string;
  value: string;
}

export interface DocumentTable {
  headers: string[];
  rows: string[][];
}

export interface DocumentSection {
  heading?: string;
  body?: string;
  bullets?: string[];
  callout?: string;
  stats?: DocumentStat[];
  table?: DocumentTable;
}

export interface CreateDocumentFileInput {
  name: string;
  title: string;
  subtitle?: string;
  theme?: DocumentTheme;
  sections: DocumentSection[];
  folderId?: string | null;
}

export interface SpreadsheetSheet {
  name: string;
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
}

export interface CreateSpreadsheetFileInput {
  name: string;
  theme?: DocumentTheme;
  sheets: SpreadsheetSheet[];
  folderId?: string | null;
}

export interface PresentationSlide {
  title: string;
  subtitle?: string;
  bullets?: string[];
  callout?: string;
  stats?: DocumentStat[];
  table?: DocumentTable;
  notes?: string;
}

export interface CreatePresentationFileInput {
  name: string;
  title?: string;
  subtitle?: string;
  theme?: DocumentTheme;
  slides: PresentationSlide[];
  folderId?: string | null;
}

export type GeneratedImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

export interface GenerateImageFileInput {
  name: string;
  prompt: string;
  aspectRatio?: GeneratedImageAspectRatio;
  folderId?: string | null;
}
