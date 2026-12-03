import { db } from '@/db';
import { files, folders } from '@/db/schema';
import { BadRequestError, NotFoundError } from '@/errors/app.error';
import { and, eq, ilike, isNull } from 'drizzle-orm';
import {
  getObjectFromS3,
  getPresignedDownloadUrl,
  uploadToS3,
} from './storage.service';
import crypto from 'node:crypto';
import type { CreateGeneratedFileInput } from '@/types';
import {
  BINARY_FILE_MIME_TYPES,
  GENERATED_FILE_MIME_TYPES,
  MAX_GENERATED_FILE_BYTES,
} from '@/constants/chat.constant';

const saveBufferAsUserFile = async (
  userId: string,
  {
    buffer,
    mimeType,
    name,
    folderId,
  }: {
    name: string;
    buffer: Buffer;
    mimeType: string;
    folderId?: string | null;
  },
) => {
  const targetFolderId = folderId || null;

  if (targetFolderId) {
    const [folder] = await db
      .select({ id: folders.id })
      .from(folders)
      .where(
        and(
          eq(folders.id, targetFolderId),
          eq(folders.userId, userId),
          isNull(folders.deletedAt),
        ),
      )
      .limit(1);

    if (!folder) {
      throw new NotFoundError('folder not found');
    }
  }

  const fileUuid = crypto.randomUUID();
  const safeFileName = name.replace(/[^a-zA-Z0-9.-]/g, '_');
  const storageKey = `uploads/${userId}/${fileUuid}-${safeFileName}`;

  await uploadToS3({
    buffer,
    mimeType,
    key: storageKey,
  });

  const [newFile] = await db
    .insert(files)
    .values({
      mimeType,
      name,
      size: buffer.byteLength,
      storageKey,
      userId,
      folderId: targetFolderId,
    })
    .returning();

  return newFile;
};

export const uploadUserFile = async (
  userId: string,
  file: Express.Multer.File,
  folderId?: string | null,
) => {
  return saveBufferAsUserFile(userId, {
    name: file.originalname,
    buffer: file.buffer,
    mimeType: file.mimetype,
    folderId,
  });
};

const saveGeneratedBuffer = async (
  userId: string,
  {
    buffer,
    extension,
    folderId,
    mimeType,
    name,
  }: {
    name: string;
    extension: string;
    buffer: Buffer;
    mimeType: string;
    folderId?: string | null;
  },
) => {
  const trimmedName = name.trim();

  if (!trimmedName) {
    throw new BadRequestError('File name can not be empty');
  }

  const fileName = trimmedName.toLowerCase().endsWith(extension)
    ? trimmedName
    : `${trimmedName}${extension}`;

  if (buffer.byteLength > MAX_GENERATED_FILE_BYTES) {
    throw new BadRequestError('Generated file exceeds 5 MB limit');
  }

  const newFile = await saveBufferAsUserFile(userId, {
    name: fileName,
    buffer,
    mimeType,
    folderId,
  });

  const downloadUrl = await getPresignedDownloadUrl(newFile.storageKey);

  return { file: newFile, downloadUrl };
};

export const createGeneratedFile = async (
  userId: string,
  input: CreateGeneratedFileInput,
) => {
  return saveGeneratedBuffer(userId, {
    name: input.name,
    buffer: Buffer.from(input.content, 'utf-8'),
    extension: `.${input.format}`,
    mimeType: GENERATED_FILE_MIME_TYPES[input.format],
    folderId: input.folderId,
  });
};

export const createBinaryGeneratedFile = async (
  userId: string,
  {
    name,
    buffer,
    format,
    folderId,
  }: {
    name: string;
    format: keyof typeof BINARY_FILE_MIME_TYPES;
    buffer: Buffer;
    folderId?: string | null;
  },
) => {
  return saveGeneratedBuffer(userId, {
    name,
    extension: `.${format}`,
    buffer,
    mimeType: BINARY_FILE_MIME_TYPES[format],
    folderId,
  });
};

export const getUserRootFiles = async (userId: string) => {
  return await db
    .select()
    .from(files)
    .where(
      and(
        eq(files.userId, userId),
        isNull(files.folderId),
        isNull(files.deletedAt),
      ),
    );
};

const getOwnedFile = async (userId: string, fileId: string) => {
  const [file] = await db
    .select()
    .from(files)
    .where(
      and(
        eq(files.id, fileId),
        eq(files.userId, userId),
        isNull(files.deletedAt),
      ),
    )
    .limit(1);

  if (!file) {
    throw new NotFoundError('File not found');
  }

  return file;
};

export const getFileDownloadUrl = async (userId: string, fileId: string) => {
  const file = await getOwnedFile(userId, fileId);
  const downloadUrl = await getPresignedDownloadUrl(file.storageKey);

  return { file, downloadUrl };
};

export const getFileContentStream = async (userId: string, fileId: string) => {
  const file = await getOwnedFile(userId, fileId);
  const object = await getObjectFromS3(file.storageKey);

  if (!object.Body) {
    throw new NotFoundError('File content not found');
  }

  return {
    file,
    body: object.Body,
    contentLength: object.ContentLength,
  };
};

export const deleteUserFile = async (userId: string, fileId: string) => {
  const now = new Date();
  const [deleted] = await db
    .update(files)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(files.id, fileId),
        eq(files.userId, userId),
        isNull(files.deletedAt),
      ),
    )
    .returning({ id: files.id });

  if (!deleted) {
    throw new NotFoundError('File not found');
  }

  return { message: 'File moved to trash' };
};

export const searchUserFiles = async (userId: string, query: string) => {
  const matchedFiles = await db
    .select()
    .from(files)
    .where(
      and(
        eq(files.userId, userId),
        isNull(files.deletedAt),
        ilike(files.name, `%${query}%`),
      ),
    );

  return { files: matchedFiles, count: matchedFiles.length };
};
