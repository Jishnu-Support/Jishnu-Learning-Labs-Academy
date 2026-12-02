import { createCanvas } from '@napi-rs/canvas';
import { access, copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import mammoth from 'mammoth';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker } from 'tesseract.js';
import WordExtractor from 'word-extractor';
import type { z } from 'zod';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/http-error.js';
import { importedQuestionDraftSchema } from './learning.schemas.js';

type ImportedQuestionDraft = z.infer<typeof importedQuestionDraftSchema>;
type SupportedExtension = '.pdf' | '.jpg' | '.jpeg' | '.doc' | '.docx';
type QuestionBlock = { number: number | null; lines: string[]; answer: string };
type LanguagePackage = { langPath: string };

const require = createRequire(import.meta.url);
const languagePackages = ['eng', 'tam'].map((code) => ({
  code,
  package: require(`@tesseract.js-data/${code}`) as LanguagePackage,
}));

function isNodeError(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

function privateOcrDataDirectory(): string {
  const root = isAbsolute(env.MEDIA_STORAGE_DIR)
    ? resolve(env.MEDIA_STORAGE_DIR)
    : resolve(process.cwd(), env.MEDIA_STORAGE_DIR);
  return join(root, 'ocr-languages');
}

async function ensureOcrLanguageData(): Promise<string> {
  const directory = privateOcrDataDirectory();
  await mkdir(directory, { recursive: true });
  for (const { code, package: languagePackage } of languagePackages) {
    const destination = join(directory, `${code}.traineddata.gz`);
    try {
      await access(destination);
    } catch (error) {
      if (!isNodeError(error, 'ENOENT')) throw error;
      await copyFile(join(languagePackage.langPath, `${code}.traineddata.gz`), destination);
    }
  }
  return directory;
}

async function createLocalOcrWorker() {
  const languagePath = await ensureOcrLanguageData();
  return createWorker('eng+tam', 1, {
    langPath: `${languagePath}${sep}`,
    gzip: true,
    cacheMethod: 'none',
  });
}

function detectedExtension(name: string): SupportedExtension {
  const extension = extname(name).toLowerCase();
  if (['.pdf', '.jpg', '.jpeg', '.doc', '.docx'].includes(extension)) return extension as SupportedExtension;
  throw new HttpError(415, 'Upload a PDF, JPEG/JPG, DOC, or DOCX file');
}

function hasOleHeader(buffer: Buffer): boolean {
  return buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
}

async function validateFileType(name: string, buffer: Buffer): Promise<SupportedExtension> {
  const extension = detectedExtension(name);
  const detected = await fileTypeFromBuffer(buffer);
  const matches = extension === '.pdf'
    ? detected?.mime === 'application/pdf'
    : extension === '.jpg' || extension === '.jpeg'
      ? detected?.mime === 'image/jpeg'
      : extension === '.docx'
        ? buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
        : hasOleHeader(buffer);
  if (!matches) throw new HttpError(415, 'The file contents do not match the selected document format');
  return extension;
}

function questionNumber(line: string): { number: number; prompt: string } | null {
  const labelled = line.match(/^(?:question|q)\s*(\d{1,3})\s*[:.)-]\s*(.+)$/i);
  const numbered = line.match(/^(\d{1,3})[.)]\s+(.+)$/);
  const match = labelled ?? numbered;
  return match ? { number: Number(match[1]), prompt: match[2]!.trim() } : null;
}

function answerKey(text: string): Map<number, string> {
  const section = text.match(/(?:answer\s*key|answers)\s*[:-]([\s\S]*)$/i)?.[1];
  if (!section) return new Map();
  const answers = new Map<number, string>();
  const pattern = /(?:\bq\s*)?(\d{1,3})\s*[:.)-]?\s*(true|false|[a-z])\b/gi;
  for (const match of section.matchAll(pattern)) answers.set(Number(match[1]), match[2]!);
  return answers;
}

function splitQuestionBlocks(text: string): QuestionBlock[] {
  const blocks: QuestionBlock[] = [];
  let current: QuestionBlock | null = null;
  let inAnswerKey = false;
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const answers = answerKey(text);
  const pushCurrent = () => {
    if (current) blocks.push(current);
    current = null;
  };
  for (const line of lines) {
    if (/^(?:answer\s*key|answers)\s*[:-]/i.test(line)) {
      pushCurrent();
      inAnswerKey = true;
      continue;
    }
    if (inAnswerKey) continue;
    const start = questionNumber(line);
    if (start) {
      pushCurrent();
      current = { number: start.number, lines: [start.prompt], answer: '' };
      continue;
    }
    if (!current && line.endsWith('?')) {
      current = { number: null, lines: [line], answer: '' };
      continue;
    }
    if (!current) continue;
    const answer = line.match(/^(?:answer|ans|correct\s*answer|solution)\s*[:=-]\s*(.+)$/i);
    if (answer) current.answer = answer[1]!.trim();
    else current.lines.push(line);
  }
  pushCurrent();
  return blocks.map((block) => ({
    ...block,
    answer: block.answer || (block.number === null ? '' : answers.get(block.number) ?? ''),
  })).filter((block) => block.lines.length > 0);
}

