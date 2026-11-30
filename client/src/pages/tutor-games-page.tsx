import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { ApiError, api } from '../lib/api';

type GameStatus = 'DRAFT' | 'PUBLISHED';
type TutorGame = {
  id: string;
  title: string;
  url: string;
  description: string | null;
  status: GameStatus;
  course: { id: string; title: string; code: string };
};
type GameCourse = { id: string; title: string; code: string };
type GameForm = { courseId: string; title: string; url: string; description: string };
const emptyForm: GameForm = { courseId: '', title: '', url: '', description: '' };

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Tutor games could not be saved.';
}

function validHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function TutorGamesPage() {
  const client = useQueryClient();
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState<GameForm>(emptyForm);
  const [feedback, setFeedback] = useState('');
  const [validationError, setValidationError] = useState('');
  const coursesQuery = useQuery({
    queryKey: ['tutor-game-courses'],
    queryFn: () => api<{ courses: GameCourse[] }>('/tutors/games/courses'),
  });
  const gamesQuery = useQuery({
    queryKey: ['tutor-games'],
    queryFn: () => api<{ games: TutorGame[] }>('/tutors/games'),
  });
  const save = useMutation({
    mutationFn: (status: GameStatus) => {
      const payload = {
        courseId: form.courseId,
        title: form.title.trim(),
        url: form.url.trim(),
        description: form.description.trim(),
        status,
      };
      return api<{ game: TutorGame }>(editingId ? `/tutors/games/${encodeURIComponent(editingId)}` : '/tutors/games', {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async (_result, status) => {
      setEditingId('');
      setForm(emptyForm);
      setValidationError('');
      setFeedback(status === 'PUBLISHED' ? 'Game published.' : 'Game saved as a draft.');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['tutor-games'] }),
        client.invalidateQueries({ queryKey: ['student-tutor-games'] }),
      ]);
    },
  });
  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: GameStatus }) =>
      api<{ game: TutorGame }>(`/tutors/games/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      }),
    onSuccess: async () => {
      setFeedback('Game status updated.');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['tutor-games'] }),
        client.invalidateQueries({ queryKey: ['student-tutor-games'] }),
      ]);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/tutors/games/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setFeedback('Game deleted.');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['tutor-games'] }),
        client.invalidateQueries({ queryKey: ['student-tutor-games'] }),
      ]);
    },
  });
  const saveGame = (status: GameStatus) => {
    setFeedback('');
    setValidationError('');
    if (!validHttpUrl(form.url.trim())) {
      setValidationError('Enter a valid HTTP or HTTPS game URL.');
      return;
    }
    save.mutate(status);
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    saveGame('PUBLISHED');
  };
  const edit = (game: TutorGame) => {
    setEditingId(game.id);
    setForm({ courseId: game.course.id, title: game.title, url: game.url, description: game.description ?? '' });
    setFeedback('');
    setValidationError('');
  };
  const cancel = () => {
    setEditingId('');
    setForm(emptyForm);
    setFeedback('');
    setValidationError('');
  };
  const courses = coursesQuery.data?.courses ?? [];
  const games = gamesQuery.data?.games ?? [];
  return <div className="portal-layout">
    <PortalSidebar role="TUTOR" />
    <section className="portal-content">
      <PageHeader title="Games" backTo="/tutor" breadcrumbs={['Tutor Portal', 'Games']} />
      <p className="muted">Share course-related games with students enrolled in your courses.</p>
      <form className="card tutor-game-form" onSubmit={onSubmit}>
        <h2>{editingId ? 'Edit Game' : 'Add a Game'}</h2>
        <div className="form-grid">
          <label className="field"><span>Game Title</span><input className="input" required minLength={2} maxLength={160} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} /></label>
          <label className="field"><span>Course</span><select className="input" required value={form.courseId} onChange={(event) => setForm((current) => ({ ...current, courseId: event.target.value }))}><option value="">Select a course</option>{courses.map((course) => <option key={course.id} value={course.id}>{course.code} · {course.title}</option>)}</select></label>
          <label className="field form-grid-span"><span>Game Link / URL</span><input className="input" type="url" required value={form.url} onChange={(event) => setForm((current) => ({ ...current, url: event.target.value }))} /><small>{form.url && validHttpUrl(form.url.trim()) ? `Valid ${new URL(form.url.trim()).protocol.slice(0, -1)} link` : 'Use a valid HTTP or HTTPS URL.'}</small></label>
          <label className="field form-grid-span"><span>Short Description (optional)</span><textarea className="input textarea" maxLength={500} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></label>
        </div>
        {validationError && <p className="notice notice-error" role="alert">{validationError}</p>}
        {feedback && <p className="notice notice-success" role="status">{feedback}</p>}
        {save.error && <p className="notice notice-error" role="alert">{errorText(save.error)}</p>}
        {coursesQuery.error && <p className="notice notice-error" role="alert">{errorText(coursesQuery.error)}</p>}
        <div className="button-row">
          <Button type="submit" disabled={save.isPending || courses.length === 0}>{save.isPending ? 'Saving…' : 'Save / Publish'}</Button>
          <Button type="button" variant="secondary" disabled={save.isPending || courses.length === 0} onClick={(event) => {
            const formElement = event.currentTarget.form;
            if (formElement?.reportValidity()) saveGame('DRAFT');
          }}>Save as Draft</Button>
          <Button type="button" variant="ghost" onClick={cancel}>Cancel</Button>
        </div>
        {courses.length === 0 && !coursesQuery.isLoading && <p className="muted">No assigned courses are available for games.</p>}
      </form>
      {gamesQuery.isLoading && <p className="loading" role="status">Loading your games…</p>}
      {gamesQuery.error && <p className="notice notice-error" role="alert">{errorText(gamesQuery.error)}</p>}
      {update.error && <p className="notice notice-error" role="alert">{errorText(update.error)}</p>}
      {remove.error && <p className="notice notice-error" role="alert">{errorText(remove.error)}</p>}
      {!gamesQuery.isLoading && games.length === 0 && <div className="card empty-state"><h2>No games yet</h2><p>Add a game to share it with students in one of your courses.</p></div>}
      <div className="tutor-game-list">{games.map((game) => <article className="card tutor-game-row" key={game.id}>
        <div>
          <p className="eyebrow">{game.status} · {game.course.code} — {game.course.title}</p>
          <h2>{game.title}</h2>
          <a href={game.url} target="_blank" rel="noopener noreferrer">{game.url}</a>
          {game.description && <p>{game.description}</p>}
        </div>
        <div className="tutor-game-actions">
          <Button type="button" variant="secondary" onClick={() => edit(game)}>Edit</Button>
          <Button type="button" variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ id: game.id, status: game.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED' })}>{game.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}</Button>
          <Button type="button" variant="ghost" disabled={remove.isPending} onClick={() => {
            if (window.confirm(`Delete "${game.title}"?`)) remove.mutate(game.id);
          }}>Delete</Button>
        </div>
      </article>)}</div>
    </section>
  </div>;
}
