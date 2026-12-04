import { tool } from 'ai';
import z from 'zod';
import * as fileService from './file.service';
import * as folderService from './folder.service';
import * as trashService from './trash.service';
import * as userService from './user.service';
import * as fileGenerationService from './fileGenerator.service';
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

const documentThemeSchema = z
  .enum(['indigo', 'emerald', 'ocean', 'sunset', 'slate'])
  .nullish();

const documentStatSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
});

const documentTableSchema = z.object({
  headers: z.array(z.string()).min(1),
  rows: z.array(z.array(z.string())),
});

const documentSectionSchema = z.object({
  heading: z.string().nullish(),
  body: z.string().nullish(),
  bullets: z.array(z.string()).nullish(),
  callout: z.string().nullish(),
  stats: z.array(documentStatSchema).nullish(),
  table: documentTableSchema.nullish(),
});

const mapSection = (s: z.infer<typeof documentSectionSchema>) => ({
  heading: s.heading ?? undefined,
  body: s.body ?? undefined,
  bullets: s.bullets ?? undefined,
  callout: s.callout ?? undefined,
  stats: s.stats ?? undefined,
  table: s.table ?? undefined,
});

const runBinaryFileTool = async (
  userId: string,
  {
    buildBuffer,
    format,
    name,
    folderId,
  }: {
    name: string;
    format: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'png';
    folderId?: string | null;
    buildBuffer: () => Promise<Buffer>;
  },
) => {
  try {
    const buffer = await buildBuffer();

    return await fileService.createBinaryGeneratedFile(userId, {
      buffer,
      format,
      name,
      folderId,
    });
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : `Failed to create ${format} file`,
    };
  }
};

export const buildUserWriteTools = (userId: string) => ({
  create_file: tool({
    description:
      "Create and save a new file (.md, .txt, .csv, .json, .html, or .svg) in the user's Searchy drive",
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(120)
        .describe('Filename (with or without extension)'),
      format: z
        .enum(['md', 'txt', 'csv', 'json', 'html', 'svg'])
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
  create_pdf: tool({
    description:
      "Create and save a styled, colorful PDF document (.pdf) in the user's Searchy drive",
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(120)
        .describe('Filename (with or without .pdf)'),
      title: z.string().min(1).describe('Document title'),
      subtitle: z.string().nullish().describe('Optional banner subtitle'),
      theme: documentThemeSchema.describe('Color palette theme'),
      sections: z.array(documentSectionSchema).min(1),
      folderId: z.uuid().nullish(),
    }),
    execute: ({ name, title, subtitle, theme, sections, folderId }) =>
      runBinaryFileTool(userId, {
        name,
        format: 'pdf',
        folderId,
        buildBuffer: () =>
          fileGenerationService.buildPdfBuffer({
            title,
            subtitle: subtitle ?? undefined,
            theme: theme ?? undefined,
            sections: sections.map(mapSection),
          }),
      }),
  }),
  create_docx: tool({
    description:
      "Create and save a styled, colorful Word document (.docx) in the user's Searchy drive",
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(120)
        .describe('Filename (with or without .docx)'),
      title: z.string().min(1).describe('Document title'),
      subtitle: z.string().nullish().describe('Optional banner subtitle'),
      theme: documentThemeSchema.describe('Color palette theme'),
      sections: z.array(documentSectionSchema).min(1),
      folderId: z.uuid().nullish(),
    }),
    execute: ({ name, title, subtitle, theme, sections, folderId }) =>
      runBinaryFileTool(userId, {
        name,
        format: 'docx',
        folderId,
        buildBuffer: () =>
          fileGenerationService.buildDocxBuffer({
            title,
            subtitle: subtitle ?? undefined,
            theme: theme ?? undefined,
            sections: sections.map(mapSection),
          }),
      }),
  }),
  create_xlsx: tool({
    description:
      "Create and save a styled Excel spreadsheet (.xlsx) in the user's Searchy drive",
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(120)
        .describe('Filename (with or without .xlsx)'),
      theme: documentThemeSchema.describe('Header & row accent color theme'),
      sheets: z
        .array(
          z.object({
            name: z.string().min(1).max(31),
            columns: z.array(z.string()).min(1),
            rows: z.array(
              z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])),
            ),
          }),
        )
        .min(1),
      folderId: z.uuid().nullish(),
    }),
    execute: ({ name, theme, sheets, folderId }) =>
      runBinaryFileTool(userId, {
        name,
        format: 'xlsx',
        folderId,
        buildBuffer: () =>
          fileGenerationService.buildXlsxBuffer({
            theme: theme ?? undefined,
            sheets,
          }),
      }),
  }),
  create_pptx: tool({
    description:
      "Create and save a styled, colorful PowerPoint presentation (.pptx) in the user's Searchy drive",
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(120)
        .describe('Filename (with or without .pptx)'),
      title: z.string().nullish().describe('Optional cover slide title'),
      subtitle: z.string().nullish().describe('Optional cover slide subtitle'),
      theme: documentThemeSchema.describe('Color palette theme'),
      slides: z
        .array(
          z.object({
            title: z.string().min(1),
            subtitle: z.string().nullish(),
            bullets: z.array(z.string()).nullish(),
            callout: z.string().nullish(),
            stats: z.array(documentStatSchema).nullish(),
            table: documentTableSchema.nullish(),
            notes: z.string().nullish(),
          }),
        )
        .min(1),
      folderId: z.uuid().nullish(),
    }),
    execute: ({ name, title, subtitle, theme, slides, folderId }) =>
      runBinaryFileTool(userId, {
        name,
        format: 'pptx',
        folderId,
        buildBuffer: () =>
          fileGenerationService.buildPptxBuffer({
            title: title ?? undefined,
            subtitle: subtitle ?? undefined,
            theme: theme ?? undefined,
            slides: slides.map((s) => ({
              title: s.title,
              subtitle: s.subtitle ?? undefined,
              bullets: s.bullets ?? undefined,
              callout: s.callout ?? undefined,
              stats: s.stats ?? undefined,
              table: s.table ?? undefined,
              notes: s.notes ?? undefined,
            })),
          }),
      }),
  }),
  generate_image: tool({
    description:
      "Generate a PNG image from a text prompt and save it to the user's Searchy drive",
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(120)
        .describe('Filename (with or without .png)'),
      prompt: z
        .string()
        .min(1)
        .describe('Detailed visual prompt for image generation'),
      aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).nullish(),
      folderId: z.uuid().nullish(),
    }),
    execute: ({ name, prompt, aspectRatio, folderId }) =>
      runBinaryFileTool(userId, {
        name,
        format: 'png',
        folderId,
        buildBuffer: () =>
          fileGenerationService.buildGeneratedImageBuffer({
            prompt,
            aspectRatio: aspectRatio ?? undefined,
          }),
      }),
  }),
});
