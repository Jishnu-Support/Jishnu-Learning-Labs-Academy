import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCanvas, loadImage, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { Express } from 'express';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { HttpError } from '../../utils/http-error.js';
import { resolveLibreOfficeCommand } from './libreoffice.js';

const maxOfficeConversionMs = 60_000;
const maxConvertedPdfBytes = 40 * 1024 * 1024;
const maxPageDimension = 2200;
const textPageWidth = 1240;
const textPageHeight = 1754;
const textPageMargin = 88;
const textLineHeight = 38;

export type LibraryFile = {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  extension: string;
};

function safeOriginalName(value: string) {
  return basename(value.replaceAll('\\', '/')).replace(/[\r\n"]/g, '').slice(0, 255);
}

export function validateLibraryFile(file: Express.Multer.File): LibraryFile {
  const extension = extname(file.originalname).toLowerCase();
  const mimeType = file.mimetype.toLowerCase();
  const bytes = file.buffer;
  const validPdf = extension === '.pdf' && mimeType === 'application/pdf' &&
    bytes.subarray(0, 5).toString('ascii') === '%PDF-';
  const validJpeg = ['.jpg', '.jpeg'].includes(extension) && mimeType === 'image/jpeg' &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const validPng = extension === '.png' && mimeType === 'image/png' &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const validDoc = extension === '.doc' && mimeType === 'application/msword' &&
    bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  const zipSignature = bytes[0] === 0x50 && bytes[1] === 0x4b &&
    ([0x03, 0x05, 0x07].includes(bytes[2] ?? -1)) && ([0x04, 0x06, 0x08].includes(bytes[3] ?? -1));
  const hasOfficeEntries = zipSignature && (
    (extension === '.docx' && mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' &&
      bytes.includes(Buffer.from('word/document.xml'))) ||
    (extension === '.pptx' && mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' &&
      bytes.includes(Buffer.from('ppt/presentation.xml')))
  );
  if (!validPdf && !validJpeg && !validPng && !validDoc && !hasOfficeEntries) {
    throw new HttpError(400, 'Upload a valid PDF, DOC, DOCX, PPTX, JPG, JPEG, or PNG file with a matching extension and MIME type');
  }
  if (file.size > 20 * 1024 * 1024) throw new HttpError(413, 'Library files must be 20 MB or smaller');
  const originalName = safeOriginalName(file.originalname);
  if (!originalName) throw new HttpError(400, 'The uploaded file must have a valid filename');
  return { buffer: bytes, originalName, mimeType, extension };
}

export async function convertOfficeDocumentToPdf(file: LibraryFile): Promise<Buffer> {
  if (file.extension !== '.doc' && file.extension !== '.docx' && file.extension !== '.pptx') return file.buffer;
  const libreOfficeCommand = resolveLibreOfficeCommand();
  if (!libreOfficeCommand) {
    throw new HttpError(503, 'LibreOffice was not found. Configure LIBREOFFICE_PATH to enable document previews.');
  }
  const directory = await mkdtemp(join(tmpdir(), 'jll-library-convert-'));
  const fileId = randomUUID();
  const sourcePath = join(directory, `${fileId}${file.extension}`);
  const outputPath = join(directory, `${fileId}.pdf`);
  try {
    await writeFile(sourcePath, file.buffer, { flag: 'wx' });
    await new Promise<void>((resolvePromise, reject) => {
      const child = spawn(libreOfficeCommand, [
        '--headless',
        '--nologo',
        '--nodefault',
        '--nofirststartwizard',
        `-env:UserInstallation=${pathToFileURL(join(directory, 'profile')).href}`,
        '--convert-to',
        'pdf',
        '--outdir',
        directory,
        sourcePath,
      ], { cwd: directory, windowsHide: true, shell: false, stdio: 'ignore' });
      const timeout = setTimeout(() => {
        child.kill();
        reject(new HttpError(504, 'Document conversion timed out'));
      }, maxOfficeConversionMs);
      child.once('error', (error) => {
        clearTimeout(timeout);
        if ('code' in error && error.code === 'ENOENT') {
          reject(new HttpError(503, 'DOC/DOCX/PPTX viewing requires LibreOffice on the server. Configure LIBREOFFICE_PATH.'));
          return;
        }
        reject(error);
      });
      child.once('close', (code) => {
        clearTimeout(timeout);
        if (code === 0) resolvePromise();
        else reject(new HttpError(422, 'The uploaded Office document could not be converted to PDF'));
      });
    });
    const outputStat = await stat(outputPath);
    if (!outputStat.isFile() || outputStat.size === 0 || outputStat.size > maxConvertedPdfBytes) {
      throw new HttpError(422, 'The converted document is empty or exceeds the 40 MB rendered-file limit');
    }
    const pdf = await readFile(outputPath);
    if (pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new HttpError(422, 'The Office conversion did not produce a valid PDF');
    }
    return pdf;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function textLines(text: string, context: Pick<SKRSContext2D, 'measureText'>) {
  const maxWidth = textPageWidth - textPageMargin * 2;
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function applyWatermark(canvas: Canvas, text: string) {
  const context = canvas.getContext('2d');
  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(-Math.PI / 6);
  context.globalAlpha = 0.2;
  context.fillStyle = '#14284b';
  context.font = 'bold 24px sans-serif';
  context.textAlign = 'center';
  for (let y = -canvas.height; y <= canvas.height; y += 180) {
    for (let x = -canvas.width; x <= canvas.width; x += 440) {
      context.fillText(text, x, y);
    }
  }
  context.restore();
}

export async function countDocumentPages(input: {
  buffer?: Buffer;
  mimeType?: string | null;
  contentText?: string | null;
}) {
  if (input.contentText) {
    const canvas = createCanvas(textPageWidth, textPageHeight);
    const context = canvas.getContext('2d');
    context.font = '20px sans-serif';
    const lines = textLines(input.contentText, context);
    const linesPerPage = Math.floor((textPageHeight - textPageMargin * 2) / textLineHeight);
    return Math.max(1, Math.ceil(lines.length / linesPerPage));
  }
  if (!input.buffer || !input.mimeType) throw new HttpError(404, 'Library document not found');
  if (input.mimeType.startsWith('image/')) return 1;
  const loadingTask = getDocument({ data: new Uint8Array(input.buffer), useSystemFonts: true });
  const document = await loadingTask.promise;
  try {
    return document.numPages;
  } finally {
    await loadingTask.destroy();
  }
}

export async function renderDocumentPage(input: {
  buffer?: Buffer;
  mimeType?: string | null;
  contentText?: string | null;
  pageNumber: number;
  watermark: string;
}) {
  if (!Number.isInteger(input.pageNumber) || input.pageNumber < 1) throw new HttpError(404, 'Document page not found');
  let canvas: Canvas;
  if (input.contentText) {
    canvas = createCanvas(textPageWidth, textPageHeight) as unknown as Canvas;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#14284b';
    context.font = '20px sans-serif';
    context.textBaseline = 'top';
    const lines = textLines(input.contentText, context);
    const linesPerPage = Math.floor((textPageHeight - textPageMargin * 2) / textLineHeight);
    const pageCount = Math.max(1, Math.ceil(lines.length / linesPerPage));
    if (input.pageNumber > pageCount) throw new HttpError(404, 'Document page not found');
    lines.slice((input.pageNumber - 1) * linesPerPage, input.pageNumber * linesPerPage)
      .forEach((line, index) => context.fillText(line, textPageMargin, textPageMargin + index * textLineHeight));
  } else {
    if (!input.buffer || !input.mimeType) throw new HttpError(404, 'Library document not found');
    if (input.mimeType.startsWith('image/')) {
      if (input.pageNumber !== 1) throw new HttpError(404, 'Document page not found');
      const image = await loadImage(input.buffer);
      const scale = Math.min(1, maxPageDimension / Math.max(image.width, image.height));
      canvas = createCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale))) as unknown as Canvas;
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    } else {
      const loadingTask = getDocument({ data: new Uint8Array(input.buffer), useSystemFonts: true });
      const document = await loadingTask.promise;
      try {
        if (input.pageNumber > document.numPages) throw new HttpError(404, 'Document page not found');
        const page = await document.getPage(input.pageNumber);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(1.5, maxPageDimension / Math.max(baseViewport.width, baseViewport.height));
        const viewport = page.getViewport({ scale });
        canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height)) as unknown as Canvas;
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: canvas.getContext('2d') as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;
        page.cleanup();
      } finally {
        await loadingTask.destroy();
      }
    }
  }
  applyWatermark(canvas, input.watermark);
  return canvas.toBuffer('image/png');
}
