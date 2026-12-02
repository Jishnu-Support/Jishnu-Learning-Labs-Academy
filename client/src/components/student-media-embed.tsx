import Hls from 'hls.js';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Music2 } from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { api, apiUrl } from '../lib/api';

export type StudentPlayableMedia = {
  id: string;
  title: string;
  type: 'VIDEO' | 'AUDIO';
  source: 'UPLOAD' | 'YOUTUBE';
  youtubeVideoId: string | null;
  mimeType: string | null;
  originalExtension: string | null;
  originalAudioFallback?: boolean;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  course?: { id: string };
  watchProgress: { lastPositionSeconds: number; watchedSeconds: number; completed: boolean } | null;
};

function preventContextMenu(event: Event) {
  event.preventDefault();
}

export function StudentMediaEmbed({ media }: { media: StudentPlayableMedia }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const watermark = `${user?.name ?? 'Student'} · ${user?.studentId ?? 'ID'}`;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSavedPosition = useRef(0);
  const [useProgressive, setUseProgressive] = useState(false);
  const [playbackError, setPlaybackError] = useState('');
  const streamUrl = `${apiUrl}/student/media/${media.id}/stream/${media.type === 'VIDEO' ? 'master.m3u8' : 'audio.m4a'}`;
  const progressiveUrl = `${apiUrl}/student/media/${media.id}/progressive`;

  useEffect(() => {
    setUseProgressive(false);
    setPlaybackError('');
    lastSavedPosition.current = 0;
  }, [media.id]);

  useEffect(() => {
    const element = media.type === 'VIDEO' ? videoRef.current : audioRef.current;
    if (!element || media.source !== 'UPLOAD') return;

    const resume = () => {
      if (media.watchProgress?.lastPositionSeconds) element.currentTime = media.watchProgress.lastPositionSeconds;
    };
    element.addEventListener('loadedmetadata', resume);
    element.addEventListener('contextmenu', preventContextMenu);
    resume();
    return () => {
      element.removeEventListener('loadedmetadata', resume);
      element.removeEventListener('contextmenu', preventContextMenu);
    };
  }, [media.id, media.source, media.type, media.watchProgress?.lastPositionSeconds]);

  useEffect(() => {
    if (media.type === 'AUDIO' && media.source === 'UPLOAD') audioRef.current?.load();
  }, [media.id, media.source, media.type, streamUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || media.type !== 'VIDEO' || media.source !== 'UPLOAD') return;

    const triggerFallback = () => {
      if (useProgressive) setPlaybackError('This video could not be played. Try again later or contact your organization.');
      else setUseProgressive(true);
    };
    if (useProgressive) {
      video.src = progressiveUrl;
      video.addEventListener('error', triggerFallback);
      return () => {
        video.removeEventListener('error', triggerFallback);
        video.removeAttribute('src');
        video.load();
      };
    }

    video.addEventListener('error', triggerFallback);
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = streamUrl;
    } else if (Hls.isSupported()) {
      const hls = new Hls({ xhrSetup: (xhr) => { xhr.withCredentials = true; } });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) triggerFallback();
      });
      hls.loadSource(streamUrl);
      hls.attachMedia(video);
      return () => {
        video.removeEventListener('error', triggerFallback);
        hls.destroy();
      };
    } else {
      triggerFallback();
    }
    return () => {
      video.removeEventListener('error', triggerFallback);
      video.removeAttribute('src');
      video.load();
    };
  }, [media.id, media.source, media.type, progressiveUrl, streamUrl, useProgressive]);

  useEffect(() => {
    const element = media.type === 'VIDEO' ? videoRef.current : audioRef.current;
    if (!element || media.source !== 'UPLOAD') return;
    const recordProgress = () => {
      const positionSeconds = Number.isFinite(element.currentTime) ? element.currentTime : 0;
      if (Math.abs(positionSeconds - lastSavedPosition.current) < 5) return;
      lastSavedPosition.current = positionSeconds;
      const duration = media.durationSeconds ?? element.duration;
      const completed = Number.isFinite(duration) && duration > 0 && positionSeconds >= duration * 0.9;
      void api(`/student/media/${media.id}/progress`, {
        method: 'POST',
        body: JSON.stringify({
          positionSeconds,
          watchedSeconds: Math.max(positionSeconds, media.watchProgress?.watchedSeconds ?? 0),
          completed,
        }),
      }).then(async () => {
        if (!completed) return;
        await queryClient.invalidateQueries({ queryKey: ['student-certificates'] });
        await queryClient.invalidateQueries({ queryKey: ['student-courses-enrolled'] });
        if (media.course?.id) {
          await queryClient.invalidateQueries({ queryKey: ['student-course', media.course.id] });
          await queryClient.invalidateQueries({ queryKey: ['student-course-media', media.course.id] });
        }
      }).catch(() => setPlaybackError('Playback progress could not be saved.'));
    };
    element.addEventListener('timeupdate', recordProgress);
    return () => element.removeEventListener('timeupdate', recordProgress);
  }, [media.course?.id, media.durationSeconds, media.id, media.source, media.type, media.watchProgress?.watchedSeconds, queryClient]);

  if (media.source === 'YOUTUBE' && media.youtubeVideoId) {
    return <div className="media-player-wrap youtube-player-wrap" onContextMenu={(event) => event.preventDefault()}>
      <iframe
        className="media-player"
        src={`https://www.youtube-nocookie.com/embed/${media.youtubeVideoId}`}
        title={media.title}
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>;
  }

  if (media.type === 'AUDIO') {
    return <>
      <div className="media-audio-card" onContextMenu={(event) => event.preventDefault()}>
        <div className="media-audio-heading"><Music2 size={20} aria-hidden="true" /><strong>{media.title}</strong>
          <a className="media-audio-download" href={streamUrl} download={`${media.title}${media.originalAudioFallback ? media.originalExtension ?? '.audio' : '.m4a'}`}>Download audio</a>
        </div>
        <audio ref={audioRef} controls preload="metadata" className="audio-player" onContextMenu={(event) => event.preventDefault()}>
          <source src={streamUrl} type={media.mimeType ?? 'audio/mp4'} />
          Your browser cannot play this audio format.
        </audio>
      </div>
      {playbackError && <p role="alert" className="notice notice-error">{playbackError}</p>}
    </>;
  }

  return <>
    <div className="media-player-wrap video-player-wrap" onContextMenu={(event) => event.preventDefault()}>
      <video ref={videoRef} controls preload="metadata" playsInline className="media-player" onContextMenu={(event) => event.preventDefault()} />
      {media.type === 'VIDEO' && <div className="media-watermark" aria-hidden="true">{watermark}</div>}
    </div>
    {playbackError && <p role="alert" className="notice notice-error">{playbackError}</p>}
  </>;
}
