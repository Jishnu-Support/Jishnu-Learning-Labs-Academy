import { isPlatformRole } from '../types';
import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { useAuth } from '../auth/auth-context';
import { ApiError, api } from '../lib/api';
import { roleHomeRoute } from '../lib/auth-routes';

type LearningGame = {
  id: string;
  title: string;
  description: string;
  url: string;
  skillTags: string[];
  courseCodes: string[];
  icon: string;
  embeddable: boolean;
  isActive: boolean;
  sortOrder: number;
};
type GameForm = {
  title: string;
  description: string;
  url: string;
  skillTags: string;
  courseCodes: string;
  icon: string;
  embeddable: boolean;
};
const emptyForm: GameForm = { title: '', description: '', url: '', skillTags: '', courseCodes: '', icon: 'Gamepad2', embeddable: false };

function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Learning Games could not be saved.';
}

export function LearningGamesManagementPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState<GameForm>(emptyForm);
  const [feedback, setFeedback] = useState('');
  const isSuperAdmin = isPlatformRole(user?.role);
  const base = isSuperAdmin ? '/super-admin/learning-games' : '/portal/manage/games';
  const gamesQuery = useQuery({ queryKey: ['managed-learning-games', base], queryFn: () => api<{ games: LearningGame[] }>(base) });
  const games = gamesQuery.data?.games ?? [];
  const hostPreview = useMemo(() => {
    try {
      const url = new URL(form.url);
      return url.protocol === 'https:' ? url.host : 'Use a secure HTTPS URL';
    } catch {
      return '';
    }
  }, [form.url]);
  const save = useMutation({
    mutationFn: () => {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        url: form.url.trim(),
        skillTags: form.skillTags.split(',').map((tag) => tag.trim()).filter(Boolean),
        courseCodes: form.courseCodes.split(',').map((code) => code.trim()).filter(Boolean),
        icon: form.icon.trim(),
        embeddable: form.embeddable,
      };
      return api<{ game: LearningGame }>(editingId ? `${base}/${encodeURIComponent(editingId)}` : base, {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      setEditingId('');
      setForm(emptyForm);
      setFeedback('Learning Game saved.');
      await client.invalidateQueries({ queryKey: ['managed-learning-games', base] });
    },
  });
  const update = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<LearningGame> }) =>
      api(`${base}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
    onSuccess: async () => {
      setFeedback('Learning Games updated.');
      await client.invalidateQueries({ queryKey: ['managed-learning-games', base] });
    },
  });
  const reorder = useMutation({
    mutationFn: (gameIds: string[]) => api(`${base}/reorder`, { method: 'PUT', body: JSON.stringify({ gameIds }) }),
    onSuccess: async () => {
      setFeedback('Learning Game order saved.');
      await client.invalidateQueries({ queryKey: ['managed-learning-games', base] });
    },
  });
  const edit = (game: LearningGame) => {
    setEditingId(game.id);
    setForm({
      title: game.title,
      description: game.description,
      url: game.url,
      skillTags: game.skillTags.join(', '),
      courseCodes: game.courseCodes.join(', '),
      icon: game.icon,
      embeddable: game.embeddable,
    });
    setFeedback('');
  };
  const saveGame = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback('');
    try {
      if (new URL(form.url).protocol !== 'https:') throw new Error('Game links must use HTTPS.');
    } catch {
      setFeedback('Enter a valid HTTPS game URL.');
      return;
    }
    save.mutate();
  };
  const move = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= games.length) return;
    const ordered = [...games];
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    reorder.mutate(ordered.map(({ id }) => id));
  };
  const backTo = roleHomeRoute(user?.role ?? 'STUDENT');

  return <div className="portal-layout">
    <PortalSidebar role={user?.role ?? 'TUTOR'} />
    <section className="portal-content">
      <PageHeader title="Learning Games" backTo={backTo} breadcrumbs={['Learning', 'Learning Games']} />
      <form className="card learning-game-manager-form" onSubmit={saveGame}>
        <h2>{editingId ? 'Edit Learning Game' : 'Add Learning Game'}</h2>
        <div className="form-grid">
          <label className="field"><span>Title</span><input className="input" required maxLength={160} value={form.title} onChange={(event) => setForm((value) => ({ ...value, title: event.target.value }))} /></label>
          <label className="field"><span>Icon name</span><input className="input" required maxLength={64} value={form.icon} onChange={(event) => setForm((value) => ({ ...value, icon: event.target.value }))} /></label>
          <label className="field form-grid-span"><span>HTTPS URL</span><input className="input" type="url" required value={form.url} onChange={(event) => setForm((value) => ({ ...value, url: event.target.value }))} /><small>{hostPreview ? `Host preview: ${hostPreview}` : 'Host preview appears after entering a valid HTTPS URL.'}</small></label>
          <label className="field form-grid-span"><span>Description</span><textarea className="input textarea" maxLength={4000} value={form.description} onChange={(event) => setForm((value) => ({ ...value, description: event.target.value }))} /></label>
          <label className="field"><span>Skill tags (comma-separated)</span><input className="input" required value={form.skillTags} onChange={(event) => setForm((value) => ({ ...value, skillTags: event.target.value }))} /></label>
          <label className="field"><span>Course codes (optional)</span><input className="input" value={form.courseCodes} onChange={(event) => setForm((value) => ({ ...value, courseCodes: event.target.value }))} /></label>
          <label className="checkbox-field form-grid-span"><input type="checkbox" checked={form.embeddable} onChange={(event) => setForm((value) => ({ ...value, embeddable: event.target.checked }))} /><span>Allow attempting this site inside the platform (subject to browser and site restrictions)</span></label>
        </div>
        {feedback && <p className={feedback.includes('saved') ? 'notice notice-success' : 'notice notice-error'} role="status">{feedback}</p>}
        {save.error && <p className="notice notice-error" role="alert">{message(save.error)}</p>}
        <div className="button-row">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : editingId ? 'Save changes' : 'Add game'}</Button>
          {editingId && <Button type="button" variant="ghost" onClick={() => { setEditingId(''); setForm(emptyForm); setFeedback(''); }}>Cancel edit</Button>}
        </div>
      </form>
      {gamesQuery.isLoading && <p className="loading" role="status">Loading Learning Games…</p>}
      {gamesQuery.error && <p className="notice notice-error" role="alert">{message(gamesQuery.error)}</p>}
      {update.error && <p className="notice notice-error" role="alert">{message(update.error)}</p>}
      {reorder.error && <p className="notice notice-error" role="alert">{message(reorder.error)}</p>}
      {games.length === 0 && !gamesQuery.isLoading && <div className="card empty-state"><h2>No games yet</h2><p>Add a Learning Game to make it available in its authorized scope.</p></div>}
      <div className="learning-game-manager-list">{games.map((game, index) => <article className="card learning-game-manager-row" key={game.id}>
        <div><p className="eyebrow">{game.isActive ? 'ACTIVE' : 'DISABLED'} · {new URL(game.url).host}</p><h2>{game.title}</h2><p>{game.description}</p><p className="learning-game-tags">{game.skillTags.join(' · ')}</p><p className="muted">{game.courseCodes.length ? `Courses: ${game.courseCodes.join(', ')}` : 'All courses'} · {game.embeddable ? 'Embedding enabled' : 'Open as external link'}</p></div>
        <div className="learning-game-manager-actions">
          <Button type="button" variant="secondary" onClick={() => move(index, -1)} disabled={index === 0 || reorder.isPending} aria-label={`Move ${game.title} up`}>Move up</Button>
          <Button type="button" variant="secondary" onClick={() => move(index, 1)} disabled={index === games.length - 1 || reorder.isPending} aria-label={`Move ${game.title} down`}>Move down</Button>
          <Button type="button" variant="secondary" onClick={() => edit(game)}>Edit</Button>
          <Button type="button" variant="ghost" disabled={update.isPending} onClick={() => {
            if (window.confirm(`${game.isActive ? 'Disable' : 'Enable'} ${game.title}?`)) {
              update.mutate({ id: game.id, data: { isActive: !game.isActive } });
            }
          }}>{game.isActive ? 'Disable' : 'Enable'}</Button>
        </div>
      </article>)}</div>
    </section>
  </div>;
}