export function parseQuestionBlocks(text: string): ImportedQuestionDraft[] {
  const blocks = splitQuestionBlocks(text);
  return blocks.slice(0, 100).flatMap((block) => {
    const promptLines: string[] = [];
    const options: Array<{ label: string; text: string }> = [];
    let answer = block.answer;
    for (const line of block.lines) {
      const option = line.match(/^([A-Z])[).:-]\s*(.+)$/i);
      if (option) {
        options.push({ label: option[1]!.toUpperCase(), text: option[2]!.trim() });
        continue;
      }
      const inlineAnswer = line.match(/^(?:answer|ans|correct\s*answer|solution)\s*[:=-]\s*(.+)$/i);
      if (inlineAnswer) answer = inlineAnswer[1]!.trim();
      else promptLines.push(line);
    }
    const prompt = promptLines.join(' ').trim();
    if (prompt.length < 2) return [];
    const optionValues = options.map(({ text }) => text);
    const explicitTrueFalse = /\btrue\s*(?:\/|or)\s*false\b/i.test(prompt);
    const isTrueFalse = optionValues.length === 2 &&
      optionValues.every((value) => ['true', 'false'].includes(value.toLowerCase())) || explicitTrueFalse;
    const isMultiSelect = /\b(select|choose)\s+all\b/i.test(prompt) || answer.includes(',');
    let type: ImportedQuestionDraft['type'] = 'SHORT_ANSWER';
    let questionOptions: string[] | null = null;
    let correctAnswer: unknown = answer;
    if (isTrueFalse) {
      type = 'TRUE_FALSE';
      questionOptions = optionValues.length === 2 ? optionValues : ['True', 'False'];
      correctAnswer = answer.trim().toLowerCase();
    } else if (optionValues.length >= 2) {
      type = isMultiSelect ? 'MCQ_MULTIPLE' : 'MCQ_SINGLE';
      questionOptions = optionValues;
      const answerLabels = answer.split(',').map((item) => item.trim());
      const mapped = answerLabels.map((item) => {
        const labelMatch = item.match(/^([A-Z])(?:[).:-])?$/i);
        if (labelMatch) return options.find((option) => option.label === labelMatch[1]!.toUpperCase())?.text ?? '';
        return optionValues.find((option) => option.toLowerCase() === item.toLowerCase()) ?? item;
      }).filter(Boolean);
      correctAnswer = isMultiSelect ? mapped : mapped[0] ?? '';
    }
    const result = importedQuestionDraftSchema.safeParse({
      type,
      prompt,
      options: questionOptions,
      correctAnswer,
      topic: 'Uploaded Questions',
      difficulty: 'BEGINNER',
      marks: 1,
      explanation: null,
    });
    return result.success ? [result.data] : [];
  });
}

async function recognizeImage(image: Buffer): Promise<string> {
  const worker = await createLocalOcrWorker();
  try {
    const result = await worker.recognize(image);
    return result.data.text;
  } finally {
    await worker.terminate();
  }
}

async function extractPdf(buffer: Buffer): Promise<string> {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });
  const document = await loadingTask.promise;
  try {
    if (document.numPages > 30) throw new HttpError(413, 'PDF files may contain up to 30 pages');
    const pages: string[] = [];
    let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
    try {
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        let previousY: number | null = null;
        const pageText = content.items.reduce((text, item) => {
          if (!('str' in item) || !item.str.trim()) return text;
          const y = item.transform[5] ?? previousY ?? 0;
          const separator = previousY === null ? '' : Math.abs(y - previousY) > 2 ? '\n' : ' ';
          previousY = y;
          return `${text}${separator}${item.str.trim()}`;
        }, '').trim();
        if (pageText.length >= 40) {
          pages.push(pageText);
          continue;
        }
        const viewport = page.getViewport({ scale: 1.75 });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const context = canvas.getContext('2d');
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: context as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;
        worker ??= await createLocalOcrWorker();
        const ocrText = (await worker.recognize(canvas.toBuffer('image/png'))).data.text;
        pages.push(ocrText.length > pageText.length ? ocrText : pageText);
      }
    } finally {
      await worker?.terminate();
    }
    return pages.join('\n');
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractPracticeQuestionDrafts(name: string, buffer: Buffer): Promise<ImportedQuestionDraft[]> {
  if (!buffer.length) throw new HttpError(400, 'Choose a non-empty document to upload');
  const extension = await validateFileType(name, buffer);
  let text: string;
  try {
    if (extension === '.pdf') {
      text = await extractPdf(buffer);
    } else if (extension === '.jpg' || extension === '.jpeg') {
      text = await recognizeImage(buffer);
    } else if (extension === '.docx') {
      text = (await mammoth.extractRawText({ buffer })).value;
    } else {
      text = (await new WordExtractor().extract(buffer)).getBody();
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(422, 'The document could not be read. Try another file or enter the questions manually.');
  }
  if (text.length > 2_000_000) throw new HttpError(413, 'Extracted document text must be 2 MB or smaller');
  const questions = parseQuestionBlocks(text);
  if (!questions.length) {
    throw new HttpError(422, 'No questions were detected. Use numbered questions or enter the questions manually.');
  }
  return questions;
}

export function safeQuestionImportFileName(name: string): string {
  const leafName = name.replace(/\\/g, '/').split('/').pop() ?? '';
  return Array.from(leafName)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .slice(0, 255) || 'questions-document';
}

