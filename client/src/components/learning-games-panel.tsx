import { useEffect, useState } from 'react';
import { CheckCircle2, Code2, ExternalLink, Gamepad2, Grid2X2, Palette, Play } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Button } from './ui/button';
import { TutorGamesPanel } from './tutor-games';

type LearningGame = {
  id: string;
  title: string;
  description: string;
  url: string;
  skillTags: string[];
  courseCodes: string[];
  icon: string;
  embeddable: boolean;
  recommended: boolean;
  openedAt: string | null;
  completedAt: string | null;
};
type GamesResponse = { games: LearningGame[]; frameSrc: string[] };

const icons: Record<string, LucideIcon> = { Gamepad2, Grid2X2, Code2, Palette };

function LearningGameCard({
  game,
  open,
  complete,
  isOpening,
  isCompleting,
}: {
  game: LearningGame;
  open: (game: LearningGame) => void;
  complete: (game: LearningGame) => void;
  isOpening: boolean;
  isCompleting: boolean;
}) {
  const Icon = icons[game.icon] ?? Gamepad2;
  return <article className="card learning-game-card">
    <div className="learning-game-card-icon"><Icon size={24} aria-hidden="true" /></div>
    <div className="learning-game-card-content">
      <div className="learning-game-title-row">
        <h3>{game.title}</h3>
        {game.completedAt
          ? <span className="learning-game-status completed"><CheckCircle2 size={14} aria-hidden="true" />Completed</span>
          : game.openedAt ? <span className="learning-game-status">Played</span> : null}
      </div>
      <p>{game.description}</p>
      <div className="learning-game-tags">{game.skillTags.map((tag) => <span className="learning-game-tag" key={tag}>{tag}</span>)}</div>
      <div className="learning-game-actions">
        <Button type="button" variant="secondary" disabled={isOpening} onClick={() => open(game)}>
          <Play size={15} aria-hidden="true" /> {isOpening ? 'Opening…' : game.embeddable ? 'Play here' : 'Try playing here'}
        </Button>
        <a className="button button-ghost" href={game.url} target="_blank" rel="noopener noreferrer">
          Open in new tab <ExternalLink size={14} aria-hidden="true" />
        </a>
        {!game.completedAt && <Button type="button" disabled={isCompleting} onClick={() => complete(game)}>
          {isCompleting ? 'Saving…' : 'Mark as completed'}
        </Button>}
      </div>
    </div>
  </article>;
}

export function LearningGamesPanel() {
  const client = useQueryClient();
  const gamesQuery = useQuery({
    queryKey: ['student-learning-games'],
    queryFn: () => api<GamesResponse>('/portal/student/games'),
  });
  const [selectedGame, setSelectedGame] = useState<LearningGame | null>(null);
  const [frameState, setFrameState] = useState<'loading' | 'loaded' | 'blocked'>('loading');
  const openGame = useMutation({
    mutationFn: (id: string) => api<{ openedAt: string; completedAt: string | null }>(`/portal/student/games/${encodeURIComponent(id)}/open`, { method: 'POST' }),
    onSuccess: async (_result, id) => {
      await client.invalidateQueries({ queryKey: ['student-learning-games'] });
      setSelectedGame(gamesQuery.data?.games.find((game) => game.id === id) ?? null);
      setFrameState('loading');
    },
  });
  const completeGame = useMutation({
    mutationFn: (id: string) => api(`/portal/student/games/${encodeURIComponent(id)}/complete`, { method: 'POST' }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['student-learning-games'] }); },
  });
  const framePolicy = [`'self'`, 'https://meet.google.com', 'https://www.youtube-nocookie.com', ...(gamesQuery.data?.frameSrc ?? [])].join(' ');
  useEffect(() => {
    if (!gamesQuery.data) return;
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = `frame-src ${framePolicy}`;
    meta.dataset.learningGamesCsp = 'true';
    document.head.append(meta);
    return () => meta.remove();
  }, [framePolicy, gamesQuery.data]);
  useEffect(() => {
    if (frameState !== 'loading' || !selectedGame) return;
    const timeout = window.setTimeout(() => setFrameState('blocked'), 15_000);
    return () => window.clearTimeout(timeout);
  }, [frameState, selectedGame]);

  const games = gamesQuery.data?.games ?? [];
  const recommendedGames = games.filter((game) => game.recommended);
  const complete = (game: LearningGame) => completeGame.mutate(game.id);
  const open = (game: LearningGame) => openGame.mutate(game.id);
  const showError = openGame.error || completeGame.error || gamesQuery.error;

  return <section className="learning-games-panel" aria-label="Learning Games">
    <p className="notice notice-info learning-games-safety-note">This is an external website. Do not enter personal details.</p>
    {showError && <p className="notice notice-error" role="alert">{showError instanceof Error ? showError.message : 'Learning Games are temporarily unavailable.'}</p>}
    {gamesQuery.isLoading && <p className="loading" role="status">Loading Learning Games…</p>}
    {selectedGame ? <section className="card learning-game-player">
      <div className="learning-game-player-heading">
        <Button type="button" variant="secondary" onClick={() => { setSelectedGame(null); setFrameState('loading'); }}>Back to games</Button>
        <h2>{selectedGame.title}</h2>
      </div>
      {frameState === 'loading' && <p className="loading" role="status">Loading game…</p>}
      {frameState === 'blocked' && <p className="notice notice-warning" role="alert">This site does not allow playing inside our platform. Open it in a new tab.</p>}
      <iframe
        className="learning-game-frame"
        title={selectedGame.title}
        src={selectedGame.url}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        referrerPolicy="no-referrer"
        onLoad={() => { if (selectedGame.embeddable) setFrameState('loaded'); }}
        onError={() => setFrameState('blocked')}
      />
      <div className="button-row">
        <a className="button button-secondary" href={selectedGame.url} target="_blank" rel="noopener noreferrer">
          Open in new tab <ExternalLink size={14} aria-hidden="true" />
        </a>
        {!selectedGame.completedAt && <Button type="button" onClick={() => complete(selectedGame)}>Mark as completed</Button>}
      </div>
    </section> : <>
      {recommendedGames.length > 0 && <section className="learning-game-section">
        <h2>Recommended for your courses</h2>
        <div className="learning-game-grid">{recommendedGames.map((game) => <LearningGameCard key={game.id} game={game} open={open} complete={complete} isOpening={openGame.isPending && openGame.variables === game.id} isCompleting={completeGame.isPending && completeGame.variables === game.id} />)}</div>
      </section>}
      <section className="learning-game-section">
        <h2>All games</h2>
        {!gamesQuery.isLoading && games.length === 0 && <p className="empty-state">No Learning Games are available right now.</p>}
        <div className="learning-game-grid">{games.map((game) => <LearningGameCard key={game.id} game={game} open={open} complete={complete} isOpening={openGame.isPending && openGame.variables === game.id} isCompleting={completeGame.isPending && completeGame.variables === game.id} />)}</div>
      </section>
    </>}
    <TutorGamesPanel />
  </section>;
}
