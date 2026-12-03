import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from './ui/button';
import { ProtectedDocumentViewer } from './protected-document-viewer';
import { ApiError, api } from '../lib/api';

type ImportedQuestionDraft = {
  type: 'MCQ_SINGLE' | 'MCQ_MULTIPLE' | 'TRUE_FALSE' | 'MATCH' | 'FILL_BLANK' | 'FILL_IN_BLANK' | 'SHORT_ANSWER' | 'SCENARIO' | 'PRACTICAL_APPLICATION';
  prompt: string;
  options?: unknown;
  correctAnswer?: unknown;
  topic: string;
  difficulty: string;
  marks: number;
  explanation?: string | null;
};

export type AssessmentQuestionDocument = {
  id: string;
  originalName: string;
  mimeType?: string | null;
  questionOnlyConfirmed: boolean;
  questions?: ImportedQuestionDraft[];
};

type Props = {
  teacherBase: string;
  courseId: string;
  assessmentId?: string;
  document: AssessmentQuestionDocument | null;
  onChange: (document: AssessmentQuestionDocument | null) => void;
  onAppendQuestions?: (questions: ImportedQuestionDraft[]) => void;
};

function errorText(error: unknown) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'The question document request failed.';
}

export function AssessmentQuestionDocumentField({
  teacherBase,
  courseId,
  assessmentId,
  document,
  onChange,
  onAppendQuestions,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const viewer = useQuery({
    queryKey: ['assessment-question-document', teacherBase, document?.id],
    queryFn: () => api<{ viewer: { pageCount: number } }>(`${teacherBase}/questions/imports/${encodeURIComponent(document!.id)}/viewer`),
    enabled: Boolean(document && showPreview),
  });

  async function upload() {
    if (!file || !courseId || !confirmed) {
      setError('Choose a course and file, then confirm that it contains questions only.');
      return;
    }
    setError('');
    setMessage('');
    const body = new FormData();
    body.append('courseId', courseId);
    body.append('questionOnlyConfirmed', 'true');
    body.append('file', file);
    setBusy(true);
    let imported: AssessmentQuestionDocument;
    try {
      ({ import: imported } = await api<{ import: AssessmentQuestionDocument }>(`${teacherBase}/questions/imports`, {
        method: 'POST',
        body,
      }));
    } catch (reason) {
      setError(errorText(reason));
      setBusy(false);
      return;
    }
    try {
      if (assessmentId) {
        await api(`${teacherBase}/assessments/${encodeURIComponent(assessmentId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ questionImportId: imported.id }),
        });
      } else if (document) {
        await api(`${teacherBase}/questions/imports/${encodeURIComponent(document.id)}`, { method: 'DELETE' });
      }
      onChange(imported);
      setFile(null);
      setMessage(`Uploaded ${imported.originalName}.`);
    } catch (reason) {
      onChange(imported);
      setFile(null);
      setMessage(`Uploaded ${imported.originalName}, but it is not attached yet. Save the draft to retry.`);
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!document) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      if (assessmentId) {
        await api(`${teacherBase}/assessments/${encodeURIComponent(assessmentId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ questionImportId: null }),
        });
      } else {
        await api(`${teacherBase}/questions/imports/${encodeURIComponent(document.id)}`, { method: 'DELETE' });
      }
      onChange(null);
      setShowPreview(false);
      setMessage('Question document removed.');
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  return <section className="card assessment-question-document">
    <h3>Upload assessment questions</h3>
    <p className="muted">PDF, JPG/JPEG, DOC, or DOCX · 20 MB maximum. Put answer keys in the structured assessment questions for grading. Student access uses a protected, watermarked page viewer; original files are never sent to the browser. Browser controls cannot prevent operating-system screenshots or external recording.</p>
    <label className="field">
      <span>Question document</span>
      <input
        className="input"
        type="file"
        accept=".pdf,.jpg,.jpeg,.doc,.docx,application/pdf,image/jpeg,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
      />
    </label>
    <label className="checkbox-field">
      <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
      I confirm the student-visible document contains questions only, with no answer key or tutor-only solutions.
    </label>
    <div className="button-row">
      <Button type="button" disabled={busy || !file || !courseId || !confirmed} onClick={() => void upload()}>{busy ? 'Uploading…' : 'Upload question document'}</Button>
      {document && <Button type="button" variant="secondary" disabled={busy} onClick={() => setShowPreview((current) => !current)}>{showPreview ? 'Hide preview' : 'Preview document'}</Button>}
      {document && <Button type="button" variant="secondary" disabled={busy} onClick={() => void remove()}>Remove document</Button>}
    </div>
    {file && <p className="muted">Selected: {file.name}</p>}
    {document && <p className="notice notice-success" role="status">Attached: {document.originalName}</p>}
    {message && <p className="notice notice-success" role="status">{message}</p>}
    {error && <p className="notice notice-error" role="alert">{error}</p>}
    {onAppendQuestions && document?.questions?.length ? <div className="button-row">
      <p className="muted">{document.questions.length} question(s) were extracted for the answerable assessment form.</p>
      <Button type="button" variant="secondary" onClick={() => onAppendQuestions(document.questions ?? [])}>Add extracted questions to assessment</Button>
    </div> : null}
    {showPreview && document && <div className="assessment-question-document-preview">
      {viewer.isPending && <p className="loading" role="status">Preparing document preview…</p>}
      {viewer.isError && <p className="notice notice-error" role="alert">{errorText(viewer.error)}</p>}
      {viewer.data && <ProtectedDocumentViewer
        pageCount={viewer.data.viewer.pageCount}
        pageUrlBase={`${teacherBase}/questions/imports/${encodeURIComponent(document.id)}/pages`}
      />}
    </div>}
  </section>;
}
