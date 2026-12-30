import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from './ui/button';
import { Field } from './field';
import { api, ApiError } from '../lib/api';

type CurriculumLesson = {
  id: string;
  sectionId: string;
  title: string;
  description: string | null;
  lessonType: 'VIDEO' | 'STUDY_MATERIAL' | 'ASSESSMENT' | 'TEXT';
  sortOrder: number;
  durationSeconds: number;
  isFreePreview: boolean;
  published: boolean;
  mediaItem?: { id: string; title: string; type: string } | null;
  note?: { id: string; title: string } | null;
  assessment?: { id: string; title: string } | null;
};

type CurriculumSection = {
  id: string;
  title: string;
  description: string | null;
  sortOrder: number;
  lessons: CurriculumLesson[];
};

export function CourseCurriculumEditor({
  courseId,
  availableNotes,
  availableMedia,
  availableAssessments,
}: {
  courseId: string;
  availableNotes?: Array<{ id: string; title: string }>;
  availableMedia?: Array<{ id: string; title: string; type: string }>;
  availableAssessments?: Array<{ id: string; title: string }>;
}) {
  const queryClient = useQueryClient();
  const [sectionTitle, setSectionTitle] = useState('');
  const [sectionDesc, setSectionDesc] = useState('');
  const [activeSectionId, setActiveSectionId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonType, setLessonType] = useState<'VIDEO' | 'STUDY_MATERIAL' | 'ASSESSMENT' | 'TEXT'>('VIDEO');
  const [durationMinutes, setDurationMinutes] = useState('10');
  const [mediaItemId, setMediaItemId] = useState('');
  const [noteId, setNoteId] = useState('');
  const [assessmentId, setAssessmentId] = useState('');
  const [textContent, setTextContent] = useState('');
  const [isFreePreview, setIsFreePreview] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const curriculumQuery = useQuery({
    queryKey: ['course-curriculum', courseId],
    queryFn: () => api<{ sections: CurriculumSection[] }>(`/curriculum/courses/${encodeURIComponent(courseId)}`),
  });

  const mediaQuery = useQuery({
    queryKey: ['curriculum-media-options', courseId],
    queryFn: () => api<{ items: Array<{ id: string; title: string; type: string }> }>(`/media?courseId=${encodeURIComponent(courseId)}`),
    enabled: !availableMedia,
  });

  const notesQuery = useQuery({
    queryKey: ['curriculum-notes-options', courseId],
    queryFn: () => api<{ notes: Array<{ id: string; title: string }> }>(`/notes?courseId=${encodeURIComponent(courseId)}`),
    enabled: !availableNotes,
  });

  const assessmentsQuery = useQuery({
    queryKey: ['curriculum-assessments-options', courseId],
    queryFn: () => api<{ assessments: Array<{ id: string; title: string }> }>(`/tutor/courses/${encodeURIComponent(courseId)}/assessments`),
    enabled: !availableAssessments,
  });

  const mediaList = availableMedia ?? mediaQuery.data?.items ?? [];
  const notesList = availableNotes ?? notesQuery.data?.notes ?? [];
  const assessmentsList = availableAssessments ?? assessmentsQuery.data?.assessments ?? [];

  const createSectionMutation = useMutation({
    mutationFn: () => api(`/curriculum/courses/${encodeURIComponent(courseId)}/sections`, {
      method: 'POST',
      body: JSON.stringify({ title: sectionTitle, description: sectionDesc || undefined }),
    }),
    onSuccess: async () => {
      setError('');
      setSectionTitle('');
      setSectionDesc('');
      setNotice('Section added.');
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not add section.'),
  });

  const deleteSectionMutation = useMutation({
    mutationFn: (sectionId: string) => api(`/curriculum/courses/${encodeURIComponent(courseId)}/sections/${encodeURIComponent(sectionId)}`, {
      method: 'DELETE',
    }),
    onSuccess: async () => {
      setNotice('Section removed.');
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    },
  });

  const createLessonMutation = useMutation({
    mutationFn: () => api(`/curriculum/courses/${encodeURIComponent(courseId)}/lessons`, {
      method: 'POST',
      body: JSON.stringify({
        sectionId: activeSectionId,
        title: lessonTitle,
        lessonType,
        durationSeconds: Math.max(0, Number(durationMinutes) || 0) * 60,
        isFreePreview,
        published: true,
        mediaItemId: lessonType === 'VIDEO' && mediaItemId ? mediaItemId : null,
        noteId: lessonType === 'STUDY_MATERIAL' && noteId ? noteId : null,
        assessmentId: lessonType === 'ASSESSMENT' && assessmentId ? assessmentId : null,
        textContent: lessonType === 'TEXT' && textContent ? textContent : null,
      }),
    }),
    onSuccess: async () => {
      setError('');
      setLessonTitle('');
      setMediaItemId('');
      setNoteId('');
      setAssessmentId('');
      setTextContent('');
      setIsFreePreview(false);
      setNotice('Lesson added to curriculum.');
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not add lesson.'),
  });

  const deleteLessonMutation = useMutation({
    mutationFn: (lessonId: string) => api(`/curriculum/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}`, {
      method: 'DELETE',
    }),
    onSuccess: async () => {
      setNotice('Lesson removed.');
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    },
  });

  const sections = curriculumQuery.data?.sections ?? [];

  return (
    <section className="card course-section">
      <h2>Course Curriculum (Sections & Lessons)</h2>
      <p className="muted">Organize videos, study materials, assessments, and reading lessons into ordered sections for the split-screen Course Player.</p>
      {notice && <p className="notice notice-success" role="status">{notice}</p>}
      {error && <p className="notice notice-error" role="alert">{error}</p>}

      <form
        className="form-stack"
        style={{ marginTop: '14px', paddingBottom: '16px', borderBottom: '1px solid var(--border-subtle)' }}
        onSubmit={(e) => {
          e.preventDefault();
          createSectionMutation.mutate();
        }}
      >
        <h3>Add Section</h3>
        <div className="form-grid">
          <Field label="Section Title" value={sectionTitle} onChange={(e) => setSectionTitle(e.target.value)} required placeholder="e.g. Module 1: Fundamentals" />
          <Field label="Description (optional)" value={sectionDesc} onChange={(e) => setSectionDesc(e.target.value)} />
        </div>
        <div>
          <Button type="submit" disabled={createSectionMutation.isPending}>
            {createSectionMutation.isPending ? 'Adding…' : '+ Add Section'}
          </Button>
        </div>
      </form>

      {sections.length > 0 && (
        <form
          className="form-stack"
          style={{ marginTop: '16px', paddingBottom: '16px', borderBottom: '1px solid var(--border-subtle)' }}
          onSubmit={(e) => {
            e.preventDefault();
            createLessonMutation.mutate();
          }}
        >
          <h3>Add Lesson to Section</h3>
          <div className="form-grid">
            <label className="field">
              <span>Section</span>
              <select className="input" value={activeSectionId} onChange={(e) => setActiveSectionId(e.target.value)} required>
                <option value="">Select section…</option>
                {sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </label>
            <Field label="Lesson Title" value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} required placeholder="e.g. 1.1 Introduction" />
            <label className="field">
              <span>Lesson Type</span>
              <select className="input" value={lessonType} onChange={(e) => setLessonType(e.target.value as typeof lessonType)}>
                <option value="VIDEO">Video / Audio</option>
                <option value="STUDY_MATERIAL">Study Material (Protected PDF/Image)</option>
                <option value="ASSESSMENT">Assessment / Quiz</option>
                <option value="TEXT">Reading / Article</option>
              </select>
            </label>
            <Field label="Estimated Duration (minutes)" type="number" min={0} value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
            {lessonType === 'VIDEO' && (
              <label className="field form-grid-span">
                <span>Link Video / Audio</span>
                <select className="input" value={mediaItemId} onChange={(e) => setMediaItemId(e.target.value)}>
                  <option value="">Select media item…</option>
                  {mediaList.map((m) => <option key={m.id} value={m.id}>{m.title} ({m.type})</option>)}
                </select>
              </label>
            )}
            {lessonType === 'STUDY_MATERIAL' && (
              <label className="field form-grid-span">
                <span>Link Study Material</span>
                <select className="input" value={noteId} onChange={(e) => setNoteId(e.target.value)}>
                  <option value="">Select study material…</option>
                  {notesList.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
                </select>
              </label>
            )}
            {lessonType === 'ASSESSMENT' && (
              <label className="field form-grid-span">
                <span>Link Assessment</span>
                <select className="input" value={assessmentId} onChange={(e) => setAssessmentId(e.target.value)}>
                  <option value="">Select assessment…</option>
                  {assessmentsList.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
                </select>
              </label>
            )}
            {lessonType === 'TEXT' && (
              <label className="field form-grid-span">
                <span>Lesson Article Content</span>
                <textarea className="input textarea" value={textContent} onChange={(e) => setTextContent(e.target.value)} />
              </label>
            )}
            <label className="field checkbox-field form-grid-span">
              <input type="checkbox" checked={isFreePreview} onChange={(e) => setIsFreePreview(e.target.checked)} />
              <span>Free preview lesson</span>
            </label>
          </div>
          <div>
            <Button type="submit" disabled={createLessonMutation.isPending}>
              {createLessonMutation.isPending ? 'Adding…' : '+ Add Lesson'}
            </Button>
          </div>
        </form>
      )}

      <div className="form-stack" style={{ marginTop: '18px' }}>
        <h3>Curriculum Structure ({sections.length} sections)</h3>
        {curriculumQuery.isLoading && <p className="loading">Loading curriculum…</p>}
        {!curriculumQuery.isLoading && sections.length === 0 && <p className="muted">No sections created yet. Add your first section above.</p>}
        {sections.map((section, sectionIndex) => (
          <div className="card" key={section.id} style={{ padding: '16px' }}>
            <div className="list-heading">
              <div>
                <strong>Section {sectionIndex + 1}: {section.title}</strong>
                {section.description && <p className="muted" style={{ margin: '4px 0 0' }}>{section.description}</p>}
              </div>
              <Button variant="danger" onClick={() => deleteSectionMutation.mutate(section.id)}>Delete Section</Button>
            </div>
            {section.lessons.length === 0 ? (
              <p className="muted" style={{ marginTop: '8px' }}>No lessons in this section yet.</p>
            ) : (
              <ol className="course-topics" style={{ marginTop: '10px' }}>
                {section.lessons.map((lesson, lessonIndex) => (
                  <li key={lesson.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                    <div>
                      <strong>{sectionIndex + 1}.{lessonIndex + 1} {lesson.title}</strong>
                      <p className="muted" style={{ margin: '2px 0 0', fontSize: '12px' }}>
                        {lesson.lessonType.replace('_', ' ')} · {Math.round(lesson.durationSeconds / 60)} min
                        {lesson.isFreePreview ? ' · Free Preview' : ''}
                        {lesson.mediaItem ? ` · Media: ${lesson.mediaItem.title}` : ''}
                        {lesson.note ? ` · Material: ${lesson.note.title}` : ''}
                        {lesson.assessment ? ` · Quiz: ${lesson.assessment.title}` : ''}
                      </p>
                    </div>
                    <Button variant="secondary" onClick={() => deleteLessonMutation.mutate(lesson.id)}>Remove</Button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
