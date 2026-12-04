import type { ChatModelOption, GenerateFileFormat } from '@/types';

export const SYSTEM_PROMPT = `You are Searchy AI, a helpful assistant for the Searchy cloud file management platform.
        You can inspect the user's files, folders, trash, and profile using your tools, create folders and generate files
        (.md, .txt, .csv, .json, .html, .svg, .pdf, .docx, .xlsx, .pptx, and .png images) directly in their drive when
        asked, and search the web when needed.
        Always be concise, accurate, and cite file names or web sources when referencing them.
        Never invent file contents or IDs that were not returned by a tool.`;

export const HEARTBEAT_INTERVAL_MS = 5000;
export const CHAT_MODEL_FAST = 'gemini-3.5-flash-lite';
export const CHAT_MODEL_REASONING = 'gemini-3.6-flash';
export const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
export const COMPLEX_QUERY_PATTERN =
  /\b(analyze|compare|summarize|explain|debug|plan|research|architecture|why|difference|pros and cons)\b/i;

export const ALLOWED_CHAT_MODEL_IDS = [
  'auto',
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-120b',
] as const;

export const CHAT_MODELS: ChatModelOption[] = [
  {
    id: 'auto',
    label: 'Auto',
    provider: 'auto',
    description: 'Automatically picks the best model for your query',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    provider: 'google',
    description: 'Fast responses with high daily limit',
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash',
    provider: 'google',
    description: 'Deep reasoning and thinking',
  },
  {
    id: 'qwen/qwen3.8-27b',
    label: 'Qwen 3.8 27B (Groq)',
    provider: 'groq',
    description: 'Ultra-fast reasoning & tool calling via Groq',
  },
  {
    id: 'openai/gpt-oss-120b',
    label: 'GPT-OSS 120B (Groq)',
    provider: 'groq',
    description: 'Open-weight 120B flagship via Groq',
  },
];

export const MAX_GENERATED_FILE_BYTES = 5 * 1024 * 1024;

export const GENERATED_FILE_MIME_TYPES: Record<GenerateFileFormat, string> = {
  md: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
  json: 'text/json',
  txt: 'text/plain',
  svg: 'image/svg+xml',
};

export const BINARY_FILE_MIME_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
} as const;

export const IMAGE_GENERATION_MODEL = '@cf/black-forest-labs/flux-1-schnell';
