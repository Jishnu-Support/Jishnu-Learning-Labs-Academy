import { env } from '../../config/env.js';

const STOP_WORDS = new Set([
  'the', 'is', 'in', 'at', 'of', 'and', 'a', 'an', 'to', 'for', 'on', 'with', 'as', 'by', 'it', 'that',
  'this', 'are', 'be', 'or', 'from', 'was', 'were', 'which', 'can', 'will', 'has', 'have', 'had', 'not',
  'but', 'they', 'their', 'its', 'into', 'than', 'then', 'when', 'where', 'how', 'what', 'why', 'who',
]);

function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  return [...new Set(words)];
}

export type AiEvaluationResult = {
  aiScore: number;
  aiFeedback: string;
  matchedConcepts: string[];
  missingConcepts: string[];
  wordCount: number;
  provider?: 'LOCAL_RUBRIC' | 'AZURE_OPENAI' | 'OPENAI' | 'GEMINI';
};

export function evaluateDescriptiveAnswer(input: {
  prompt: string;
  rubric?: string | null;
  expectedAnswer: unknown;
  studentAnswer: unknown;
  maxMarks: number;
  maxWords?: number | null;
}): AiEvaluationResult {
  const rawStudent = typeof input.studentAnswer === 'string'
    ? input.studentAnswer.trim()
    : JSON.stringify(input.studentAnswer ?? '').trim();

  if (!rawStudent) {
    return {
      aiScore: 0,
      aiFeedback: 'No answer was submitted.',
      matchedConcepts: [],
      missingConcepts: [],
      wordCount: 0,
    };
  }

  const wordCount = rawStudent.split(/\s+/).filter(Boolean).length;
  const referenceParts: string[] = [];
  if (input.rubric) referenceParts.push(input.rubric);
  if (typeof input.expectedAnswer === 'string') {
    referenceParts.push(input.expectedAnswer);
  } else if (Array.isArray(input.expectedAnswer)) {
    referenceParts.push(input.expectedAnswer.map(String).join(' '));
  } else if (input.expectedAnswer && typeof input.expectedAnswer === 'object') {
    referenceParts.push(
      Object.values(input.expectedAnswer as Record<string, unknown>)
        .flatMap((v) => (Array.isArray(v) ? v.map(String) : [String(v ?? '')]))
        .join(' '),
    );
  }

  const referenceKeywords = extractKeywords(referenceParts.join(' '));
  const studentLower = rawStudent.toLowerCase();
  const studentKeywords = extractKeywords(rawStudent);
  const studentSet = new Set(studentKeywords);

  const matchedConcepts = referenceKeywords.filter((kw) => {
    if (studentSet.has(kw) || studentLower.includes(kw)) return true;
    const stem = kw.length >= 5 ? kw.slice(0, -1) : kw;
    return studentKeywords.some((sk) => sk.startsWith(stem) || kw.startsWith(sk.length >= 5 ? sk.slice(0, -1) : sk));
  });
  const missingConcepts = referenceKeywords.filter((kw) => !matchedConcepts.includes(kw));

  const coverageRatio = referenceKeywords.length > 0
    ? matchedConcepts.length / referenceKeywords.length
    : Math.min(1, wordCount / 20);

  const lengthBonus = wordCount >= 12 ? 0.1 : wordCount >= 5 ? 0.05 : 0;
  const wordPenalty = input.maxWords && wordCount > input.maxWords ? 0.85 : 1;

  const rawScore = Math.min(1, coverageRatio * 0.9 + lengthBonus) * input.maxMarks * wordPenalty;
  const aiScore = Math.round(rawScore * 2) / 2;

  const feedbackParts = [
    `AI Rubric Evaluation: ${aiScore} / ${input.maxMarks} marks (${wordCount} words).`,
    matchedConcepts.length ? `Covered key concepts: ${matchedConcepts.slice(0, 8).join(', ')}.` : 'Few rubric concepts detected.',
    missingConcepts.length ? `Consider adding: ${missingConcepts.slice(0, 6).join(', ')}.` : 'All key rubric concepts addressed.',
  ];
  if (input.maxWords && wordCount > input.maxWords) {
    feedbackParts.push(`Note: Answer exceeded recommended limit of ${input.maxWords} words.`);
  }

  return {
    aiScore,
    aiFeedback: feedbackParts.join(' '),
    matchedConcepts,
    missingConcepts,
    wordCount,
    provider: 'LOCAL_RUBRIC',
  };
}

