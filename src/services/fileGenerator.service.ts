import type {
  CreateDocumentFileInput,
  CreatePresentationFileInput,
  CreateSpreadsheetFileInput,
  GenerateImageFileInput,
} from '@/types';
import PDFDocument from 'pdfkit';
import ExcelJs from 'exceljs';
import PptxGenJS from 'pptxgenjs';
import { HeadingLevel, Paragraph, Document, Packer } from 'docx';
import { env } from '@/config/env';
import { BadRequestError } from '@/errors/app.error';
import { IMAGE_GENERATION_MODEL } from '@/constants/chat.constant';

export const buildPdfBuffer = ({
  sections,
  title,
}: Pick<CreateDocumentFileInput, 'title' | 'sections'>): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).font('Helvetica-Bold').text(title);
    doc.moveDown(1);

    for (const section of sections) {
      if (section.heading) {
        doc.fontSize(14).font('Helvetica-Bold').text(section.heading);
        doc.moveDown(0.4);
      }

      if (section.body) {
        doc.fontSize(11).font('Helvetica').text(section.body, {
          lineGap: 3,
        });
        doc.moveDown(0.6);
      }

      if (section.bullets && section.bullets.length > 0) {
        doc.fontSize(11).font('Helvetica');
        for (const item of section.bullets) {
          doc.text(`•  ${item}`, { indent: 12, lineGap: 2 });
        }
        doc.moveDown(0.6);
      }
    }

    doc.end();
  });
};

export const buildDocxBuffer = async ({
  sections,
  title,
}: Pick<CreateDocumentFileInput, 'title' | 'sections'>): Promise<Buffer> => {
  const children: Paragraph[] = [
    new Paragraph({
      text: title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 240 },
    }),
  ];

  for (const section of sections) {
    if (section.heading) {
      children.push(
        new Paragraph({
          text: section.heading,
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 200, after: 100 },
        }),
      );
    }

    if (section.body) {
      children.push(
        new Paragraph({
          text: section.body,
          spacing: { after: 140 },
        }),
      );
    }

    if (section.bullets) {
      for (const item of section.bullets) {
        children.push(
          new Paragraph({
            text: item,
            bullet: { level: 0 },
            spacing: { after: 60 },
          }),
        );
      }
    }
  }

  const doc = new Document({ sections: [{ children }] });

  return Packer.toBuffer(doc);
};

export const buildXlsxBuffer = async ({
  sheets,
}: Pick<CreateSpreadsheetFileInput, 'sheets'>): Promise<Buffer> => {
  const workbook = new ExcelJs.Workbook();

  for (const sheetData of sheets) {
    const safeName = sheetData.name.slice(0, 31) || 'Sheet1';
    const worksheet = workbook.addWorksheet(safeName);

    const headerRow = worksheet.addRow(sheetData.columns);
    headerRow.font = { bold: true };

    for (const row of sheetData.rows) {
      worksheet.addRow(row);
    }

    worksheet.columns.forEach((column, idx) => {
      const headerLen = sheetData.columns[idx]?.length ?? 10;
      column.width = Math.min(Math.max(headerLen + 6, 14), 45);
    });
  }

  const output = await workbook.xlsx.writeBuffer();
  return Buffer.from(output);
};

export const buildPptxBuffer = async ({
  slides,
  title,
}: Pick<CreatePresentationFileInput, 'title' | 'slides'>): Promise<Buffer> => {
  const pptx = new PptxGenJS();

  if (title) {
    const cover = pptx.addSlide();
    cover.addText(title, {
      x: 0.8,
      y: 2.2,
      w: 8.4,
      h: 1.5,
      fontSize: 32,
      bold: true,
      align: 'center',
    });
  }

  for (const slideData of slides) {
    const slide = pptx.addSlide();
    slide.addText(slideData.title, {
      x: 0.6,
      y: 0.4,
      w: 8.8,
      h: 0.7,
      fontSize: 24,
      bold: true,
    });

    if (slideData.bullets && slideData.bullets.length > 0) {
      slide.addText(
        slideData.bullets.map((text) => ({
          text,
          options: { bullet: true, breakLine: true },
        })),
        {
          x: 0.7,
          y: 1.3,
          w: 8.6,
          h: 3.8,
          fontSize: 16,
          valign: 'top',
        },
      );
    }

    if (slideData.notes) {
      slide.addNotes(slideData.notes);
    }
  }

  const output = await pptx.write({ outputType: 'nodebuffer' });

  return Buffer.isBuffer(output) ? output : Buffer.from(output as ArrayBuffer);
};

export const buildGeneratedImageBuffer = async ({
  prompt,
  aspectRatio,
}: Pick<GenerateImageFileInput, 'prompt' | 'aspectRatio'>): Promise<Buffer> => {
  if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN) {
    throw new BadRequestError(
      'Image generation requires CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN',
    );
  }

  const finalPrompt =
    aspectRatio && aspectRatio !== '1:1'
      ? `${prompt} (${aspectRatio} aspect ratio)`
      : prompt;

  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${IMAGE_GENERATION_MODEL}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: finalPrompt,
        steps: 4,
      }),
    },
  );

  if (!resp.ok) {
    const errorText = await resp.text().catch(() => '');
    throw new BadRequestError(
      `Cloudflare image generation failed (${resp.status}): ${errorText || resp.statusText}`,
    );
  }

  const contentType = resp.headers.get('content-type') ?? '';

  if (contentType.includes('application/json')) {
    const data = (await resp.json()) as {
      result?: { image?: string };
      errors?: Array<{ message?: string }>;
    };

    const base64Image = data.result?.image;
    if (!base64Image) {
      const msg = data.errors?.[0]?.message || 'No image returned';
      throw new BadRequestError(`Cloudflare image generation failed: ${msg}`);
    }
    return Buffer.from(base64Image, 'base64');
  }

  const arrayBuffer = await resp.arrayBuffer();
  return Buffer.from(arrayBuffer);
};
