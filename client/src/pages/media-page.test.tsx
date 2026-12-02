import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type CurrentUser } from '../auth/auth-context';
import { MediaPage } from './media-page';
import { api, refreshAfterUnauthorized } from '../lib/api';

vi.mock('../lib/api', () => ({
  api: vi.fn(),
  apiUrl: '/api',
  ensureFreshAccessToken: vi.fn().mockResolvedValue(true),
  expireSession: vi.fn(),
  refreshAfterUnauthorized: vi.fn().mockResolvedValue(true),
  SESSION_EXPIRED_EVENT: 'jll:session-expired',
  ApiError: class ApiError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  },
}));

const tutorUser: CurrentUser = {
  id: 'tutor-1',
  organizationId: 'org-1',
  email: 'tutor@example.test',
  name: 'Media Tutor',
  role: 'TUTOR',
  organization: { name: 'Academy', code: 'academy', isPlatformOwner: false },
};

const processingMedia = {
  id: 'media-1',
  title: 'Python introduction',
  description: 'A short course video',
  type: 'VIDEO',
  status: 'PROCESSING',
  visibility: 'DRAFT',
  durationSeconds: null,
  sizeBytes: 1024,
  courseId: 'course-1',
  topicId: null,
  streamKey: null,
  course: { id: 'course-1', title: 'Python', code: 'PY101' },
  topic: null,
  uploadedBy: { id: 'tutor-1', name: 'Media Tutor', role: 'TUTOR' },
  job: { status: 'PROCESSING', attempts: 1, progressPercent: 45, error: null },
};

function renderMediaPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ user: tutorUser, loading: false, logout: vi.fn() }}>
        <MemoryRouter initialEntries={['/tutor/media']}>
          <MediaPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('MediaPage', () => {
  it('renders the upload form, explicit dashboard back button, and processing progress', async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/media/courses') return { courses: [{ id: 'course-1', title: 'Python', code: 'PY101', topics: [{ id: 'topic-1', title: 'Basics', order: 1 }] }] };
      if (path === '/media/limits') return { limits: { maxVideoBytes: 500 * 1024 * 1024, maxAudioBytes: 100 * 1024 * 1024 } };
      if (path.startsWith('/media?')) return { media: [processingMedia], storage: null };
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderMediaPage();

    expect(await screen.findByRole('heading', { name: 'Upload Media' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toBeInTheDocument();
    expect(screen.getByLabelText('Media type')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'My Uploads' })).toBeInTheDocument();
    expect(await screen.findByText('PROCESSING · 45%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Processing Python introduction' })).toHaveValue(45);
    expect(screen.getAllByText('PY101 — Python')).not.toHaveLength(0);
  });

  it('shows the selected file and permits switching the picker to audio', async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/media/courses') return { courses: [{ id: 'course-1', title: 'Python', code: 'PY101', topics: [{ id: 'topic-1', title: 'Basics', order: 1 }] }] };
      if (path === '/media/limits') return { limits: { maxVideoBytes: 500 * 1024 * 1024, maxAudioBytes: 100 * 1024 * 1024 } };
      if (path.startsWith('/media?')) return { media: [], storage: null };
      throw new Error(`Unexpected API request: ${path}`);
    });
    renderMediaPage();
    const typeSelect = await screen.findByLabelText('Media type');
    fireEvent.change(typeSelect, { target: { value: 'AUDIO' } });
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Audio lesson' } });
    fireEvent.change(screen.getAllByLabelText('Course')[0], { target: { value: 'course-1' } });
    const file = new File([new Uint8Array(1024)], 'lesson.mp3', { type: 'audio/mpeg' });
    fireEvent.change(screen.getByLabelText('Choose a media file'), { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText('lesson.mp3')).toBeInTheDocument());
    expect(screen.getByText('1 KB · audio/mpeg')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload & Publish' })).toBeEnabled();
  });

  it('accepts audio files with an empty MIME type and rejects non-audio files', async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/media/courses') return { courses: [{ id: 'course-1', title: 'Python', code: 'PY101', topics: [] }] };
      if (path === '/media/limits') return { limits: { maxVideoBytes: 500 * 1024 * 1024, maxAudioBytes: 100 * 1024 * 1024 } };
      if (path.startsWith('/media?')) return { media: [], storage: null };
      throw new Error(`Unexpected API request: ${path}`);
    });
    renderMediaPage();

    fireEvent.change(await screen.findByLabelText('Media type'), { target: { value: 'AUDIO' } });
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Audio lesson' } });
    fireEvent.change(screen.getAllByLabelText('Course')[0], { target: { value: 'course-1' } });
    const picker = screen.getByLabelText('Choose a media file');
    expect(picker).toHaveAttribute('accept', 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.wma,.amr,.weba,.webm,.mp4a,.mpeg,.mpg,.mpga');

    fireEvent.change(picker, { target: { files: [new File([new Uint8Array(1024)], 'lesson.flac', { type: '' })] } });
    expect(await screen.findByText('1 KB · unknown MIME type')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload & Publish' })).toBeEnabled();

    fireEvent.change(picker, { target: { files: [new File([new Uint8Array(1024)], 'legacy.mpeg', { type: 'video/mpeg' })] } });
    expect(await screen.findByText('1 KB · video/mpeg')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload & Publish' })).toBeEnabled();

    fireEvent.change(picker, { target: { files: [new File(['%PDF'], 'document.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Please upload a valid audio file (MP3, WAV, M4A, AAC, OGG, FLAC, etc.)');
    expect(screen.getByRole('button', { name: 'Upload & Publish' })).toBeDisabled();
  });

  it('refreshes the session and retries a media upload after a 401', async () => {
    let uploadAttempts = 0;
    class FakeXhr {
      status = 0;
      responseText = '';
      upload = { onprogress: null as ((event: ProgressEvent) => void) | null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      send() {
        uploadAttempts += 1;
        this.status = uploadAttempts === 1 ? 401 : 202;
        queueMicrotask(() => this.onload?.());
      }
      abort() { this.onabort?.(); }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === '/media/courses') return { courses: [{ id: 'course-1', title: 'Python', code: 'PY101', topics: [] }] };
      if (path === '/media/limits') return { limits: { maxVideoBytes: 500 * 1024 * 1024, maxAudioBytes: 100 * 1024 * 1024 } };
      if (path.startsWith('/media?')) return { media: [], storage: null };
      if (path === '/media' && init?.method === 'POST') return { media: { ...processingMedia, id: 'new-media', status: 'UPLOADING' } };
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderMediaPage();
    fireEvent.change(await screen.findByLabelText('Media type'), { target: { value: 'AUDIO' } });
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Audio lesson' } });
    fireEvent.change(screen.getAllByLabelText('Course')[0], { target: { value: 'course-1' } });
    fireEvent.change(screen.getByLabelText('Choose a media file'), {
      target: { files: [new File([new Uint8Array(1024)], 'lesson.mp3', { type: 'audio/mpeg' })] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Upload & Publish' }));

    expect(await screen.findByText('Upload complete. Media is processing.')).toBeInTheDocument();
    expect(uploadAttempts).toBe(2);
    expect(refreshAfterUnauthorized).toHaveBeenCalledOnce();
  });

  it('renders the embedded YouTube-link form without nesting content in an input', async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/media/courses') return { courses: [{ id: 'course-1', title: 'Python', code: 'PY101', topics: [] }] };
      if (path === '/media/limits') return { limits: { maxVideoBytes: 500 * 1024 * 1024, maxAudioBytes: 100 * 1024 * 1024 } };
      if (path.startsWith('/media?')) return { media: [], storage: null };
      throw new Error(`Unexpected API request: ${path}`);
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={{ user: tutorUser, loading: false, logout: vi.fn() }}>
          <MemoryRouter initialEntries={['/tutor/courses/course-1?tab=youtube']}>
            <MediaPage embeddedCourseId="course-1" embeddedSource="YOUTUBE" />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    expect(await screen.findByLabelText('YouTube video URL')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save & Publish' })).toBeInTheDocument();
  });

  it.each([
    { type: 'VIDEO', source: 'YOUTUBE', youtubeVideoId: 'youtube123', title: 'YouTube preview' },
    { type: 'VIDEO', source: 'UPLOAD', youtubeVideoId: null, title: 'Uploaded video preview' },
    { type: 'AUDIO', source: 'UPLOAD', youtubeVideoId: null, title: 'Audio preview' },
  ])('renders a compact $source $type preview without a cover placeholder', async (mediaFixture) => {
    const previewMedia = {
      ...processingMedia,
      ...mediaFixture,
      id: 'ready-media',
      status: 'READY',
      visibility: 'PUBLISHED',
      freePreview: false,
      mimeType: mediaFixture.type === 'AUDIO' ? 'audio/mpeg' : 'video/mp4',
      originalExtension: mediaFixture.type === 'AUDIO' ? '.mp3' : '.mp4',
      hasOriginalFile: true,
    };
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === '/media/courses') return { courses: [{ id: 'course-1', title: 'Python', code: 'PY101', topics: [] }] };
      if (path === '/media/limits') return { limits: { maxVideoBytes: 500 * 1024 * 1024, maxAudioBytes: 100 * 1024 * 1024 } };
      if (path.startsWith('/media?')) return { media: [previewMedia], storage: null };
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderMediaPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(mediaFixture.title);

    if (mediaFixture.source === 'YOUTUBE') {
      const frame = dialog.querySelector('iframe');
      expect(frame).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/youtube123');
      expect(frame).toHaveAttribute('loading', 'lazy');
      expect(dialog.querySelector('.media-player-wrap')).toHaveClass('youtube-player-wrap');
    } else if (mediaFixture.type === 'AUDIO') {
      expect(dialog.querySelector('.media-audio-card audio')).toHaveAttribute('controls');
      expect(dialog.querySelector('.media-audio-download')).toHaveAttribute('href', '/api/media/ready-media/stream/audio.m4a');
      expect(dialog).not.toHaveTextContent('AUDIO');
    } else {
      expect(dialog.querySelector('.video-player-wrap video')).toHaveAttribute('controls');
      expect(dialog.querySelector('video')).not.toHaveAttribute('poster');
    }
  });
});
