import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { ProtectedPdfViewer } from '../components/protected-pdf-viewer';
import { Button } from '../components/ui/button';
import { Field } from '../components/field';
import { api, apiBlob, ApiError, apiUrl } from '../lib/api';

type LessonProgressData = {
  lessonId: string;
  completed: boolean;
  lastPositionSec: number;
  playbackSpeed: number;
};

type CurriculumLesson = {
  id: string;
  sectionId: string;
  title: string;
  description: string | null;
  lessonType: 'VIDEO' | 'STUDY_MATERIAL' | 'ASSESSMENT' | 'TEXT';
  sortOrder: number;
  durationSeconds: number;
  isFreePreview: boolean;
  textContent: string | null;
  mediaItem?: {
    id: string;
    title: string;
    type: 'VIDEO' | 'AUDIO';
    source: 'UPLOAD' | 'YOUTUBE';
    youtubeVideoId: string | null;
    status: string;
    durationSeconds: number | null;
  } | null;
  note?: { id: string; title: string; subject: string; originalName: string | null; mimeType: string | null } | null;
  assessment?: { id: string; title: string; durationMinutes: number; totalMarks: number; status: string } | null;
  progress: LessonProgressData;
};

type CurriculumSection = {
  id: string;
  title: string;
  description: string | null;
  lessons: CurriculumLesson[];
};

type CurriculumResponse = {
  course: { id: string; title: string; code: string };
  summary: {
    totalLessons: number;
    completedLessons: number;
    completionPercent: number;
    lastActiveLessonId: string | null;
  };
  sections: CurriculumSection[];
};

type QuestionRow = {
  id: string;
  title: string;
  body: string;
  timestampSec: number | null;
  pinned: boolean;
  createdAt: string;
  authorUser: { id: string; name: string; role: string };
  replies: Array<{
    id: string;
    body: string;
    isTopAnswer: boolean;
    createdAt: string;
    authorUser: { id: string; name: string; role: string };
  }>;
};

type StudentNoteRow = {
  id: string;
  timestampSec: number;
  isBookmark: boolean;
  content: string;
  createdAt: string;
};

