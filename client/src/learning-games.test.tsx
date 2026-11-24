import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AuthContext } from './auth/auth-context';
import { App } from './app';
import { LearningGamesPanel } from './components/learning-games-panel';

const game = {
  id: 'global-flexbox',
  title: 'Flexbox Froggy',
  description: 'Learn CSS flexbox.',
  url: 'https://flexboxfroggy.com/',
  skillTags: ['CSS', 'flexbox'],
  courseCodes: ['CSS101'],
  icon: 'Gamepad2',
  embeddable: true,
  recommended: true,
  openedAt: null,
  completedAt: null,
};

vi.mock('./lib/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  },
  api: vi.fn(async (path: string) => {
    if (path === '/portal/student/games') return { games: [game], frameSrc: ['https://flexboxfroggy.com'] };
    if (path.endsWith('/open')) return { openedAt: new Date().toISOString(), completedAt: null };
    if (path.endsWith('/complete')) return { completedAt: new Date().toISOString() };
    if (path === '/portal/student/knowledge') return { attempts: [], practice: [], ratings: [], media: { completed: 0, total: 0 } };
    return {};
  }),
}));

vi.mock('./components/brand-intro', () => ({
  BrandIntroGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('./components/notification-bell', () => ({ NotificationBell: () => null }));

function LocationResult() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}</output>;
}

function TestProviders({ children, role = 'STUDENT' }: { children: ReactNode; role?: 'STUDENT' | 'TUTOR' | 'ORG_ADMIN' | 'SUPER_ADMIN' }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>
    <AuthContext.Provider value={{
      user: {
        id: 'student-a',
        organizationId: role === 'SUPER_ADMIN' ? null : 'org-a',
        email: 'student@example.test',
        name: 'Student',
        role,
        status: 'APPROVED',
        organization: { name: 'Organization A', code: 'org-a', isPlatformOwner: false },
      },
      loading: false,
      logout: vi.fn(async () => undefined),
    }}>
      {children}
    </AuthContext.Provider>
  </QueryClientProvider>;
}

describe('Learning Games', () => {
  beforeEach(() => {
    document.querySelectorAll('meta[data-learning-games-csp]').forEach((meta) => meta.remove());
  });

  it('keeps Track My Knowledge on its own route with the active sidebar link and all tabs', async () => {
    const user = userEvent.setup();
    render(<TestProviders><MemoryRouter initialEntries={['/student/track-my-knowledge']}><App /><LocationResult /></MemoryRouter></TestProviders>);

    expect(await screen.findByRole('tab', { name: 'Learning Games' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Play and Practice' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'My Progress' })).toBeInTheDocument();
    const navigationLink = screen.getByRole('link', { name: 'Track My Knowledge' });
    expect(navigationLink).toHaveAttribute('aria-current', 'page');
    await user.click(navigationLink);
    expect(screen.getByTestId('location')).toHaveTextContent('/student/track-my-knowledge');
    expect(navigationLink).toHaveAttribute('aria-current', 'page');
  });

  it('shows only flagged hosts in the runtime CSP and preserves safe external-link attributes', async () => {
    render(<TestProviders><MemoryRouter><LearningGamesPanel /></MemoryRouter></TestProviders>);
    const externalLinks = await screen.findAllByRole('link', { name: /open in new tab/i });
    const externalLink = externalLinks[0];
    expect(externalLink).toHaveAttribute('target', '_blank');
    expect(externalLink).toHaveAttribute('rel', 'noopener noreferrer');
    await waitFor(() => {
      expect(document.querySelector('meta[data-learning-games-csp]')).not.toBeNull();
    });
    const policy = document.querySelector('meta[data-learning-games-csp]')?.getAttribute('content') ?? '';
    expect(policy).toContain('https://flexboxfroggy.com');
    expect(policy).not.toContain('https://example.test');
  });

  it('shows an in-page fallback when a flagged game iframe fails', async () => {
    render(<TestProviders><MemoryRouter><LearningGamesPanel /></MemoryRouter></TestProviders>);
    const playButton = (await screen.findAllByRole('button', { name: 'Play here' }))[0];
    await userEvent.click(playButton);
    await new Promise((resolve) => window.setTimeout(resolve, 15_100));
    const frame = screen.getByTitle('Flexbox Froggy');
    expect(screen.getByRole('alert')).toHaveTextContent('This site does not allow playing inside our platform.');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups');
  }, 20_000);

  it.each([
    ['ORG_ADMIN', '/org-admin/learning/games'],
    ['TUTOR', '/tutor/learning/games'],
    ['SUPER_ADMIN', '/super-admin/learning/games'],
  ] as const)('routes %s to the scoped Learning Games manager', async (role, route) => {
    render(<TestProviders role={role}><MemoryRouter initialEntries={[route]}><App /></MemoryRouter></TestProviders>);
    expect(await screen.findByRole('heading', { name: 'Learning Games' })).toBeInTheDocument();
    expect(await screen.findByText('No games yet')).toBeInTheDocument();
  });
});
