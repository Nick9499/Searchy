import { tool } from 'ai';
import z from 'zod';
import * as fileService from './file.service';
import * as folderService from './folder.service';
import * as trashService from './trash.service';
import * as userService from './user.service';
import { env } from '@/config/env';
import { TAVILY_SEARCH_URL } from '@/constants/chat.constant';
import type { TavilySearchResponse } from '@/types';

export const buildUserReadTools = (userId: string) => ({
  search_files: tool({
    description: "Search the user's files by filename or partial name match",
    inputSchema: z.object({
      query: z.string().min(1).describe('The filename search query'),
    }),
    execute: async ({ query }) => fileService.searchUserFiles(userId, query),
  }),
  list_root_files: tool({
    description:
      "List all active files in the user's root directory (not inside any folder)",
    inputSchema: z.object({}),
    execute: async () => fileService.getUserRootFiles(userId),
  }),
  list_folders: tool({
    description: "List all root folders in the user's workspace",
    inputSchema: z.object({}),
    execute: async () => folderService.getUserRootFolder(userId),
  }),
  get_folder_content: tool({
    description:
      'Get the metadata, subfolders, and files inside a specific folder by folder ID',
    inputSchema: z.object({
      folderId: z.uuid().describe('The UUID of the folder to inspect'),
    }),
    execute: async ({ folderId }) =>
      folderService.getFolderContents(userId, folderId),
  }),
  get_trash: tool({
    description:
      "List all soft-deleted files and folder currently in the user's trash",
    inputSchema: z.object({}),
    execute: async () => trashService.getUserTrash(userId),
  }),
  get_user_profile: tool({
    description:
      "Get the current authenticated user's profile details (namem email, role, orgId).",
    inputSchema: z.object({}),
    execute: async () => userService.getUserProfile(userId),
  }),
});

export const buildWebSearchTools = () => ({
  web_search: tool({
    description:
      'Search the public web for up-to-date information, news, documentation, or facts',
    inputSchema: z.object({
      query: z.string().min(1).describe('The search query for the web'),
    }),
    execute: async ({ query }) => {
      if (!env.TAVILY_API_KEY) {
        return { error: 'Web search is not configured' };
      }

      const response = await fetch(TAVILY_SEARCH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: env.TAVILY_API_KEY,
          query,
          search_depth: 'basic',
          include_answer: true,
          max_result: 5,
        }),
      });

      if (!response.ok) {
        return { error: `Web search failed with status ${response.status}` };
      }

      const data = (await response.json()) as TavilySearchResponse;

      return {
        answer: data.answer,
        results: data.results.map((r) => ({
          title: r.title,
          url: r.url,
          content: r.content,
        })),
      };
    },
  }),
});

export const buildUserWriteTools = (userId: string) => ({
  create_file: tool({
    description:
      "Create and save a new file (.md, .txt, .csv, .json, or .html) in the user's Searchy drive",
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(120)
        .describe('Filename (with or without extension)'),
      format: z
        .enum(['md', 'txt', 'csv', 'json', 'html'])
        .describe('The file format/extension to generate'),
      content: z.string().min(1).describe('The full text content of the file'),
      folderId: z
        .uuid()
        .nullish()
        .describe(
          'Optional target folder UUID; omit or pass null to save in root',
        ),
    }),
    execute: async ({ name, format, content, folderId }) => {
      try {
        return await fileService.createGeneratedFile(userId, {
          name,
          content,
          format,
          folderId,
        });
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Failed to create file',
        };
      }
    },
  }),
  create_folder: tool({
    description: "Create a new folder in the user's Searchy drive",
    inputSchema: z.object({
      name: z.string().min(1).max(120).describe('The name of the new folder'),
      parentId: z
        .uuid()
        .nullish()
        .describe(
          'Optional parent folder UUID; omit or pass null to create in root',
        ),
    }),
    execute: async ({ name, parentId }) => {
      try {
        return await folderService.createFolder(userId, {
          name,
          parentId: parentId ?? undefined,
        });
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Failed to create folder',
        };
      }
    },
  }),
});
