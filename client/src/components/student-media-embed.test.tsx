import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentMediaEmbed, type StudentPlayableMedia } from './student-media-embed';

vi.mock('../auth/auth-context', () => ({
  useAuth: () => ({ user: { name: 'Demo Student', studentId: 'STU-1' } }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mediaVariants: Array<Pick<StudentPlayableMedia, 'type' | 'source' | 'youtubeVideoId'>> = [
  { type: 'VIDEO', source: 'YOUTUBE', youtubeVideoId: 'youtube123' },
  { type: 'VIDEO', source: 'UPLOAD', youtubeVideoId: null },
  { type: 'AUDIO', source: 'UPLOAD', youtubeVideoId: null },
];

describe('StudentMediaEmbed layout', () => {
  it.each(mediaVariants)('renders $source $type without a large cover placeholder', ({ type, source, youtubeVideoId }) => {
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    const media: StudentPlayableMedia = {
      id: `${source}-${type}`,
      title: 'Sample lesson',
      type,
      source,
      youtubeVideoId,
      mimeType: type === 'AUDIO' ? 'audio/mpeg' : 'video/mp4',
      originalExtension: type === 'AUDIO' ? '.mp3' : '.mp4',
      durationSeconds: null,
      thumbnailUrl: null,
      watchProgress: null,
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <StudentMediaEmbed media={media} />
      </QueryClientProvider>,
    );

    if (source === 'YOUTUBE') {
      expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/youtube123');
      expect(container.querySelector('iframe')).toHaveAttribute('loading', 'lazy');
      expect(container.querySelector('.media-watermark')).not.toBeInTheDocument();
    } else if (type === 'AUDIO') {
      expect(container.querySelector('.media-audio-card audio')).toHaveAttribute('controls');
      expect(container.querySelector('.media-audio-heading')).toHaveTextContent('Sample lesson');
      expect(container).not.toHaveTextContent('AUDIO');
    } else {
      expect(container.querySelector('.video-player-wrap video')).toHaveAttribute('controls');
      expect(container.querySelector('video')).not.toHaveAttribute('poster');
      expect(container.querySelector('.media-watermark')).toBeInTheDocument();
    }
  });
});