type VideoCheckpointRow = {
  id: string;
  triggerSec: number;
  question: string;
  options: string[];
  hint: string | null;
};

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function CoursePlayerPage() {
  const { courseId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [bottomTab, setBottomTab] = useState<'qa' | 'notes'>('qa');
  const [questionTitle, setQuestionTitle] = useState('');
  const [questionBody, setQuestionBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [noteContent, setNoteContent] = useState('');
  const [noteIsBookmark, setNoteIsBookmark] = useState(false);
  const [materialBlob, setMaterialBlob] = useState<Blob | null>(null);
  const [materialText, setMaterialText] = useState('');
  const [materialError, setMaterialError] = useState('');
  const [activeCheckpoint, setActiveCheckpoint] = useState<VideoCheckpointRow | null>(null);
  const [answeredCheckpointIds, setAnsweredCheckpointIds] = useState<Record<string, boolean>>({});
  const [checkpointChoice, setCheckpointChoice] = useState(0);
  const [checkpointFeedback, setCheckpointFeedback] = useState('');

  const curriculumQuery = useQuery({
    queryKey: ['course-curriculum', courseId],
    queryFn: () => api<CurriculumResponse>(`/curriculum/courses/${encodeURIComponent(courseId)}`),
    enabled: Boolean(courseId),
  });

  const flatLessons = useMemo(
    () => (curriculumQuery.data?.sections ?? []).flatMap((section) => section.lessons),
    [curriculumQuery.data],
  );

  const requestedLessonId = searchParams.get('lesson');
  const activeLesson = useMemo(() => {
    if (!flatLessons.length) return null;
    if (requestedLessonId) {
      const found = flatLessons.find((l) => l.id === requestedLessonId);
      if (found) return found;
    }
    const lastId = curriculumQuery.data?.summary.lastActiveLessonId;
    return (lastId && flatLessons.find((l) => l.id === lastId)) || flatLessons[0] || null;
  }, [flatLessons, requestedLessonId, curriculumQuery.data?.summary.lastActiveLessonId]);

  const activeIndex = activeLesson ? flatLessons.findIndex((l) => l.id === activeLesson.id) : -1;
  const previousLesson = activeIndex > 0 ? flatLessons[activeIndex - 1] : null;
  const nextLesson = activeIndex >= 0 && activeIndex < flatLessons.length - 1 ? flatLessons[activeIndex + 1] : null;

  const selectLesson = (lessonId: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('lesson', lessonId);
      return next;
    }, { replace: true });
  };

  useEffect(() => {
    if (!activeLesson || activeLesson.lessonType !== 'STUDY_MATERIAL' || !activeLesson.note) {
      setMaterialBlob(null);
      setMaterialText('');
      setMaterialError('');
      return;
    }
    let active = true;
    setMaterialBlob(null);
    setMaterialText('');
    setMaterialError('');
    void apiBlob(`/notes/${encodeURIComponent(activeLesson.note.id)}/view`)
      .then(async (blob) => {
        if (!active) return;
        if (blob.type.includes('application/json')) {
          const parsed = JSON.parse(await blob.text()) as { data?: { note?: { description?: string } } };
          setMaterialText(parsed.data?.note?.description ?? '');
        } else {
          setMaterialBlob(blob);
        }
      })
      .catch((err: unknown) => {
        if (active) setMaterialError(err instanceof ApiError ? err.message : 'Study material could not be loaded.');
      });
    return () => { active = false; };
  }, [activeLesson]);

  const progressMutation = useMutation({
    mutationFn: (payload: { lessonId: string; completed?: boolean; lastPositionSec?: number; playbackSpeed?: number }) => api(
      `/curriculum/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(payload.lessonId)}/progress`,
      {
        method: 'PUT',
        body: JSON.stringify({
          ...(payload.completed !== undefined ? { completed: payload.completed } : {}),
          ...(payload.lastPositionSec !== undefined ? { lastPositionSec: payload.lastPositionSec } : {}),
          ...(payload.playbackSpeed !== undefined ? { playbackSpeed: payload.playbackSpeed } : {}),
        }),
      },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    },
  });

  const questionsQuery = useQuery({
    queryKey: ['lesson-questions', courseId, activeLesson?.id],
    queryFn: () => api<{ questions: QuestionRow[] }>(
      `/curriculum/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(activeLesson!.id)}/questions`,
    ),
    enabled: Boolean(courseId && activeLesson?.id),
  });

  const notesQuery = useQuery({
    queryKey: ['lesson-student-notes', courseId, activeLesson?.id],
    queryFn: () => api<{ notes: StudentNoteRow[] }>(
      `/curriculum/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(activeLesson!.id)}/notes`,
    ),
    enabled: Boolean(courseId && activeLesson?.id),
  });

  const checkpointsQuery = useQuery({
    queryKey: ['lesson-video-checkpoints', activeLesson?.id],
    queryFn: () => api<{ checkpoints: VideoCheckpointRow[] }>(
      `/interactive/lessons/${encodeURIComponent(activeLesson!.id)}/checkpoints`,
    ),
    enabled: Boolean(activeLesson?.id && activeLesson.lessonType === 'VIDEO'),
  });

  const verifyCheckpointMutation = useMutation({
    mutationFn: () => api<{ correct: boolean; hint: string | null }>(
      `/interactive/checkpoints/${encodeURIComponent(activeCheckpoint!.id)}/verify`,
      { method: 'POST', body: JSON.stringify({ selectedIndex: checkpointChoice }) },
    ),
    onSuccess: (res) => {
      if (res.correct) {
        setAnsweredCheckpointIds((prev) => ({ ...prev, [activeCheckpoint!.id]: true }));
        setActiveCheckpoint(null);
        setCheckpointFeedback('');
        void videoRef.current?.play().catch(() => undefined);
      } else {
        setCheckpointFeedback(res.hint ?? 'Try again!');
      }
    },
  });

  const createQuestionMutation = useMutation({
    mutationFn: () => api(
      `/curriculum/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(activeLesson!.id)}/questions`,
      {
        method: 'POST',
        body: JSON.stringify({
          title: questionTitle,
          body: questionBody,
          timestampSec: videoRef.current ? Math.floor(videoRef.current.currentTime) : null,
        }),
      },
    ),
    onSuccess: async () => {
      setQuestionTitle('');
      setQuestionBody('');
      await queryClient.invalidateQueries({ queryKey: ['lesson-questions', courseId, activeLesson?.id] });
    },
  });

  const replyMutation = useMutation({
    mutationFn: ({ questionId, body }: { questionId: string; body: string }) => api(
      `/curriculum/courses/${encodeURIComponent(courseId)}/questions/${encodeURIComponent(questionId)}/replies`,
      { method: 'POST', body: JSON.stringify({ body }) },
    ),
    onSuccess: async (_data, vars) => {
      setReplyDrafts((current) => ({ ...current, [vars.questionId]: '' }));
      await queryClient.invalidateQueries({ queryKey: ['lesson-questions', courseId, activeLesson?.id] });
    },
  });

  const createNoteMutation = useMutation({
    mutationFn: () => api(
      `/curriculum/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(activeLesson!.id)}/notes`,
      {
        method: 'POST',
        body: JSON.stringify({
          timestampSec: videoRef.current ? Math.floor(videoRef.current.currentTime) : 0,
          isBookmark: noteIsBookmark,
          content: noteContent,
        }),
      },
    ),
    onSuccess: async () => {
      setNoteContent('');
      setNoteIsBookmark(false);
      await queryClient.invalidateQueries({ queryKey: ['lesson-student-notes', courseId, activeLesson?.id] });
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (noteId: string) => api(
      `/curriculum/courses/${encodeURIComponent(courseId)}/notes/${encodeURIComponent(noteId)}`,
      { method: 'DELETE' },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['lesson-student-notes', courseId, activeLesson?.id] });
    },
  });

  const seekTo = (seconds: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = seconds;
      void videoRef.current.play().catch(() => undefined);
    }
  };

  if (curriculumQuery.isLoading) {
    return <div className="portal-layout"><PortalSidebar role={user?.role ?? 'STUDENT'} /><p className="loading">Loading course player…</p></div>;
  }

  if (curriculumQuery.error) {
    return (
      <div className="portal-layout">
        <PortalSidebar role={user?.role ?? 'STUDENT'} />
        <section className="portal-content">
          <PageHeader title="Course Player" backTo={`/student/courses/${encodeURIComponent(courseId)}`} breadcrumbs={['Courses', 'Player']} />
          <p className="notice notice-error" role="alert">
            {curriculumQuery.error instanceof ApiError ? curriculumQuery.error.message : 'Unable to open course player.'}
          </p>
        </section>
      </div>
    );
  }

  const data = curriculumQuery.data!;

  return (
    <div className="portal-layout">
      <PortalSidebar role={user?.role ?? 'STUDENT'} />
      <section className="portal-content">
        <PageHeader
          title={`${data.course.code} · ${data.course.title}`}
          backTo={`/student/courses/${encodeURIComponent(courseId)}`}
          breadcrumbs={['Courses', data.course.title, 'Player']}
        />

        <div className="card" style={{ padding: '14px 18px', marginBottom: '16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 240px' }}>
            <strong>Progress: {data.summary.completionPercent}%</strong>
            <progress value={data.summary.completionPercent} max={100} style={{ flex: 1, maxWidth: '240px' }} />
            <span className="muted">{data.summary.completedLessons} / {data.summary.totalLessons} lessons</span>
          </div>
          <div className="row-actions">
            <label className="field checkbox-field" style={{ margin: 0 }}>
              <input type="checkbox" checked={autoAdvance} onChange={(e) => setAutoAdvance(e.target.checked)} />
              <span>Auto-advance</span>
            </label>
            <Button variant="secondary" onClick={() => setSidebarOpen((open) => !open)}>
              {sidebarOpen ? 'Hide Curriculum' : 'Show Curriculum'}
            </Button>
          </div>
        </div>

        {!activeLesson ? (
          <div className="card empty-state">
            <h2>No curriculum lessons yet</h2>
            <p>Your tutor has not published structured lessons for this course yet.</p>
          </div>
        ) : (
          <div className={`course-player-layout ${sidebarOpen ? '' : 'course-player-expanded'}`}>
            <div className="course-player-main">
              <div className="card" style={{ padding: '20px' }}>
                <div className="list-heading" style={{ marginBottom: '12px' }}>
                  <div>
                    <p className="eyebrow" style={{ marginBottom: '4px' }}>{activeLesson.lessonType.replace('_', ' ')}</p>
                    <h2 style={{ margin: 0 }}>{activeLesson.title}</h2>
                  </div>
                  <div className="row-actions">
                    <Button
                      variant={activeLesson.progress.completed ? 'secondary' : 'primary'}
                      disabled={progressMutation.isPending}
                      onClick={() => progressMutation.mutate({
                        lessonId: activeLesson.id,
                        completed: !activeLesson.progress.completed,
                      })}
                    >
                      {activeLesson.progress.completed ? 'Completed ✓' : 'Mark as Complete'}
                    </Button>
                  </div>
                </div>

                {activeLesson.lessonType === 'VIDEO' && activeLesson.mediaItem && (
                  <div className="course-player-theater">
                  {activeLesson.mediaItem.source === 'YOUTUBE' && activeLesson.mediaItem.youtubeVideoId ? (
                    <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, overflow: 'hidden', borderRadius: '10px', background: '#000' }}>
                      <iframe
                        title={activeLesson.title}
                        src={`https://www.youtube-nocookie.com/embed/${activeLesson.mediaItem.youtubeVideoId}?start=${activeLesson.progress.lastPositionSec}`}
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
                        allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  ) : (
                    <video
                      ref={videoRef}
                      controls
                      controlsList="nodownload"
                      style={{ width: '100%', maxHeight: '62vh', borderRadius: '10px', background: '#000', display: 'block' }}
                      src={apiUrl(`/student/media/${encodeURIComponent(activeLesson.mediaItem.id)}/stream`)}
                      onLoadedMetadata={(event) => {
                        const el = event.currentTarget;
                        if (activeLesson.progress.lastPositionSec > 0 && activeLesson.progress.lastPositionSec < el.duration) {
                          el.currentTime = activeLesson.progress.lastPositionSec;
                        }
                        if (activeLesson.progress.playbackSpeed) {
                          el.playbackRate = activeLesson.progress.playbackSpeed;
                        }
                      }}
                      onPause={(event) => {
                        progressMutation.mutate({
                          lessonId: activeLesson.id,
                          lastPositionSec: Math.floor(event.currentTarget.currentTime),
                          playbackSpeed: event.currentTarget.playbackRate,
                        });
                      }}
                      onTimeUpdate={(event) => {
                        const sec = Math.floor(event.currentTarget.currentTime);
                        const due = (checkpointsQuery.data?.checkpoints ?? []).find(
                          (cp) => !answeredCheckpointIds[cp.id] && sec >= cp.triggerSec,
                        );
                        if (due && activeCheckpoint?.id !== due.id) {
                          event.currentTarget.pause();
                          setActiveCheckpoint(due);
                          setCheckpointChoice(0);
                          setCheckpointFeedback('');
                        }
                      }}
                      onEnded={() => {
                        progressMutation.mutate({
                          lessonId: activeLesson.id,
                          completed: true,
                          lastPositionSec: 0,
                        });
                        if (autoAdvance && nextLesson) selectLesson(nextLesson.id);
                      }}
                    />
                  )}
                  </div>
                )}

                {activeLesson.lessonType === 'VIDEO' && activeCheckpoint && (
                  <div className="card" style={{ padding: '16px', marginTop: '12px', borderColor: 'var(--brand-magenta)' }} role="dialog" aria-label="Interactive video checkpoint">
                    <p className="eyebrow">CONCEPT CHECKPOINT @ {formatTime(activeCheckpoint.triggerSec)}</p>
                    <h3 style={{ margin: '4px 0 10px' }}>{activeCheckpoint.question}</h3>
                    <div className="form-stack">
                      {activeCheckpoint.options.map((option, idx) => (
                        <label key={option} className="field checkbox-field">
                          <input type="radio" name="video-checkpoint" checked={checkpointChoice === idx} onChange={() => setCheckpointChoice(idx)} />
                          <span>{option}</span>
                        </label>
                      ))}
                    </div>
                    {checkpointFeedback && <p className="notice notice-error" style={{ marginTop: '8px' }}>{checkpointFeedback}</p>}
                    <div style={{ marginTop: '10px' }}>
                      <Button disabled={verifyCheckpointMutation.isPending} onClick={() => verifyCheckpointMutation.mutate()}>
                        Verify &amp; Continue
                      </Button>
                    </div>
                  </div>
                )}

                {activeLesson.lessonType === 'STUDY_MATERIAL' && (
                  <div className="student-viewer" onContextMenu={(e) => e.preventDefault()} onCopy={(e) => e.preventDefault()}>
                    {materialError && <p className="notice notice-error">{materialError}</p>}
                    {materialText && <div className="protected-text"><p>{materialText}</p></div>}
                    {materialBlob?.type === 'application/pdf' && (
                      <ProtectedPdfViewer
                        blob={materialBlob}
                        watermark={[user?.name ?? 'Learner', user?.studentId ?? user?.email ?? ''].filter(Boolean).join(' · ')}
                      />
                    )}
                    {!materialError && !materialText && !materialBlob && <p className="loading">Loading study material…</p>}
                  </div>
                )}

                {activeLesson.lessonType === 'ASSESSMENT' && activeLesson.assessment && (
                  <div className="notice notice-info" style={{ display: 'grid', gap: '10px' }}>
                    <strong>Assessment: {activeLesson.assessment.title}</strong>
                    <p style={{ margin: 0 }}>Duration: {activeLesson.assessment.durationMinutes} min · Total marks: {activeLesson.assessment.totalMarks}</p>
                    <div>
                      <Link className="button button-primary" to={`/student/courses/${encodeURIComponent(courseId)}?tab=assessments`}>
                        Open Assessment
                      </Link>
                    </div>
                  </div>
                )}

                {activeLesson.lessonType === 'TEXT' && (
                  <div className="card" style={{ padding: '18px', background: 'var(--surface-muted)', whiteSpace: 'pre-wrap' }}>
                    {activeLesson.textContent || activeLesson.description || 'No lesson text provided.'}
                  </div>
                )}

                <div className="row-actions" style={{ marginTop: '16px', justifyContent: 'space-between' }}>
                  <Button variant="secondary" disabled={!previousLesson} onClick={() => previousLesson && selectLesson(previousLesson.id)}>
                    ← Previous Lesson
                  </Button>
                  <Button variant="secondary" disabled={!nextLesson} onClick={() => nextLesson && selectLesson(nextLesson.id)}>
                    Next Lesson →
                  </Button>
                </div>
              </div>

              <div className="card" style={{ padding: '20px', marginTop: '16px' }}>
                <div className="row-actions" style={{ marginBottom: '14px' }}>
                  <Button variant={bottomTab === 'qa' ? 'primary' : 'secondary'} onClick={() => setBottomTab('qa')}>
                    Lesson Q&amp;A ({questionsQuery.data?.questions.length ?? 0})
                  </Button>
                  <Button variant={bottomTab === 'notes' ? 'primary' : 'secondary'} onClick={() => setBottomTab('notes')}>
                    Bookmarks &amp; Notes ({notesQuery.data?.notes.length ?? 0})
                  </Button>
                </div>

                {bottomTab === 'qa' ? (
                  <div className="form-stack">
                    <form
                      className="form-stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        createQuestionMutation.mutate();
                      }}
                    >
                      <Field label="Question Title" value={questionTitle} onChange={(e) => setQuestionTitle(e.target.value)} required placeholder="Summarize your question" />
                      <label className="field">
                        <span>Question Details</span>
                        <textarea className="input textarea" value={questionBody} onChange={(e) => setQuestionBody(e.target.value)} required />
                      </label>
                      <div>
                        <Button type="submit" disabled={createQuestionMutation.isPending}>
                          {createQuestionMutation.isPending ? 'Posting…' : 'Ask Question'}
                        </Button>
                      </div>
                    </form>
                    {(questionsQuery.data?.questions ?? []).map((q) => (
                      <article className="card" key={q.id} style={{ padding: '14px' }}>
                        <div className="course-meta">
                          <strong>{q.title}</strong>
                          <div>
                            {q.pinned && <span className="status-pill status-published">PINNED</span>}
                            {q.timestampSec !== null && (
                              <button type="button" className="tutor-name-button" onClick={() => seekTo(q.timestampSec!)}>
                                @ {formatTime(q.timestampSec)}
                              </button>
                            )}
                          </div>
                        </div>
                        <p style={{ margin: '6px 0' }}>{q.body}</p>
                        <p className="muted" style={{ fontSize: '12px' }}>By {q.authorUser.name} ({q.authorUser.role})</p>
                        {q.replies.map((r) => (
                          <div key={r.id} style={{ marginTop: '8px', paddingLeft: '12px', borderLeft: '3px solid var(--border-subtle)' }}>
                            <p style={{ margin: '2px 0' }}>
                              {r.isTopAnswer && <span className="status-pill status-published" style={{ marginRight: '6px' }}>TOP ANSWER</span>}
                              {r.body}
                            </p>
                            <small className="muted">{r.authorUser.name} ({r.authorUser.role})</small>
                          </div>
                        ))}
                        <div className="inline-input" style={{ marginTop: '10px' }}>
                          <input
                            className="input"
                            placeholder="Write a reply…"
                            value={replyDrafts[q.id] ?? ''}
                            onChange={(e) => setReplyDrafts((c) => ({ ...c, [q.id]: e.target.value }))}
                          />
                          <Button
                            variant="secondary"
                            disabled={!replyDrafts[q.id]?.trim() || replyMutation.isPending}
                            onClick={() => replyMutation.mutate({ questionId: q.id, body: replyDrafts[q.id]!.trim() })}
                          >
                            Reply
                          </Button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="form-stack">
                    <form
                      className="form-stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        createNoteMutation.mutate();
                      }}
                    >
                      <label className="field">
                        <span>Add Timestamped Note or Bookmark</span>
                        <textarea className="input textarea" value={noteContent} onChange={(e) => setNoteContent(e.target.value)} required placeholder="Write a personal note at the current video timestamp…" />
                      </label>
                      <label className="field checkbox-field">
                        <input type="checkbox" checked={noteIsBookmark} onChange={(e) => setNoteIsBookmark(e.target.checked)} />
                        <span>Mark as Bookmark</span>
                      </label>
                      <div>
                        <Button type="submit" disabled={createNoteMutation.isPending}>
                          {createNoteMutation.isPending ? 'Saving…' : 'Save Note'}
                        </Button>
                      </div>
                    </form>
                    {(notesQuery.data?.notes ?? []).map((note) => (
                      <div className="card" key={note.id} style={{ padding: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                        <div>
                          <div>
                            {note.isBookmark && <span className="status-pill status-published" style={{ marginRight: '6px' }}>BOOKMARK</span>}
                            <button type="button" className="tutor-name-button" onClick={() => seekTo(note.timestampSec)}>
                              @ {formatTime(note.timestampSec)}
                            </button>
                          </div>
                          <p style={{ margin: '6px 0 0' }}>{note.content}</p>
                        </div>
                        <Button variant="secondary" onClick={() => deleteNoteMutation.mutate(note.id)}>Delete</Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {sidebarOpen && (
              <aside className="course-player-sidebar card" aria-label="Course curriculum">
                <h3 style={{ margin: '0 0 12px' }}>Course Content</h3>
                <div className="form-stack">
                  {data.sections.map((section, sectionIndex) => (
                    <div key={section.id}>
                      <strong style={{ display: 'block', marginBottom: '6px' }}>
                        Section {sectionIndex + 1}: {section.title}
                      </strong>
                      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '6px' }}>
                        {section.lessons.map((lesson, lessonIndex) => {
                          const isCurrent = lesson.id === activeLesson.id;
                          return (
                            <li key={lesson.id}>
                              <button
                                type="button"
                                className={`button ${isCurrent ? 'button-primary' : 'button-secondary'}`}
                                style={{ width: '100%', justifyContent: 'space-between', textAlign: 'left', padding: '10px 12px', height: 'auto' }}
                                onClick={() => selectLesson(lesson.id)}
                              >
                                <span>
                                  {lesson.progress.completed ? '✓ ' : ''}
                                  {sectionIndex + 1}.{lessonIndex + 1} {lesson.title}
                                </span>
                                <small>{Math.max(1, Math.round(lesson.durationSeconds / 60))}m</small>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              </aside>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
