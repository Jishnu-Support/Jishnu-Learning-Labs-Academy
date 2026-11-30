import { useEffect, useState } from 'react';
import { ExternalLink, Gamepad2, Play } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { PageHeader } from './page-header';
import { PortalSidebar } from './portal-sidebar';
import { Button } from './ui/button';

type TutorGame = {
  id: string;
  title: string;
  url: string;
  description: string | null;
  status: 'DRAFT' | 'PUBLISHED';
  course: { id: string; title: string; code: string };
  tutor: { id: string; name: string };
};

function tutorGameError(error: unknown) {
  return error instanceof ApiError ? error.message : 'Games from your Tutor could not be loaded.';
}

export function TutorGamesPanel() {
  const gamesQuery = useQuery({
    queryKey: ['student-tutor-games'],
    queryFn: () => api<{ games: TutorGame[] }>('/tutors/student-games'),
  });
  const games = gamesQuery.data?.games ?? [];
  return <section className="learning-game-section tutor-games-section" aria-labelledby="tutor-games-heading">
    <h2 id="tutor-games-heading">Games from your Tutor</h2>
    <p className="notice notice-info learning-games-safety-note">This is an external website. Do not enter personal details.</p>
    {gamesQuery.isLoading && <p className="loading" role="status">Loading games from your Tutor…</p>}
    {gamesQuery.error && <p className="notice notice-error" role="alert">{tutorGameError(gamesQuery.error)}</p>}
    {!gamesQuery.isLoading && !gamesQuery.error && games.length === 0 && <p className="empty-state">No games from your tutor yet</p>}
    <div className="learning-game-grid">
      {games.map((game) => <article className="card learning-game-card" key={game.id}>
        <div className="learning-game-card-icon"><Gamepad2 size={24} aria-hidden="true" /></div>
        <div className="learning-game-card-content">
          <div className="learning-game-title-row"><h3>{game.title}</h3></div>
          <p className="muted">{game.course.code} · {game.course.title}</p>
          {game.description && <p>{game.description}</p>}
          <p className="muted">Tutor: {game.tutor.name}</p>
          <div className="learning-game-actions">
            <Link className="button button-primary" to={`/student/tutor-games/${encodeURIComponent(game.id)}`}>
              <Play size={15} aria-hidden="true" /> Play
            </Link>
            <a className="button button-ghost" href={game.url} target="_blank" rel="noopener noreferrer">
              Open in new tab <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </article>)}
    </div>
  </section>;
}

export function StudentTutorGamePage() {
  const { gameId = '' } = useParams();
  const gameQuery = useQuery({
    queryKey: ['student-tutor-game', gameId],
    queryFn: () => api<{ game: TutorGame }>(`/tutors/student-games/${encodeURIComponent(gameId)}`),
    enabled: Boolean(gameId),
  });
  const game = gameQuery.data?.game;
  const [frameState, setFrameState] = useState<'loading' | 'loaded' | 'blocked'>('loading');
  const [frameKey, setFrameKey] = useState(0);
  useEffect(() => {
    if (!game) return;
    const gameUrl = new URL(game.url);
    if (gameUrl.protocol !== 'http:' && gameUrl.protocol !== 'https:') return;
    const policy = [`'self'`, 'https://www.youtube-nocookie.com', 'https://meet.google.com', gameUrl.origin].join(' ');
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = `frame-src ${policy}`;
    meta.dataset.tutorGameCsp = 'true';
    document.head.append(meta);
    return () => meta.remove();
  }, [game]);
  useEffect(() => {
    setFrameState('loading');
    setFrameKey(0);
  }, [gameId]);
  useEffect(() => {
    if (frameState !== 'loading' || !game) return;
    const timer = window.setTimeout(() => setFrameState('blocked'), 15_000);
    return () => window.clearTimeout(timer);
  }, [frameState, game, gameId]);
  return <div className="portal-layout">
    <PortalSidebar role="STUDENT" />
    <section className="portal-content">
      <PageHeader title={game?.title ?? 'Play Tutor Game'} backTo="/student/knowledge" breadcrumbs={['Track My Knowledge', 'Games from your Tutor']} />
      {gameQuery.isLoading && <p className="loading" role="status">Loading game…</p>}
      {gameQuery.error && <p className="notice notice-error" role="alert">{tutorGameError(gameQuery.error)}</p>}
      {game && <section className="card learning-game-player">
        <div className="learning-game-player-heading"><h2>{game.title}</h2><p className="muted">{game.course.title} · Tutor: {game.tutor.name}</p></div>
        {frameState === 'loading' && <p className="loading" role="status">Loading game…</p>}
        {frameState === 'blocked' && <p className="notice notice-warning" role="alert">This game could not be displayed inside the platform. Open it in a new tab instead.</p>}
        <iframe
          className="learning-game-frame"
          key={frameKey}
          title={game.title}
          src={game.url}
          sandbox="allow-scripts allow-forms allow-popups"
          referrerPolicy="no-referrer"
          onLoad={() => setFrameState('loaded')}
          onError={() => setFrameState('blocked')}
        />
        <div className="button-row">
          <a className="button button-secondary" href={game.url} target="_blank" rel="noopener noreferrer">
            Open in new tab <ExternalLink size={14} aria-hidden="true" />
          </a>
          <Button type="button" variant="ghost" onClick={() => { setFrameKey((value) => value + 1); setFrameState('loading'); }}>Retry embed</Button>
        </div>
      </section>}
    </section>
  </div>;
}
