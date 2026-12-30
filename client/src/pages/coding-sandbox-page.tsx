import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, ApiError } from '../lib/api';

type CodingProblem = {
  id: string;
  title: string;
  prompt: string;
  language: 'JAVASCRIPT' | 'PYTHON' | 'JAVA' | 'CPP';
  starterCode: string;
  difficulty: string;
  course: { id: string; code: string; title: string };
};

type SubmissionResult = {
  id: string;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  output: string;
};

export function CodingSandboxPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isMentor = ['ORG_ADMIN', 'TUTOR', 'SUPER_ADMIN', 'COMPANY_ADMIN'].includes(user?.role ?? '');
  const [selectedProblemId, setSelectedProblemId] = useState('');
  const [language, setLanguage] = useState<'JAVASCRIPT' | 'PYTHON' | 'JAVA' | 'CPP'>('JAVASCRIPT');
  const [code, setCode] = useState('');
  const [submissionResult, setSubmissionResult] = useState<SubmissionResult | null>(null);
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [starterCode, setStarterCode] = useState('function solve(input) {\n  return input;\n}');
  const [testInput, setTestInput] = useState('hello');
  const [testExpected, setTestExpected] = useState('hello');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const problemsQuery = useQuery({
    queryKey: ['coding-problems'],
    queryFn: () => api<{ problems: CodingProblem[] }>('/interactive/coding-problems'),
  });

  const coursesQuery = useQuery({
    queryKey: ['sandbox-courses'],
    queryFn: () => api<{ courses: Array<{ id: string; code: string; title: string }> }>('/courses'),
    enabled: isMentor,
  });

  const problems = problemsQuery.data?.problems ?? [];
  const activeProblem = problems.find((p) => p.id === selectedProblemId) ?? problems[0] ?? null;

  useEffect(() => {
    if (activeProblem) {
      setLanguage(activeProblem.language);
      setCode(activeProblem.starterCode);
      setSubmissionResult(null);
    }
  }, [activeProblem]);

  const submitMutation = useMutation({
    mutationFn: () => api<{ submission: SubmissionResult }>(
      `/interactive/coding-problems/${encodeURIComponent(activeProblem!.id)}/submit`,
      { method: 'POST', body: JSON.stringify({ language, code }) },
    ),
    onSuccess: (res) => {
      setError('');
      setSubmissionResult(res.submission);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Submission failed.'),
  });

  const createMutation = useMutation({
    mutationFn: () => api('/interactive/coding-problems', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        title,
        prompt,
        language: 'JAVASCRIPT',
        starterCode,
        testCases: [{ input: testInput, expectedOutput: testExpected }],
        difficulty: 'BEGINNER',
      }),
    }),
    onSuccess: async () => {
      setError('');
      setTitle('');
      setPrompt('');
      setNotice('Coding problem created.');
      await queryClient.invalidateQueries({ queryKey: ['coding-problems'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create problem.'),
  });

  const backTo = user?.role === 'STUDENT' ? '/student' : '/tutor';

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'STUDENT'} />
      <section className="portal-content">
        <p className="eyebrow">CODING &amp; PRACTICE SANDBOX</p>
        <PageHeader title="In-Browser Coding Sandbox" backTo={backTo} breadcrumbs={['Dashboard', 'Coding Sandbox']} />
        {notice && <p className="notice notice-success" role="status">{notice}</p>}
        {error && <p className="notice notice-error" role="alert">{error}</p>}

        {isMentor && (
          <section className="card module-section" style={{ padding: '20px', marginBottom: '20px' }}>
            <h2>Create Coding Problem</h2>
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
            >
              <div className="form-grid">
                <label className="field">
                  <span>Course</span>
                  <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)} required>
                    <option value="">Select course…</option>
                    {(coursesQuery.data?.courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}
                  </select>
                </label>
                <Field label="Problem Title" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g. Reverse a String" />
                <label className="field form-grid-span">
                  <span>Problem Prompt</span>
                  <textarea className="input textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} required />
                </label>
                <label className="field form-grid-span">
                  <span>Starter Code (define solve(input))</span>
                  <textarea className="input textarea" style={{ fontFamily: 'monospace' }} value={starterCode} onChange={(e) => setStarterCode(e.target.value)} required />
                </label>
                <Field label="Sample Test Input" value={testInput} onChange={(e) => setTestInput(e.target.value)} required />
                <Field label="Expected Output" value={testExpected} onChange={(e) => setTestExpected(e.target.value)} required />
              </div>
              <div>
                <Button type="submit" disabled={createMutation.isPending}>Publish Problem</Button>
              </div>
            </form>
          </section>
        )}

        {problemsQuery.isLoading && <p className="loading">Loading coding problems…</p>}
        {!problemsQuery.isLoading && problems.length === 0 ? (
          <div className="card empty-state">
            <h2>No coding problems yet</h2>
            <p>Instructors can add coding challenges above.</p>
          </div>
        ) : activeProblem && (
          <div className="course-player-layout">
            <div className="card" style={{ padding: '20px' }}>
              <div className="list-heading">
                <div>
                  <span className="status-pill status-published">{activeProblem.difficulty}</span>
                  <h2 style={{ margin: '8px 0 4px' }}>{activeProblem.title}</h2>
                  <p className="muted" style={{ margin: 0 }}>{activeProblem.course.code} · {activeProblem.course.title}</p>
                </div>
                <select className="input" style={{ width: 'auto' }} value={language} onChange={(e) => setLanguage(e.target.value as typeof language)}>
                  <option value="JAVASCRIPT">JavaScript (Live)</option>
                  <option value="PYTHON">Python</option>
                  <option value="JAVA">Java</option>
                  <option value="CPP">C++</option>
                </select>
              </div>
              <p style={{ whiteSpace: 'pre-wrap', margin: '12px 0' }}>{activeProblem.prompt}</p>
              <label className="field">
                <span>Your Solution</span>
                <textarea
                  className="input textarea"
                  style={{ minHeight: '220px', fontFamily: 'monospace' }}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <div className="row-actions" style={{ marginTop: '12px' }}>
                <Button disabled={submitMutation.isPending} onClick={() => submitMutation.mutate()}>
                  {submitMutation.isPending ? 'Running…' : 'Run & Submit Tests'}
                </Button>
              </div>
              {submissionResult && (
                <div className={`notice ${submissionResult.passed ? 'notice-success' : 'notice-error'}`} style={{ marginTop: '14px' }}>
                  <strong>{submissionResult.passed ? 'All Tests Passed!' : 'Some Tests Failed'} ({submissionResult.passedCount} / {submissionResult.totalCount})</strong>
                  <pre style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{submissionResult.output}</pre>
                </div>
              )}
            </div>

            <aside className="card course-player-sidebar">
              <h3 style={{ margin: '0 0 12px' }}>Problems ({problems.length})</h3>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '8px' }}>
                {problems.map((p) => (
                  <li key={p.id}>
                    <Button
                      variant={p.id === activeProblem.id ? 'primary' : 'secondary'}
                      style={{ width: '100%', justifyContent: 'flex-start' }}
                      onClick={() => setSelectedProblemId(p.id)}
                    >
                      {p.title}
                    </Button>
                  </li>
                ))}
              </ul>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}
