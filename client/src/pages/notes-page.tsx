import { isPlatformRole } from '../types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { Field } from '../components/field';
import { ConfirmDialog, Toast } from '../components/feedback';
import { PortalSidebar } from '../components/portal-sidebar';
import { PageHeader } from '../components/page-header';
import { ProtectedPdfViewer } from '../components/protected-pdf-viewer';
import { Button } from '../components/ui/button';
import { api, apiBlob, ApiError } from '../lib/api';

type Note = {
  id: string;
  title: string;
  subject: string;
  description: string | null;
  originalName: string | null;
  published: boolean;
  freePreview?: boolean;
  locked?: boolean;
  saved?: boolean;
  course: { id: string; title: string; code: string } | null;
  createdAt: string;
  updatedAt: string;
  author: { id: string; name: string; role: string };
};
type NoteViewerResponse = { data: { note: Pick<Note, 'id' | 'title' | 'subject' | 'description' | 'originalName'> } };
type ViewerState = { blob?: Blob; note?: NoteViewerResponse['data']['note']; error?: string; loading: boolean };

function validationFieldErrors(error: unknown) {
  if (!(error instanceof ApiError)) return {};
  return error.details.reduce<Record<string, string>>((errors, detail) => {
    const field = detail.path[0];
    if (typeof field === 'string') errors[field] = detail.message;
    return errors;
  }, {});
}

function locationPathForRole(role: string): string {
  if (isPlatformRole(role)) return '/super-admin/organizations';
  if (role === 'ORG_ADMIN') return '/org-admin/materials';
  if (role === 'TUTOR') return '/tutor/materials';
  return '/student/courses';
}

function Watermark() {
  const { user } = useAuth();
  const identifier = user?.studentId ?? user?.email ?? user?.role ?? '';
  const value = [user?.name ?? 'User', identifier].filter(Boolean).join(' · ');
  return <div className="page-watermark" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <span key={index}>{value}</span>)}</div>;
}

function ProtectedImage({ blob, obscured = false }: { blob: Blob; obscured?: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);
  if (obscured) {
    return <div className="secure-document-obscured" role="status">Study material hidden while this window is inactive or capture is attempted.</div>;
  }
  return (
    <div
      className="protected-image"
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
    >
      {url && <img src={url} alt="Study material attachment" draggable={false} />}
      <Watermark />
    </div>
  );
}