function parseLlmEvaluation(raw: string, maxMarks: number, wordCount: number, provider: 'AZURE_OPENAI' | 'OPENAI' | 'GEMINI'): AiEvaluationResult | null {
  try {
    const jsonText = raw.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const score = Number(parsed.aiScore ?? parsed.score);
    if (!Number.isFinite(score)) return null;
    const clamped = Math.round(Math.max(0, Math.min(maxMarks, score)) * 2) / 2;
    const feedback = typeof parsed.aiFeedback === 'string' && parsed.aiFeedback.trim()
      ? parsed.aiFeedback.trim()
      : typeof parsed.feedback === 'string' && parsed.feedback.trim()
        ? parsed.feedback.trim()
        : `AI Evaluation (${provider}): ${clamped} / ${maxMarks} marks.`;
    const matchedConcepts = Array.isArray(parsed.matchedConcepts) ? parsed.matchedConcepts.map(String) : [];
    const missingConcepts = Array.isArray(parsed.missingConcepts) ? parsed.missingConcepts.map(String) : [];
    return { aiScore: clamped, aiFeedback: feedback, matchedConcepts, missingConcepts, wordCount, provider };
  } catch {
    return null;
  }
}

export async function evaluateDescriptiveAnswerWithAI(input: {
  prompt: string;
  rubric?: string | null;
  expectedAnswer: unknown;
  studentAnswer: unknown;
  maxMarks: number;
  maxWords?: number | null;
}): Promise<AiEvaluationResult> {
  const local = evaluateDescriptiveAnswer(input);
  if (local.wordCount === 0) return local;

  const systemPrompt = 'You are a strict grading assistant. Return ONLY valid JSON with keys: aiScore (number), aiFeedback (string), matchedConcepts (string[]), missingConcepts (string[]).';
  const userPrompt = JSON.stringify({
    question: input.prompt,
    rubric: input.rubric ?? '',
    expectedAnswer: input.expectedAnswer,
    studentAnswer: input.studentAnswer,
    maxMarks: input.maxMarks,
    maxWords: input.maxWords ?? null,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    if (env.AZURE_OPENAI_ENDPOINT && env.AZURE_OPENAI_API_KEY && env.AZURE_OPENAI_DEPLOYMENT) {
      const url = `${env.AZURE_OPENAI_ENDPOINT.replace(/\/+$/, '')}/openai/deployments/${encodeURIComponent(env.AZURE_OPENAI_DEPLOYMENT)}/chat/completions?api-version=${encodeURIComponent(env.AZURE_OPENAI_API_VERSION)}`;
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'api-key': env.AZURE_OPENAI_API_KEY },
        body: JSON.stringify({
          messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
          temperature: 0.1,
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const parsed = parseLlmEvaluation(body.choices?.[0]?.message?.content ?? '', input.maxMarks, local.wordCount, 'AZURE_OPENAI');
        if (parsed) return parsed;
      }
    } else if (env.OPENAI_API_KEY) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model: env.OPENAI_MODEL,
          messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
          temperature: 0.1,
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const parsed = parseLlmEvaluation(body.choices?.[0]?.message?.content ?? '', input.maxMarks, local.wordCount, 'OPENAI');
        if (parsed) return parsed;
      }
    } else if (env.GEMINI_API_KEY) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const parsed = parseLlmEvaluation(body.candidates?.[0]?.content?.parts?.[0]?.text ?? '', input.maxMarks, local.wordCount, 'GEMINI');
        if (parsed) return parsed;
      }
    }
  } catch {
    // Fallback gracefully to local deterministic rubric evaluator
  } finally {
    clearTimeout(timer);
  }
  return local;
}
