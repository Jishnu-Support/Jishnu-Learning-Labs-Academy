import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotesPage } from './notes-page';

const mockUseAuth = vi.fn();
const mockApi = vi.fn();
const mockApiBlob = vi.fn();

vi.mock('../auth/auth-context', () => ({ useAuth: () => mockUseAuth() }));
vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>();
  return {
    ...actual,
    api: (...args: unknown[]) => mockApi(...args),
    apiBlob: (...args: unknown[]) => mockApiBlob(...args),
  };
});
vi.mock('../components/portal-sidebar', () => ({ PortalSidebar: () => null }));
vi.mock('../components/protected-pdf-viewer', () => ({
  ProtectedPdfViewer: ({ obscured }: { obscured?: boolean }) => (
    obscured
      ? <div className="secure-document-obscured" role="status">Study material hidden while this window is inactive or capture is attempted.</div>
      : <div>PDF Pages</div>
  ),
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('NotesPage study material protections', () => {
  it('hides download buttons and applies watermark and screenshot/print deterrents for non-student roles too', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    mockUseAuth.mockReturnValue({
      user: { id: 'tutor-1', name: 'Tutor One', email: 'tutor@example.com', role: 'TUTOR' },
    });

    const notePayload = {
      id: 'note-1',
      title: 'Protected Book',
      subject: 'Physics',
      description: 'Chapter 1 content',
      originalName: 'book.pdf',
      published: true,
      freePreview: false,
      course: { id: 'course-1', title: 'Physics 101', code: 'PHY-101' },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      author: { id: 'tutor-1', name: 'Tutor One', role: 'TUTOR' },
    };

    mockApi.mockResolvedValue({ notes: [notePayload] });
    const jsonBlob = {
      type: 'application/json',
      text: () => Promise.resolve(JSON.stringify({ data: { note: notePayload } })),
    } as unknown as Blob;
    mockApiBlob.mockResolvedValue(jsonBlob);

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <NotesPage embeddedCourseId="course-1" />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Protected Book')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View' }));

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('Chapter 1 content')).toBeInTheDocument());
    expect(within(dialog).getAllByText('Tutor One · tutor@example.com').length).toBeGreaterThan(0);

    fireEvent.keyDown(window, { key: 'PrintScreen', code: 'PrintScreen' });
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Study material hidden while this window is inactive or capture is attempted.');
    expect(within(dialog).queryByText('Chapter 1 content')).not.toBeInTheDocument();

    fireEvent(window, new Event('focus'));
    expect(await within(dialog).findByText('Chapter 1 content')).toBeInTheDocument();
  });
});
