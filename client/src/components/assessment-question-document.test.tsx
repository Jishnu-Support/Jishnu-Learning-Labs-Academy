import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../lib/api';
import { AssessmentQuestionDocumentField, type AssessmentQuestionDocument } from './assessment-question-document';

vi.mock('../lib/api', () => ({
  api: vi.fn(),
  ApiError: class ApiError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  },
}));

const importedDocument: AssessmentQuestionDocument = {
  id: 'import-1',
  originalName: 'questions.pdf',
  questionOnlyConfirmed: true,
  questions: [{
    type: 'MCQ_SINGLE',
    prompt: 'Choose A?',
    options: ['A', 'B'],
    correctAnswer: 'A',
    topic: 'Uploaded Questions',
    difficulty: 'BEGINNER',
    marks: 1,
  }],
};

function renderField(props: Partial<React.ComponentProps<typeof AssessmentQuestionDocumentField>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AssessmentQuestionDocumentField
        teacherBase="/learning/teacher"
        courseId="course-1"
        testKind="MOCK_TEST"
        draftAssessments={[]}
        document={null}
        onChange={vi.fn()}
        onCreateDraft={vi.fn().mockResolvedValue(1)}
        onAddToDraft={vi.fn().mockResolvedValue(2)}
        {...props}
      />
    </QueryClientProvider>,
  );
}

describe('AssessmentQuestionDocumentField', () => {
  it('creates a course draft from a question upload and reports the imported question count', async () => {
    vi.mocked(api).mockResolvedValueOnce({ import: importedDocument });
    const onCreateDraft = vi.fn().mockResolvedValue(1);
    const onChange = vi.fn();
    renderField({ onCreateDraft, onChange });

    expect(screen.getByLabelText('Test type')).toHaveValue('Mock Test');
    fireEvent.change(screen.getByLabelText('Test title'), { target: { value: 'Mock Test One' } });
    fireEvent.change(screen.getByLabelText('Question document'), {
      target: { files: [new File(['questions'], 'questions.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.click(screen.getByLabelText(/I confirm the student-visible document contains questions only/));
    fireEvent.click(screen.getByRole('button', { name: 'Upload and create draft' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Draft test created with 1 question');
    expect(onCreateDraft).toHaveBeenCalledWith('Mock Test One', importedDocument);
    expect(onChange).not.toHaveBeenCalled();
    expect(api).toHaveBeenCalledWith('/learning/teacher/questions/imports', expect.objectContaining({ method: 'POST' }));
  });

  it('adds an upload to a selected draft and requires a title before upload', async () => {
    const onAddToDraft = vi.fn().mockResolvedValue(3);
    renderField({
      testKind: 'FINAL_REVIEW',
      draftAssessments: [{ id: 'draft-1', title: 'Existing final', questionCount: 2 }],
      onAddToDraft,
    });

    fireEvent.change(screen.getByLabelText('Draft option'), { target: { value: 'existing' } });
    expect(screen.getByLabelText('Test type')).toHaveValue('Final Review');
    fireEvent.change(screen.getByLabelText('Existing draft test'), { target: { value: 'draft-1' } });
    fireEvent.change(screen.getByLabelText('Question document'), {
      target: { files: [new File(['questions'], 'questions.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.click(screen.getByLabelText(/I confirm the student-visible document contains questions only/));
    fireEvent.click(screen.getByRole('button', { name: 'Upload and add questions' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a test title');
    expect(api).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Test title'), { target: { value: 'Final Review One' } });
    vi.mocked(api).mockResolvedValueOnce({ import: importedDocument });
    fireEvent.click(screen.getByRole('button', { name: 'Upload and add questions' }));

    await waitFor(() => expect(onAddToDraft).toHaveBeenCalledWith('draft-1', importedDocument));
    expect(screen.getByText('Draft test updated with 3 questions')).toBeInTheDocument();
  });
});
