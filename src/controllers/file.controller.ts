import { BadRequestError, UnauthorizedError } from '@/errors/app.error';

import type { AuthRequest } from '@/types';
import type {
  FileIdParamInput,
  searchFilesQueryInput,
  UploadFileInput,
} from '@/validators/storage.validator';
import * as fileService from '@/services/file.service';
import type { Response } from 'express';
import { Readable } from 'node:stream';

export const uploadFile = async (
  req: AuthRequest<Record<string, never>, unknown, UploadFileInput>,
  res: Response,
) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  if (!req.file) {
    throw new BadRequestError('No file provided');
  }

  const newFile = await fileService.uploadUserFile(
    req.userId,
    req.file,
    req.body.folderId,
  );

  res.status(201).json({ file: newFile });
};

export const getRootFiles = async (req: AuthRequest, res: Response) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const files = await fileService.getUserRootFiles(req.userId);

  res.json({ files });
};

export const getFileDownloadUrl = async (
  req: AuthRequest<FileIdParamInput>,
  res: Response,
) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const result = await fileService.getFileDownloadUrl(
    req.userId,
    req.params.id,
  );

  res.json(result);
};

export const deleteFile = async (
  req: AuthRequest<FileIdParamInput>,
  res: Response,
) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const result = await fileService.deleteUserFile(req.userId, req.params.id);

  res.json(result);
};

export const searchFiles = async (
  req: AuthRequest<
    Record<string, never>,
    unknown,
    unknown,
    searchFilesQueryInput
  >,
  res: Response,
) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const query = req.query.query ? req.query.query.trim() : '';

  if (!query) {
    throw new BadRequestError('Search query is required');
  }

  const result = await fileService.searchUserFiles(req.userId, query);
  res.json(result);
};

export const getFileContent = async (
  req: AuthRequest<FileIdParamInput>,
  res: Response,
) => {
  if (!req.userId) {
    throw new UnauthorizedError();
  }

  const { file, body, contentLength } = await fileService.getFileContentStream(
    req.userId,
    req.params.id,
  );

  res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `inline; filename=${encodeURIComponent(file.name)}`,
  );

  if (contentLength !== undefined) {
    res.setHeader('Content-length', String(contentLength));
  }

  if (body instanceof Readable) {
    body.on('error', (err) => {
      if (!res.headersSent) {
        res.status(500).json({ message: 'Failed to stream file content' });
        return;
      }
      res.destroy(err);
    });

    body.pipe(res);
    return;
  }

  const bytes = await body.transformToByteArray();
  res.send(Buffer.from(bytes));
};
