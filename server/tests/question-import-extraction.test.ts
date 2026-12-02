import { describe, expect, it } from 'vitest';
import { HttpError } from '../src/utils/http-error.js';
import { extractPracticeQuestionDrafts, parseQuestionBlocks } from '../src/modules/learning/question-import-extraction.service.js';

function makeTextPdf(lines: string[]) {
  const textStream = [
    'BT',
    '/F1 12 Tf',
    '72 720 Td',
    ...lines.map((line, index) => `${index ? '0 -18 Td\n' : ''}(${line.replace(/([\\()])/g, '\\$1')}) Tj`),
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(textStream)} >>\nstream\n${textStream}\nendstream`,
  ];
  let document = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(document));
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const crossReferenceOffset = Buffer.byteLength(document);
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  document += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${crossReferenceOffset}\n%%EOF`;
  return Buffer.from(document);
}

describe('practice question document extraction', () => {
  it('parses numbered MCQs and true/false questions with their answer key', () => {
    const questions = parseQuestionBlocks([
      '1. Which number is even?',
      'A) Three',
      'B) Four',
      '',
      '2. The earth orbits the sun (True/False)',
      '',
      'Answer Key:',
      '1. B',
      '2. True',
    ].join('\n'));

    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({
      type: 'MCQ_SINGLE',
      prompt: 'Which number is even?',
      options: ['Three', 'Four'],
      correctAnswer: 'Four',
    });
    expect(questions[1]).toMatchObject({
      type: 'TRUE_FALSE',
      prompt: 'The earth orbits the sun (True/False)',
      options: ['True', 'False'],
      correctAnswer: 'true',
    });
  });

  it('rejects unsupported file extensions before trying to parse file contents', async () => {
    await expect(extractPracticeQuestionDrafts('questions.txt', Buffer.from('not a question document')))
      .rejects.toMatchObject<HttpError>({ status: 415 });
  });

  it('extracts questions from a text PDF', async () => {
    const questions = await extractPracticeQuestionDrafts('questions.pdf', makeTextPdf([
      '1. Which number is even?',
      'A) Three',
      'B) Four',
      'Answer: B',
    ]));

    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      type: 'MCQ_SINGLE',
      prompt: 'Which number is even?',
      options: ['Three', 'Four'],
      correctAnswer: 'Four',
    });
  });
});
