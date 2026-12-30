import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { CodingLanguage, CourseDifficulty, CourseStatus, DoubtTicketStatus, Role } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import {
  createCodingProblemSchema,
  createDoubtTicketSchema,
  createVideoCheckpointSchema,
  submitCodeSchema,
} from './interactive.schemas.js';

type TestCase = { input: string; expectedOutput: string };

function evaluateJavaScript(code: string, testCases: TestCase[]) {
  let passedCount = 0;
  const details: string[] = [];

  for (let idx = 0; idx < testCases.length; idx += 1) {
    const tc = testCases[idx]!;
    const logs: string[] = [];
    const sandbox = {
      input: tc.input,
      console: {
        log: (...args: unknown[]) => logs.push(args.map((a) => String(a)).join(' ')),
      },
    };
    try {
      const wrapped = `${code}\n;(typeof solve === 'function' ? solve(input) : undefined);`;
      const result = vm.runInNewContext(wrapped, sandbox, { timeout: 1000 });
      const actual = (logs.length ? logs.join('\n') : result !== undefined ? String(result) : '').trim();
      const expected = tc.expectedOutput.trim();
      const ok = actual === expected;
      if (ok) passedCount += 1;
      details.push(`Case ${idx + 1}: ${ok ? 'PASS' : `FAIL (expected "${expected}", got "${actual}")`}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Runtime error';
      details.push(`Case ${idx + 1}: ERROR (${message})`);
    }
  }

  return {
    passed: passedCount === testCases.length,
    passedCount,
    totalCount: testCases.length,
    output: details.join('\n'),
  };
}

function evaluatePython(code: string, testCases: TestCase[]) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jll-py-'));
  const scriptPath = path.join(tempDir, 'solution.py');
  const wrapped = `${code}
if 'solve' in globals() and callable(globals()['solve']):
    import sys as _jll_sys
    _jll_in = _jll_sys.stdin.read().strip()
    _jll_res = globals()['solve'](_jll_in)
    if _jll_res is not None:
        print(_jll_res)
`;
  let passedCount = 0;
  const details: string[] = [];
  try {
    fs.writeFileSync(scriptPath, wrapped, 'utf8');
    for (let idx = 0; idx < testCases.length; idx += 1) {
      const tc = testCases[idx]!;
      const run = spawnSync('python', [scriptPath], {
        cwd: tempDir,
        input: tc.input,
        timeout: 3000,
        maxBuffer: 262144,
        encoding: 'utf8',
      });
      if (run.error) {
        const err = run.error as NodeJS.ErrnoException;
        if (err.code === 'ENOENT') {
          return {
            passed: false,
            passedCount: 0,
            totalCount: testCases.length,
            output: 'Python runtime (python) is not installed on this host.',
          };
        }
        details.push(`Case ${idx + 1}: ERROR (${err.code === 'ETIMEDOUT' ? 'Time limit exceeded (3s)' : err.message})`);
        continue;
      }
      if (run.status !== 0) {
        details.push(`Case ${idx + 1}: ERROR (${(run.stderr || `Exit code ${run.status}`).trim()})`);
        continue;
      }
      const actual = (run.stdout ?? '').trim();
      const expected = tc.expectedOutput.trim();
      const ok = actual === expected;
      if (ok) passedCount += 1;
      details.push(`Case ${idx + 1}: ${ok ? 'PASS' : `FAIL (expected "${expected}", got "${actual}")`}`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  return {
    passed: passedCount === testCases.length,
    passedCount,
    totalCount: testCases.length,
    output: details.join('\n'),
  };
}

function evaluateJava(code: string, testCases: TestCase[]) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jll-java-'));
  const classMatch = code.match(/public\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
  const className = classMatch?.[1] ?? 'Main';
  const javaPath = path.join(tempDir, `${className}.java`);
  let passedCount = 0;
  const details: string[] = [];
  try {
    fs.writeFileSync(javaPath, code, 'utf8');
    const compile = spawnSync('javac', [javaPath], {
      cwd: tempDir,
      timeout: 8000,
      maxBuffer: 262144,
      encoding: 'utf8',
    });
    if (compile.error) {
      const err = compile.error as NodeJS.ErrnoException;
      return {
        passed: false,
        passedCount: 0,
        totalCount: testCases.length,
        output: err.code === 'ENOENT' ? 'Java compiler (javac) is not installed on this host.' : `Compile error: ${err.message}`,
      };
    }
    if (compile.status !== 0) {
      return {
        passed: false,
        passedCount: 0,
        totalCount: testCases.length,
        output: `Compile error:\n${(compile.stderr || compile.stdout || '').trim()}`,
      };
    }
    for (let idx = 0; idx < testCases.length; idx += 1) {
      const tc = testCases[idx]!;
      const run = spawnSync('java', ['-cp', tempDir, className], {
        cwd: tempDir,
        input: tc.input,
        timeout: 3000,
        maxBuffer: 262144,
        encoding: 'utf8',
      });
      if (run.error) {
        const err = run.error as NodeJS.ErrnoException;
        details.push(`Case ${idx + 1}: ERROR (${err.code === 'ETIMEDOUT' ? 'Time limit exceeded (3s)' : err.message})`);
        continue;
      }
      if (run.status !== 0) {
        details.push(`Case ${idx + 1}: ERROR (${(run.stderr || `Exit code ${run.status}`).trim()})`);
        continue;
      }
      const actual = (run.stdout ?? '').trim();
      const expected = tc.expectedOutput.trim();
      const ok = actual === expected;
      if (ok) passedCount += 1;
      details.push(`Case ${idx + 1}: ${ok ? 'PASS' : `FAIL (expected "${expected}", got "${actual}")`}`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  return {
    passed: passedCount === testCases.length,
    passedCount,
    totalCount: testCases.length,
    output: details.join('\n'),
  };
}

function evaluateCpp(code: string, testCases: TestCase[]) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jll-cpp-'));
  const cppPath = path.join(tempDir, 'main.cpp');
  const exePath = path.join(tempDir, process.platform === 'win32' ? 'main.exe' : 'main');
  let passedCount = 0;
  const details: string[] = [];
  try {
    fs.writeFileSync(cppPath, code, 'utf8');
    const compile = spawnSync('g++', ['-std=c++17', cppPath, '-o', exePath], {
      cwd: tempDir,
      timeout: 8000,
      maxBuffer: 262144,
      encoding: 'utf8',
    });
    if (compile.error) {
      const err = compile.error as NodeJS.ErrnoException;
      return {
        passed: false,
        passedCount: 0,
        totalCount: testCases.length,
        output: err.code === 'ENOENT' ? 'C++ compiler (g++) is not installed on this host.' : `Compile error: ${err.message}`,
      };
    }
    if (compile.status !== 0) {
      return {
        passed: false,
        passedCount: 0,
        totalCount: testCases.length,
        output: `Compile error:\n${(compile.stderr || compile.stdout || '').trim()}`,
      };
    }
    for (let idx = 0; idx < testCases.length; idx += 1) {
      const tc = testCases[idx]!;
      const run = spawnSync(exePath, [], {
        cwd: tempDir,
        input: tc.input,
        timeout: 3000,
        maxBuffer: 262144,
        encoding: 'utf8',
      });
      if (run.error) {
        const err = run.error as NodeJS.ErrnoException;
        details.push(`Case ${idx + 1}: ERROR (${err.code === 'ETIMEDOUT' ? 'Time limit exceeded (3s)' : err.message})`);
        continue;
      }
      if (run.status !== 0) {
        details.push(`Case ${idx + 1}: ERROR (${(run.stderr || `Exit code ${run.status}`).trim()})`);
        continue;
      }
      const actual = (run.stdout ?? '').trim();
      const expected = tc.expectedOutput.trim();
      const ok = actual === expected;
      if (ok) passedCount += 1;
      details.push(`Case ${idx + 1}: ${ok ? 'PASS' : `FAIL (expected "${expected}", got "${actual}")`}`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  return {
    passed: passedCount === testCases.length,
    passedCount,
    totalCount: testCases.length,
    output: details.join('\n'),
  };
}

export async function listCodingProblems(organizationId: string, courseId?: string) {
  return prisma.codingProblem.findMany({
    where: { organizationId, ...(courseId ? { courseId } : {}) },
    orderBy: { createdAt: 'desc' },
    include: { course: { select: { id: true, code: true, title: true } } },
  });
}

export async function createCodingProblem(
  organizationId: string,
  actorId: string,
  input: z.infer<typeof createCodingProblemSchema>,
) {
  const course = await prisma.course.findFirst({ where: { id: input.courseId, organizationId }, select: { id: true } });
  if (!course) throw new HttpError(404, 'Course not found');
  return prisma.codingProblem.create({
    data: {
      organizationId,
      courseId: course.id,
      createdById: actorId,
      title: input.title,
      prompt: input.prompt,
      language: input.language,
      starterCode: input.starterCode,
      testCases: input.testCases,
      difficulty: input.difficulty,
    },
  });
}

export async function submitCodingSolution(
  organizationId: string,
  problemId: string,
  studentUserId: string,
  input: z.infer<typeof submitCodeSchema>,
) {
  const problem = await prisma.codingProblem.findFirst({ where: { id: problemId, organizationId } });
  if (!problem) throw new HttpError(404, 'Coding problem not found');

  const testCases = Array.isArray(problem.testCases) ? (problem.testCases as TestCase[]) : [];
  const evaluation = input.language === CodingLanguage.JAVASCRIPT
    ? evaluateJavaScript(input.code, testCases)
    : input.language === CodingLanguage.PYTHON
      ? evaluatePython(input.code, testCases)
      : input.language === CodingLanguage.JAVA
        ? evaluateJava(input.code, testCases)
        : evaluateCpp(input.code, testCases);

  return prisma.codingSubmission.create({
    data: {
      organizationId,
      problemId: problem.id,
      studentUserId,
      language: input.language,
      code: input.code,
      passed: evaluation.passed,
      passedCount: evaluation.passedCount,
      totalCount: evaluation.totalCount,
      output: evaluation.output,
    },
  });
}

export async function listVideoCheckpoints(organizationId: string, lessonId: string, role: Role) {
  const rows = await prisma.videoCheckpoint.findMany({
    where: { organizationId, lessonId },
    orderBy: { triggerSec: 'asc' },
  });
  return rows.map((row) => ({
    id: row.id,
    lessonId: row.lessonId,
    triggerSec: row.triggerSec,
    question: row.question,
    options: row.options,
    hint: row.hint,
    ...(role === Role.STUDENT ? {} : { correctIndex: row.correctIndex }),
  }));
}

export async function createVideoCheckpoint(
  organizationId: string,
  lessonId: string,
  input: z.infer<typeof createVideoCheckpointSchema>,
) {
  const lesson = await prisma.courseLesson.findFirst({ where: { id: lessonId, organizationId }, select: { id: true } });
  if (!lesson) throw new HttpError(404, 'Lesson not found');
  return prisma.videoCheckpoint.create({
    data: {
      organizationId,
      lessonId: lesson.id,
      triggerSec: input.triggerSec,
      question: input.question,
      options: input.options,
      correctIndex: input.correctIndex,
      hint: input.hint ?? null,
    },
  });
}

export async function deleteVideoCheckpoint(organizationId: string, checkpointId: string) {
  const existing = await prisma.videoCheckpoint.findFirst({ where: { id: checkpointId, organizationId } });
  if (!existing) throw new HttpError(404, 'Checkpoint not found');
  await prisma.videoCheckpoint.delete({ where: { id: existing.id } });
}

export async function verifyVideoCheckpoint(organizationId: string, checkpointId: string, selectedIndex: number) {
  const cp = await prisma.videoCheckpoint.findFirst({ where: { id: checkpointId, organizationId } });
  if (!cp) throw new HttpError(404, 'Checkpoint not found');
  const correct = cp.correctIndex === selectedIndex;
  return { correct, hint: correct ? null : cp.hint ?? 'Review the previous segment and try again.' };
}

export async function getAdaptiveRecommendations(organizationId: string, studentUserId: string) {
  const [attempts, codingSubmissions, enrolledCourses] = await Promise.all([
    prisma.assessmentAttempt.findMany({
      where: { organizationId, studentId: studentUserId, status: 'SUBMITTED' },
      orderBy: { submittedAt: 'desc' },
      take: 10,
      select: { score: true, assessment: { select: { totalMarks: true, courseId: true, course: { select: { title: true, category: true } } } } },
    }),
    prisma.codingSubmission.findMany({
      where: { organizationId, studentUserId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { passed: true },
    }),
    prisma.enrollment.findMany({
      where: { organizationId, studentId: studentUserId },
      select: { courseId: true },
    }),
  ]);

  const avgQuizPct = attempts.length
    ? attempts.reduce((sum, a) => sum + (a.assessment.totalMarks > 0 ? ((a.score ?? 0) / a.assessment.totalMarks) * 100 : 0), 0) / attempts.length
    : 50;
  const codingPassRate = codingSubmissions.length
    ? (codingSubmissions.filter((s) => s.passed).length / codingSubmissions.length) * 100
    : 50;
  const combinedScore = Math.round((avgQuizPct + codingPassRate) / 2);

  const recommendedDifficulty: CourseDifficulty = combinedScore >= 80
    ? CourseDifficulty.ADVANCED
    : combinedScore >= 50
      ? CourseDifficulty.INTERMEDIATE
      : CourseDifficulty.BEGINNER;

  const weakCategories = [...new Set(
    attempts
      .filter((a) => a.assessment.totalMarks > 0 && ((a.score ?? 0) / a.assessment.totalMarks) * 100 < 60)
      .map((a) => a.assessment.course.category),
  )];

  const enrolledIds = new Set(enrolledCourses.map((e) => e.courseId));
  const recommendedCourses = await prisma.course.findMany({
    where: {
      organizationId,
      status: CourseStatus.PUBLISHED,
      difficulty: recommendedDifficulty,
      id: { notIn: [...enrolledIds] },
    },
    take: 6,
    select: { id: true, code: true, title: true, category: true, difficulty: true, averageRating: true },
  });

  return {
    averageQuizPercent: Math.round(avgQuizPct),
    codingPassRatePercent: Math.round(codingPassRate),
    recommendedDifficulty,
    weakCategories,
    recommendedCourses,
  };
}

export async function listDoubtTickets(organizationId: string, userId: string, role: Role) {
  return prisma.doubtTicket.findMany({
    where: {
      organizationId,
      ...(role === Role.STUDENT ? { studentUserId: userId } : {}),
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    include: {
      course: { select: { id: true, code: true, title: true } },
      studentUser: { select: { id: true, name: true, email: true } },
      assignedMentor: { select: { id: true, name: true } },
      messages: {
        orderBy: { createdAt: 'asc' },
        include: { senderUser: { select: { id: true, name: true, role: true } } },
      },
    },
  });
}

export async function createDoubtTicket(
  organizationId: string,
  studentUserId: string,
  input: z.infer<typeof createDoubtTicketSchema>,
) {
  const slaDueAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return prisma.doubtTicket.create({
    data: {
      organizationId,
      courseId: input.courseId ?? null,
      studentUserId,
      subject: input.subject,
      description: input.description,
      status: DoubtTicketStatus.OPEN,
      slaDueAt,
    },
  });
}

export async function assignDoubtTicket(organizationId: string, ticketId: string, mentorUserId: string) {
  const ticket = await prisma.doubtTicket.findFirst({ where: { id: ticketId, organizationId } });
  if (!ticket) throw new HttpError(404, 'Doubt ticket not found');
  return prisma.doubtTicket.update({
    where: { id: ticket.id },
    data: { assignedMentorId: mentorUserId, status: DoubtTicketStatus.ASSIGNED },
  });
}

export async function replyDoubtTicket(organizationId: string, ticketId: string, senderUserId: string, body: string) {
  const ticket = await prisma.doubtTicket.findFirst({ where: { id: ticketId, organizationId } });
  if (!ticket) throw new HttpError(404, 'Doubt ticket not found');
  return prisma.doubtMessage.create({
    data: { organizationId, ticketId: ticket.id, senderUserId, body },
  });
}

export async function resolveDoubtTicket(organizationId: string, ticketId: string) {
  const ticket = await prisma.doubtTicket.findFirst({ where: { id: ticketId, organizationId } });
  if (!ticket) throw new HttpError(404, 'Doubt ticket not found');
  return prisma.doubtTicket.update({
    where: { id: ticket.id },
    data: { status: DoubtTicketStatus.RESOLVED, resolvedAt: new Date() },
  });
}