export function NotesPage({ embeddedCourseId, apiPrefix = '' }: { embeddedCourseId?: string; apiPrefix?: string } = {}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const role = user?.role ?? 'STUDENT';
  const isStudent = role === 'STUDENT';
  const canCreate = ['ORG_ADMIN', 'TUTOR', 'SUPER_ADMIN', 'COMPANY_ADMIN'].includes(role);
  const notesBase = `${apiPrefix}/notes`;
  const coursesBase = `${apiPrefix}/courses`;
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [subject, setSubject] = useState(searchParams.get('subject') ?? '');
  const courseId = embeddedCourseId ?? searchParams.get('courseId') ?? '';
  const savedFilter = searchParams.get('saved') ?? (isStudent ? 'all' : '');
  const [editing, setEditing] = useState<Note | null>(null);
  const [viewing, setViewing] = useState<Note | null>(null);
  const [obscured, setObscured] = useState(false);
  const [viewState, setViewState] = useState<ViewerState>({ loading: false });
  const [pendingDelete, setPendingDelete] = useState<Note | null>(null);
  const [toast, setToast] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState(() => ({ title: '', subject: '', description: '', courseId: embeddedCourseId ?? '', freePreview: false }));
  const [attachment, setAttachment] = useState<File | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [editBaseline, setEditBaseline] = useState<{ title: string; subject: string; description: string; courseId: string; freePreview: boolean } | null>(null);
  const courseOptions = useQuery({
    queryKey: ['courses', role, apiPrefix],
    queryFn: () => api<{ courses: Array<{ id: string; title: string; code: string }> }>(coursesBase),
    enabled: !embeddedCourseId && (role === 'ORG_ADMIN' || role === 'TUTOR' || isPlatformRole(role)),
  });
  useEffect(() => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (search.trim()) next.set('search', search.trim());
      else next.delete('search');
      if (subject) next.set('subject', subject);
      else next.delete('subject');
      if (savedFilter) next.set('saved', savedFilter);
      else next.delete('saved');
      return next;
    }, { replace: true });
  }, [savedFilter, search, setSearchParams, subject]);
  const queryString = new URLSearchParams();
  if (search.trim()) queryString.set('search', search.trim());
  if (subject) queryString.set('subject', subject);
  if (courseId) queryString.set('courseId', courseId);
  if (isStudent && (savedFilter === 'true' || savedFilter === 'false' || savedFilter === 'all')) queryString.set('saved', savedFilter);
  const notes = useQuery({
    queryKey: ['notes', apiPrefix, search.trim(), subject, courseId, role, savedFilter],
    queryFn: () => api<{ notes: Note[] }>(`${notesBase}?${queryString.toString()}`),
  });
  useEffect(() => {
    const noteId = searchParams.get('view');
    setViewing(notes.data?.notes.find((note) => note.id === noteId) ?? null);
  }, [notes.data, searchParams]);
  const invalidateNotes = () => queryClient.invalidateQueries({ queryKey: ['notes'] });
  const createMutation = useMutation({
    mutationFn: async (published: boolean) => {
      const body = new FormData();
      body.append('title', draft.title);
      body.append('subject', draft.subject);
      body.append('description', draft.description);
      const courseId = embeddedCourseId ?? draft.courseId;
      body.append('courseId', courseId);
      body.append('freePreview', String(draft.freePreview));
      body.append('published', String(published));
      if (attachment) body.append('file', attachment);
      return api<{ note: Note }>(notesBase, { method: 'POST', body });
    },
    onSuccess: async (_result, published) => {
      setDraft({ title: '', subject: '', description: '', courseId: embeddedCourseId ?? '', freePreview: false });
      setAttachment(null);
      setToast(published ? 'Study material published.' : 'Study material saved as a draft.');
      setErrorMessage('');
      setFieldErrors({});
      await invalidateNotes();
    },
    onError: (error) => {
      setErrorMessage(error instanceof ApiError ? error.message : 'Study material could not be saved.');
      setFieldErrors(validationFieldErrors(error));
    },
  });
  const updateMutation = useMutation({
    mutationFn: () => api<{ note: Note }>(`${notesBase}/${editing!.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...draft, courseId: embeddedCourseId ?? (draft.courseId || null) }),
    }),
    onSuccess: async () => {
      setEditing(null);
      setDraft({ title: '', subject: '', description: '', courseId: embeddedCourseId ?? '', freePreview: false });
      setEditBaseline(null);
      setFieldErrors({});
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('edit');
        return next;
      }, { replace: true });
      setToast('Study material updated.');
      setErrorMessage('');
      await invalidateNotes();
    },
    onError: (error) => {
      setErrorMessage(error instanceof ApiError ? error.message : 'Study material could not be updated.');
      setFieldErrors(validationFieldErrors(error));
    },
  });
  const publishMutation = useMutation({
    mutationFn: ({ note, publish }: { note: Note; publish: boolean }) =>
      api(`${notesBase}/${note.id}/${publish ? 'publish' : 'unpublish'}`, { method: 'POST' }),
    onSuccess: async (_data, variables) => {
      setToast(variables.publish ? 'Study material published.' : 'Study material unpublished.');
      setErrorMessage('');
      await invalidateNotes();
    },
    onError: (error) => setErrorMessage(error instanceof ApiError ? error.message : 'Study material status could not be changed.'),
  });
  const deleteMutation = useMutation({
    mutationFn: (note: Note) => api(`${notesBase}/${note.id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setPendingDelete(null);
      setToast('Study material deleted.');
      setErrorMessage('');
      await invalidateNotes();
    },
    onError: (error) => setErrorMessage(error instanceof ApiError ? error.message : 'Study material could not be deleted.'),
  });
  const savedMutation = useMutation({
    mutationFn: ({ note, save }: { note: Note; save: boolean }) =>
      api(`${notesBase}/${note.id}/saved`, { method: save ? 'PUT' : 'DELETE' }),
    onSuccess: async (_result, { save }) => {
      setToast(save ? 'Study material saved to your course list.' : 'Study material removed from your list.');
      await invalidateNotes();
    },
    onError: (error) => setErrorMessage(error instanceof ApiError ? error.message : 'Saved study material status could not be changed.'),
  });

  useEffect(() => {
    if (!viewing) {
      setViewState({ loading: false });
      return;
    }
    let active = true;
    setViewState({ loading: true });
    void apiBlob(`${notesBase}/${viewing.id}/view`).then(async (blob) => {
      if (!active) return;
      if (blob.type.includes('application/json')) {
        const response = await blob.text();
        const data = JSON.parse(response) as NoteViewerResponse;
        setViewState({ loading: false, note: data.data.note });
      } else {
        setViewState({ loading: false, blob });
      }
    }).catch((error: unknown) => {
      if (!active) return;
      setViewState({ loading: false, error: error instanceof ApiError ? error.message : 'This study material could not be opened.' });
    });
    return () => { active = false; };
  }, [notesBase, viewing]);

  useEffect(() => {
    if (!viewing) {
      setObscured(false);
      return;
    }
    let captureTimer: number | undefined;
    const triggerCaptureHide = () => {
      setObscured(true);
      if (captureTimer) window.clearTimeout(captureTimer);
      captureTimer = window.setTimeout(() => {
        if (!document.hidden && document.hasFocus()) setObscured(false);
      }, 1500);
    };
    const updateVisibility = () => setObscured(document.hidden || !document.hasFocus());
    const hideForPrint = () => setObscured(true);
    const restoreAfterPrint = () => setObscured(false);
    const preventRestrictedShortcuts = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isPrintScreen = key === 'printscreen' || event.code === 'PrintScreen';
      const isScreenshotCombo = (event.ctrlKey || event.metaKey) && event.shiftKey && ['s', '3', '4', '5'].includes(key);
      const isRestrictedCombo = (event.ctrlKey || event.metaKey) && ['p', 's', 'c', 'x', 'u'].includes(key);
      const isDevTools = event.key === 'F12' || ((event.ctrlKey || event.metaKey) && event.shiftKey && ['i', 'j', 'c'].includes(key));
      if (isPrintScreen || isScreenshotCombo) {
        event.preventDefault();
        event.stopPropagation();
        triggerCaptureHide();
        if (isPrintScreen && navigator.clipboard?.writeText) void navigator.clipboard.writeText('').catch(() => undefined);
      } else if (isRestrictedCombo || isDevTools) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    updateVisibility();
    document.addEventListener('visibilitychange', updateVisibility);
    window.addEventListener('blur', updateVisibility);
    window.addEventListener('focus', updateVisibility);
    window.addEventListener('beforeprint', hideForPrint);
    window.addEventListener('afterprint', restoreAfterPrint);
    window.addEventListener('keydown', preventRestrictedShortcuts, true);
    window.addEventListener('keyup', preventRestrictedShortcuts, true);
    return () => {
      if (captureTimer) window.clearTimeout(captureTimer);
      document.removeEventListener('visibilitychange', updateVisibility);
      window.removeEventListener('blur', updateVisibility);
      window.removeEventListener('focus', updateVisibility);
      window.removeEventListener('beforeprint', hideForPrint);
      window.removeEventListener('afterprint', restoreAfterPrint);
      window.removeEventListener('keydown', preventRestrictedShortcuts, true);
      window.removeEventListener('keyup', preventRestrictedShortcuts, true);
    };
  }, [viewing]);

  const notesList = notes.data?.notes ?? [];
  const subjects = [...new Set(notesList.map((note) => note.subject))].sort();
  const canManage = (note: Note) => role === 'ORG_ADMIN' || isPlatformRole(role) || note.author.id === user?.id;
  const isSaving = createMutation.isPending || updateMutation.isPending;
  const currentDashboard = embeddedCourseId
    ? role === 'TUTOR'
      ? `/tutor/courses/${encodeURIComponent(embeddedCourseId)}?tab=materials`
      : `/student/courses/${encodeURIComponent(embeddedCourseId)}/materials`
    : role === 'ORG_ADMIN' ? '/org-admin' : role === 'TUTOR' ? '/tutor' : isPlatformRole(role) ? '/super-admin/organizations' : '/student/courses';
  const listQuery = new URLSearchParams();
  for (const key of ['search', 'subject', 'courseId', 'saved']) {
    const value = searchParams.get(key);
    if (value) listQuery.set(key, value);
  }
  const embeddedRoute = embeddedCourseId
    ? role === 'TUTOR'
      ? `/tutor/courses/${encodeURIComponent(embeddedCourseId)}?tab=materials`
      : `/student/courses/${encodeURIComponent(embeddedCourseId)}/materials`
    : locationPathForRole(role);
  const noteListRoute = `${embeddedRoute}${listQuery.size ? `${embeddedCourseId && role === 'TUTOR' ? '&' : '?'}${listQuery.toString()}` : ''}`;
  const isEditDirty = Boolean(editing && editBaseline && (
    draft.title !== editBaseline.title || draft.subject !== editBaseline.subject || draft.description !== editBaseline.description
    || draft.courseId !== editBaseline.courseId || draft.freePreview !== editBaseline.freePreview
  ));
  const validateCreate = (published: boolean) => {
    if (!draft.title.trim() || !draft.subject.trim()) {
      setErrorMessage('Title and subject/category are required.');
      return false;
    }
    if (published && !(embeddedCourseId ?? draft.courseId)) {
      setErrorMessage('Select a course before publishing study material.');
      return false;
    }
    if (attachment) {
      const extension = attachment.name.toLowerCase().split('.').pop();
      const allowedMimeTypes: Record<string, string> = {
        pdf: 'application/pdf',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
      };
      if (!extension || allowedMimeTypes[extension] !== attachment.type.toLowerCase()) {
        setErrorMessage('Attach a valid PDF, PNG, JPG, or WEBP file.');
        return false;
      }
      if (attachment.size > 20 * 1024 * 1024) {
        setErrorMessage('Study material files must be 20 MB or smaller.');
        return false;
      }
    }
    setErrorMessage('');
    return true;
  };
  const submitCreate = (published: boolean) => {
    if (validateCreate(published)) createMutation.mutate(published);
  };
  const cancelEdit = () => {
    setEditing(null);
    setDraft({ title: '', subject: '', description: '', courseId: embeddedCourseId ?? '', freePreview: false });
    setEditBaseline(null);
    setConfirmDiscard(false);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('edit');
      return next;
    }, { replace: true });
  };
  const requestCancelEdit = () => {
    if (isEditDirty) setConfirmDiscard(true);
    else cancelEdit();
  };

  const content = (
      <section className="portal-content">
        {!embeddedCourseId && <>
          <p className="eyebrow">{isStudent ? 'STUDY MATERIALS' : 'ORGANIZATION WORKSPACE'}</p>
          <PageHeader title={canCreate ? 'Publish Study Materials' : 'Study Materials'} backTo={currentDashboard} breadcrumbs={['Dashboard', canCreate ? 'Publish Study Materials' : 'Study Materials']} hasUnsavedChanges={!editing && (Boolean(draft.title || draft.subject || draft.description || draft.courseId) || Boolean(attachment))} />
          <p className="muted">{isStudent ? 'View published study materials from your organization.' : 'Create, publish, and manage organization study materials.'}</p>
        </>}
        {canCreate && <form className="card module-form" onSubmit={(event) => {
          event.preventDefault();
          if (editing) updateMutation.mutate();
          else submitCreate(false);
        }}>
          {editing
            ? <PageHeader title="Edit study material" backTo={noteListRoute} breadcrumbs={['Publish Study Materials', editing.title, 'Edit']} hasUnsavedChanges={isEditDirty} />
            : <h2>Add Study Material</h2>}
          <div className="form-grid">
            <Field label="Title" value={draft.title} onChange={(event) => setDraft((value) => ({ ...value, title: event.target.value }))} required maxLength={160} />
            <Field label="Subject / category" value={draft.subject} onChange={(event) => setDraft((value) => ({ ...value, subject: event.target.value }))} required maxLength={100} />
          </div>
          <label className="field"><span>Description (optional)</span><textarea className="input textarea" value={draft.description} onChange={(event) => setDraft((value) => ({ ...value, description: event.target.value }))} maxLength={10000} />{fieldErrors.description && <span className="field-error" role="alert">{fieldErrors.description}</span>}</label>
          {!embeddedCourseId && (role === 'ORG_ADMIN' || role === 'TUTOR' || isPlatformRole(role)) && <label className="field"><span>Optional course</span><select className="input" aria-invalid={Boolean(fieldErrors.courseId)} value={draft.courseId} onChange={(event) => setDraft((value) => ({ ...value, courseId: event.target.value }))}><option value="">Not linked to a course</option>{(courseOptions.data?.courses ?? []).map((course) => <option key={course.id} value={course.id}>{course.code} · {course.title}</option>)}</select>{fieldErrors.courseId && <span className="field-error" role="alert">{fieldErrors.courseId}</span>}</label>}
          {(role === 'ORG_ADMIN' || role === 'TUTOR' || isPlatformRole(role)) && <label className="field checkbox-field"><input type="checkbox" checked={draft.freePreview} onChange={(event) => setDraft((value) => ({ ...value, freePreview: event.target.checked }))} /><span>Free preview (accessible without a subscription)</span></label>}
          {!editing && <label className="field"><span>Optional attachment (PDF, PNG, JPG, WEBP · maximum 20 MB)</span><input className="input file-input" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp" onChange={(event) => setAttachment(event.target.files?.[0] ?? null)} /></label>}
          {editing && <p className="muted">To replace an attachment, create a new note with the updated file.</p>}
          {errorMessage && <p className="notice notice-error" role="alert">{errorMessage}</p>}
          <div className="row-actions">{editing
            ? <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : 'Save changes'}</Button>
            : <>
              <Button type="button" variant="secondary" disabled={createMutation.isPending} onClick={() => submitCreate(false)}>{createMutation.isPending ? 'Saving…' : 'Save as draft'}</Button>
              <Button type="button" disabled={createMutation.isPending} onClick={() => submitCreate(true)}>{createMutation.isPending ? 'Publishing…' : 'Publish'}</Button>
            </>}
            {editing && <Button type="button" variant="secondary" onClick={requestCancelEdit}>Cancel edit</Button>}
          </div>
        </form>}
        {confirmDiscard && <ConfirmDialog title="Discard changes?" message="You have unsaved changes. Leave this form and discard them?" confirmLabel="Discard changes" onCancel={() => setConfirmDiscard(false)} onConfirm={cancelEdit} />}
        {!canCreate && errorMessage && <p className="notice notice-error" role="alert">{errorMessage}</p>}
        <div className="directory-filters notes-filters">
          <label className="field search-field"><span>Search title or category</span><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label className="field"><span>Category</span><select className="input" value={subject} onChange={(event) => setSubject(event.target.value)}><option value="">All categories</option>{subjects.map((value) => <option key={value}>{value}</option>)}</select></label>
          {isStudent && <label className="field"><span>Study Materials view</span><select className="input" value={savedFilter} onChange={(event) => setSearchParams((current) => { const next = new URLSearchParams(current); if (event.target.value) next.set('saved', event.target.value); else next.delete('saved'); return next; }, { replace: true })}><option value="true">Saved</option><option value="all">Browse all materials</option><option value="false">Not saved</option></select></label>}
        </div>
        {notes.isLoading && <p className="loading">Loading study materials…</p>}
        {notes.error && <p className="notice notice-error" role="alert">{notes.error instanceof ApiError ? notes.error.message : 'Could not load study materials.'}</p>}
        {notes.data && notesList.length === 0 && <div className="card empty-state"><h2>No study materials found</h2><p>{search || subject ? 'Try another search or category.' : savedFilter === 'true' ? 'Save materials from Browse all materials to build your list.' : 'Published study materials will appear here.'}</p></div>}
        {notesList.length > 0 && <div className="notes-grid">{notesList.map((note) => (
          <article className="card note-card" key={note.id}>
            <div className="course-meta"><span className={`status-pill ${note.published ? 'status-published' : 'status-draft'}`}>{note.published ? 'PUBLISHED' : 'DRAFT'}</span><span>{note.subject}</span>{note.freePreview && <span className="status-pill">FREE PREVIEW</span>}</div>
            <h2>{note.title}</h2><p className="course-description">{note.description}</p>
            {note.course && <p className="note-author">Course: {note.course.code} · {note.course.title}</p>}
            <p className="note-author">By {note.author.name}{note.originalName ? ` · ${note.originalName}` : ''}</p>
            <div className="course-actions">
              {isStudent && note.locked
                ? <Link className="button" to={note.course?.id ? `/student/payments?courseId=${encodeURIComponent(note.course.id)}` : '/student/payments'}>Pay My Fee</Link>
                : <Button variant="secondary" onClick={() => { setErrorMessage(''); setSearchParams((current) => { const next = new URLSearchParams(current); next.set('view', note.id); return next; }); }}>{isStudent ? 'View study material' : 'View'}</Button>}
              {isStudent && !note.locked && <Button variant="secondary" disabled={savedMutation.isPending} onClick={() => savedMutation.mutate({ note, save: !note.saved })}>{note.saved ? 'Remove from My List' : 'Save to My List'}</Button>}
              {!isStudent && canManage(note) && <>
                <Button variant="secondary" onClick={() => {
                  const values = { title: note.title, subject: note.subject, description: note.description ?? '', courseId: note.course?.id ?? '', freePreview: Boolean(note.freePreview) };
                  setEditing(note);
                  setDraft(values);
                  setEditBaseline(values);
                  setErrorMessage('');
                  setSearchParams((current) => { const next = new URLSearchParams(current); next.set('edit', note.id); return next; });
                }}>Edit</Button>
                <Button variant="secondary" disabled={publishMutation.isPending} onClick={() => publishMutation.mutate({ note, publish: !note.published })}>{note.published ? 'Unpublish' : 'Publish'}</Button>
                <Button variant="danger" onClick={() => setPendingDelete(note)}>Delete</Button>
              </>}
            </div>
          </article>
        ))}</div>}
        {viewing && <div className="viewer-backdrop" onContextMenu={(event) => event.preventDefault()} onCopy={(event) => event.preventDefault()} onCut={(event) => event.preventDefault()} onDragStart={(event) => event.preventDefault()} onSelect={(event) => event.preventDefault()}>
          <section className="note-viewer card student-viewer" role="dialog" aria-modal="true" aria-labelledby="note-view-title">
            <div className="viewer-header"><PageHeader title={viewState.note?.title ?? viewing.title} backTo={noteListRoute} breadcrumbs={[canCreate ? 'Publish Study Materials' : 'Study Materials', viewing.title]} onBack={() => setSearchParams((current) => { const next = new URLSearchParams(current); next.delete('view'); return next; }, { replace: true })} /><Button variant="secondary" onClick={() => setSearchParams((current) => { const next = new URLSearchParams(current); next.delete('view'); return next; }, { replace: true })}>Close</Button></div>
            {viewState.loading && <p className="loading">Opening note…</p>}
            {viewState.error && <p className="notice notice-error" role="alert">{viewState.error}</p>}
            {viewState.note && (obscured
              ? <div className="secure-document-obscured" role="status">Study material hidden while this window is inactive or capture is attempted.</div>
              : <div className="protected-text"><p>{viewState.note.description}</p><Watermark /></div>)}
            {viewState.blob?.type === 'application/pdf' && <ProtectedPdfViewer blob={viewState.blob} obscured={obscured} watermark={[user?.name ?? 'User', user?.studentId ?? user?.email ?? user?.role ?? ''].filter(Boolean).join(' · ')} />}
            {viewState.blob?.type.startsWith('image/') && <ProtectedImage blob={viewState.blob} obscured={obscured} />}
            {viewState.blob && !viewState.blob.type.startsWith('image/') && viewState.blob.type !== 'application/pdf' && <p className="notice notice-error">This file type cannot be shown in the viewer.</p>}
            <p className="viewer-disclaimer">Downloads are disabled. Watermark and viewer controls are deterrents only; browsers cannot fully prevent OS-level screenshots or screen recording.</p>
          </section>
        </div>}
        {pendingDelete && <ConfirmDialog
          title={`Delete “${pendingDelete.title}”?`}
          message="The study material will be removed from the portal. This is a soft delete and the stored file is retained."
          confirmLabel="Delete study material"
          busy={deleteMutation.isPending}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => deleteMutation.mutate(pendingDelete)}
        />}
        {toast && <Toast message={toast} onDismiss={() => setToast('')} />}
      </section>
  );
  return embeddedCourseId ? content : <div className="portal-layout"><PortalSidebar role={role} />{content}</div>;
}
