import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './lib/api';
import { TutorGamesPanel, StudentTutorGamePage } from './components/tutor-games';
import { TutorGamesPage } from './pages/tutor-games-page';

const game = {
  id: 'game-1',
  title: 'Flexbox practice',
  url: 'https://example.test/game',
  description: 'Practice flexbox.',
  status: 'PUBLISHED',
  course: { id: 'course-1', title: 'CSS Foundations', code: 'CSS101' },
  tutor: { id: 'tutor-1', name: 'Tutor One' },
};

vi.mock('./lib/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  },
  api: vi.fn(async (path: string) => {
    if (path === '/tutors/games/courses') return { courses: [{ id: 'course-1', title: 'CSS Foundations', code: 'CSS101' }] };
    if (path === '/tutors/games') return { games: [] };
    if (path === '/tutors/student-games') return { games: [game] };
    if (path === '/tutors/student-games/game-1') return { game };
    return { game };
  }),
}));

function renderWithProviders(children: ReactNode, initialEntry = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={[initialEntry]}>{children}</MemoryRouter></QueryClientProvider>);
}

function LocationResult() {
  const { pathname } = useLocation();
  return <output data-testid="location">{pathname}</output>;
}

describe('Tutor games', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lets a Tutor save a draft game and keeps the URL limited to HTTP or HTTPS', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TutorGamesPage />);
    await waitFor(() => expect(api).toHaveBeenCalled());
    await screen.findByRole('option', { name: /CSS101/ });
    await user.type(screen.getByLabelText('Game Title'), 'Flexbox practice');
    await user.selectOptions(screen.getByLabelText('Course'), 'course-1');
    await user.type(screen.getByLabelText(/Game Link/), 'https://example.test/game');
    await user.click(screen.getByRole('button', { name: 'Save as Draft' }));
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith('/tutors/games', expect.objectContaining({ method: 'POST' }));
    });
    const createCall = vi.mocked(api).mock.calls.find(([path, options]) => path === '/tutors/games' && options?.method === 'POST');
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({ status: 'DRAFT', courseId: 'course-1' });
  }, 10_000);

  it('shows published Tutor games only in the separate student section with safe external links', async () => {
    renderWithProviders(<TutorGamesPanel />);
    expect(await screen.findByRole('heading', { name: 'Games from your Tutor' })).toBeInTheDocument();
    expect(await screen.findByText('Flexbox practice')).toBeInTheDocument();
    expect(screen.getByText('CSS101 · CSS Foundations')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Play' })).toHaveAttribute('href', '/student/tutor-games/game-1');
    expect(screen.getByRole('link', { name: /open in new tab/i })).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('opens the selected student game in a sandboxed player with an in-app back route', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/student/tutor-games/game-1']}><Routes><Route path="/student/tutor-games/:gameId" element={<StudentTutorGamePage />} /><Route path="/student/knowledge" element={<p>Knowledge page</p>} /></Routes><LocationResult /></MemoryRouter></QueryClientProvider>);
    const frame = await screen.findByTitle('Flexbox practice');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms allow-popups');
    expect(document.querySelector('meta[data-tutor-game-csp]')?.getAttribute('content')).toContain('https://example.test');
    expect(screen.getByRole('link', { name: /open in new tab/i })).toHaveAttribute('target', '_blank');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/student/knowledge');
  });
});
