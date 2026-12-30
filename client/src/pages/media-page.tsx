import { isPlatformRole } from '../types';
import Hls from 'hls.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import { Music2 } from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { useSearchParams } from 'react-router-dom';
import { ConfirmDialog, Toast } from '../components/feedback';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { PortalSidebar } from '../components/portal-sidebar';
import { Button } from '../components/ui/button';
import { api, apiUrl, ApiError, ensureFreshAccessToken, expireSession, refreshAfterUnauthorized, SESSION_EXPIRED_EVENT } from '../lib/api';

type MediaType = 'VIDEO' | 'AUDIO';
type MediaStatus = 'UPLOADING' | 'AWAITING_FILE' | 'PROCESSING' | 'READY' | 'FAILED';
type MediaSource = 'UPLOAD' | 'YOUTUBE';
type Media = {
  id: string;
  title: string;
  description: string | null;
  type: MediaType;
  source: MediaSource;
  youtubeVideoId: string | null;
  mimeType: string | null;
  originalExtension: string | null;
  status: MediaStatus;
  visibility: 'DRAFT' | 'PUBLISHED';
  freePreview: boolean;
  durationSeconds: number | null;
  sizeBytes: number;
  courseId: string;
  topicId: string | null;
  hasOriginalFile?: boolean;
  originalAudioFallback?: boolean;
  course: { id: string; title: string; code: string };
  topic: { id: string; title: string } | null;
  uploadedBy: { id: string; name: string; role: string };
  job: { status: string; attempts: number; progressPercent: number; error: string | null } | null;
};
type Course = { id: string; title: string; code: string; topics: Array<{ id: string; title: string; order: number }> };
type MediaListResponse = {
  media: Media[];
  storage: { usedBytes: number; quotaBytes: number; quotaGigabytes: number } | null;
};
type UploadDraft = { title: string; description: string; courseId: string; topicId: string; type: MediaType; source: MediaSource; youtubeUrl: string; freePreview: boolean };
type PendingUpload = { id: string; file: File; progress: number };

const initialDraft: UploadDraft = { title: '', description: '', courseId: '', topicId: '', type: 'VIDEO', source: 'UPLOAD', youtubeUrl: '', freePreview: false };

function ControlField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function dashboardPath(role: string) {
  if (isPlatformRole(role)) return '/super-admin/organizations';
  if (role === 'ORG_ADMIN') return '/org-admin';
  if (role === 'TUTOR') return '/tutor';
  return '/org-admin';
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'Media request failed.';
}

function extensionFor(file: File) {
  return file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
}

const allowedAudioExtensions = new Set([
  '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.wma', '.amr', '.weba', '.webm', '.mp4a', '.mpeg', '.mpg', '.mpga',
]);
const invalidAudioMessage = 'Please upload a valid audio file (MP3, WAV, M4A, AAC, OGG, FLAC, etc.)';

function isValidAudioFile(file: File) {
  return file.type.toLowerCase().startsWith('audio/') || allowedAudioExtensions.has(extensionFor(file));
}

function youtubeVideoId(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    let id: string | null = null;
    if (url.hostname.toLowerCase() === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] ?? null;
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(url.hostname.toLowerCase())) {
      id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/(?:embed|shorts)\/([A-Za-z0-9_-]{11})\/?$/)?.[1] ?? null;
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function sendFile(
  mediaId: string,
  file: File,
  mediaBaseUrl: string,
  onProgress: (progress: number) => void,
  onRequest: (xhr: XMLHttpRequest) => void,
): Promise<void> {
  const sendAttempt = (attempt: number): Promise<void> => new Promise((resolvePromise, reject) => {
    const xhr = new XMLHttpRequest();
    onRequest(xhr);
    xhr.open('PUT', `${mediaBaseUrl}/${encodeURIComponent(mediaId)}/file`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Media-Extension', extensionFor(file));
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status === 202) {
        onProgress(100);
        resolvePromise();
        return;
      }
      if (xhr.status === 401 && attempt === 0) {
        void refreshAfterUnauthorized().then((refreshed) => {
          if (refreshed) sendAttempt(1).then(resolvePromise, reject);
          else reject(new ApiError('Your session expired. Sign in again to continue.', xhr.status));
        }, reject);
        return;
      }
      if (xhr.status === 401) expireSession();
      let message = 'Upload could not be completed.';
      try {
        message = JSON.parse(xhr.responseText).error?.message ?? message;
      } catch {
        message = 'Upload could not be completed.';
      }
      reject(new ApiError(message, xhr.status));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading. Retry when the connection is available.'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    xhr.send(file);
  });
  return ensureFreshAccessToken().then((fresh) => {
    if (!fresh) throw new ApiError('Your session expired. Sign in again to continue.', 401);
    return sendAttempt(0);
  });
}

function MediaPreview({ media, mediaBaseUrl }: { media: Media; mediaBaseUrl: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const source = `${mediaBaseUrl}/${encodeURIComponent(media.id)}/stream/${media.type === 'VIDEO' ? 'master.m3u8' : 'audio.m4a'}`;

  useEffect(() => {
    const video = videoRef.current;
    if (media.type !== 'VIDEO' || !video) return;
    let hls: Hls | undefined;
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = source;
    } else if (Hls.isSupported()) {
      hls = new Hls({ xhrSetup: (xhr) => { xhr.withCredentials = true; } });
      hls.loadSource(source);
      hls.attachMedia(video);
    }
    return () => {
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
    };
  }, [media.type, source]);

  if (media.source === 'YOUTUBE' && media.youtubeVideoId) {
    return <div className="media-player-wrap youtube-player-wrap">
      <iframe className="media-player" src={`https://www.youtube-nocookie.com/embed/${media.youtubeVideoId}`} title={media.title} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
    </div>;
  }
  if (media.type === 'AUDIO') {
    const extension = media.originalAudioFallback ? media.originalExtension ?? '.audio' : '.m4a';
    return <div className="media-audio-card">
      <div className="media-audio-heading"><Music2 size={20} aria-hidden="true" /><strong>{media.title}</strong>
        <a className="media-audio-download" href={source} download={`${media.title}${extension}`}>Download audio</a>
      </div>
      <audio controls preload="metadata">
        <source src={source} type={media.mimeType ?? 'audio/mp4'} />
        Your browser cannot preview this audio.
      </audio>
    </div>;
  }
  return <div className="media-player-wrap video-player-wrap">
    <video ref={videoRef} controls preload="metadata" />
  </div>;
}

export function MediaPage({
  embeddedCourseId,
  embeddedType,
  embeddedSource,
  apiPrefix = '',
}: {
  embeddedCourseId?: string;
  embeddedType?: MediaType;
  embeddedSource?: MediaSource;
  apiPrefix?: string;
} = {}) {
  const { user } = useAuth();
  const role = user?.role ?? 'TUTOR';
  const [searchParams] = useSearchParams();
  const mediaBase = `${apiPrefix}/media`;
  const mediaBaseUrl = `${apiUrl}${mediaBase}`;
  const isAdmin = role === 'ORG_ADMIN' || isPlatformRole(role);
  const queryClient = useQueryClient();
  const defaultDraft = () => ({
    ...initialDraft,
    courseId: embeddedCourseId ?? '',
    type: embeddedType ?? 'VIDEO' as MediaType,
    source: embeddedSource ?? 'UPLOAD' as MediaSource,
  });
  const [draft, setDraft] = useState<UploadDraft>(defaultDraft);
  const draftStorageKey = `jll-media-upload-draft:${apiPrefix}:${embeddedCourseId ?? ''}`;
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const retryUploadIdRef = useRef<string | null>(null);
  const [retryUploadId, setRetryUploadId] = useState<string | null>(null);
  const [failedUploadId, setFailedUploadId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [toast, setToast] = useState('');
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState(embeddedCourseId ?? searchParams.get('courseId') ?? '');
  const [typeFilter, setTypeFilter] = useState(embeddedType ?? '');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState<Media | null>(null);
  const [editDraft, setEditDraft] = useState({ title: '', description: '', courseId: '', topicId: '', freePreview: false });
  const [pendingDelete, setPendingDelete] = useState<Media | null>(null);
  const [preview, setPreview] = useState<Media | null>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(draftStorageKey);
      if (!saved) return;
      const parsed: unknown = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const value = parsed as Partial<UploadDraft>;
        if (
          typeof value.title === 'string' &&
          typeof value.description === 'string' &&
          typeof value.courseId === 'string' &&
          typeof value.topicId === 'string' &&
          (value.type === 'VIDEO' || value.type === 'AUDIO') &&
          (value.source === 'UPLOAD' || value.source === 'YOUTUBE') &&
          typeof value.youtubeUrl === 'string' &&
          typeof value.freePreview === 'boolean'
        ) {
          setDraft({
            title: value.title,
            description: value.description,
            courseId: value.courseId,
            topicId: value.topicId,
            type: value.type,
            source: value.source,
            youtubeUrl: value.youtubeUrl,
            freePreview: value.freePreview,
          });
          setRestoredDraft(true);
        }
      }
      sessionStorage.removeItem(draftStorageKey);
    } catch (error) {
      console.error('Unable to restore the media upload draft', error);
    }
  }, [draftStorageKey]);

  useEffect(() => {
    const saveDraftBeforeRedirect = () => {
      try {
        sessionStorage.setItem(draftStorageKey, JSON.stringify(draft));
      } catch (error) {
        console.error('Unable to preserve the media upload draft', error);
      }
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, saveDraftBeforeRedirect);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, saveDraftBeforeRedirect);
  }, [draft, draftStorageKey]);

  const courses = useQuery({
    queryKey: ['media-courses', role, apiPrefix],
    queryFn: () => api<{ courses: Course[] }>(`${mediaBase}/courses`),
  });
  const query = new URLSearchParams();
  if (search.trim()) query.set('search', search.trim());
  if (embeddedCourseId ?? courseFilter) query.set('courseId', embeddedCourseId ?? courseFilter);
  if (embeddedType ?? typeFilter) query.set('type', embeddedType ?? typeFilter);
  if (statusFilter) query.set('status', statusFilter);
  const list = useQuery({
    queryKey: ['media', role, apiPrefix, search, embeddedCourseId ?? courseFilter, embeddedType ?? typeFilter, embeddedSource, statusFilter],
    queryFn: () => api<MediaListResponse>(`${mediaBase}?${query.toString()}`),
    refetchInterval: (result) => result.state.data?.media.some((item) => item.status === 'PROCESSING' || item.status === 'UPLOADING') ? 2000 : false,
  });
  const configuredLimits = useQuery({
    queryKey: ['media-limits'],
    queryFn: () => api<{ limits: { maxVideoBytes: number; maxAudioBytes: number } }>(`${mediaBase}/limits`),
  });
  const storageUsage = useQuery({
    queryKey: ['media-storage', role],
    queryFn: () => api<{ storage: { usedBytes: number; quotaBytes: number; maxVideoBytes: number; maxAudioBytes: number } }>(`${mediaBase}/storage`),
    enabled: isAdmin,
  });

  const updateMutation = useMutation({
    mutationFn: (input: { id: string; data: typeof editDraft }) => api<{ media: Media }>(`${mediaBase}/${input.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ ...input.data, topicId: input.data.topicId || null }),
    }),
    onSuccess: async () => {
      setEditing(null);
      setToast('Media details updated.');
      await queryClient.invalidateQueries({ queryKey: ['media'] });
    },
    onError: (error) => setErrorMessage(errorText(error)),
  });
  const visibilityMutation = useMutation({
    mutationFn: ({ id, publish }: { id: string; publish: boolean }) => api<{ media: Media }>(`${mediaBase}/${id}/${publish ? 'publish' : 'unpublish'}`, { method: 'POST' }),
    onSuccess: async (_result, variables) => {
      setToast(variables.publish ? 'Media published to the course.' : 'Media unpublished.');
      await queryClient.invalidateQueries({ queryKey: ['media'] });
    },
    onError: (error) => setErrorMessage(errorText(error)),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api<void>(`${mediaBase}/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setPendingDelete(null);
      setToast('Media deleted.');
      await queryClient.invalidateQueries({ queryKey: ['media'] });
      await queryClient.invalidateQueries({ queryKey: ['media-storage'] });
    },
    onError: (error) => setErrorMessage(errorText(error)),
  });
  const retryMutation = useMutation({
    mutationFn: (id: string) => api(`${mediaBase}/${id}/retry`, { method: 'POST' }),
    onSuccess: async () => {
      setToast('Processing has been queued again.');
      await queryClient.invalidateQueries({ queryKey: ['media'] });
    },
    onError: (error) => setErrorMessage(errorText(error)),
  });

  const refreshMedia = async () => {
    await queryClient.invalidateQueries({ queryKey: ['media'] });
    await queryClient.invalidateQueries({ queryKey: ['media-storage'] });
  };

  const transmit = async (id: string, file: File) => {
    setErrorMessage('');
    setFailedUploadId(null);
    setPendingUpload({ id, file, progress: 0 });
    try {
      await sendFile(id, file, mediaBaseUrl, (progress) => setPendingUpload((current) => current?.id === id ? { ...current, progress } : current), (xhr) => {
        xhrRef.current = xhr;
      });
      xhrRef.current = null;
      setPendingUpload(null);
      setFailedUploadId(null);
      setSelectedFile(null);
      setDraft(defaultDraft());
      setToast('Upload complete. Media is processing.');
      await refreshMedia();
    } catch (error) {
      xhrRef.current = null;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setFailedUploadId(id);
      setErrorMessage(errorText(error));
    }
  };

  const startUpload = async (publishImmediately = false) => {
    if (!draft.title.trim() || !draft.courseId) {
      setErrorMessage('Enter a title and select a course.');
      return;
    }
    if (draft.source === 'YOUTUBE') {
      try {
        await api<{ media: Media }>(mediaBase, {
          method: 'POST',
          body: JSON.stringify({
            title: draft.title,
            description: draft.description,
            courseId: draft.courseId,
            topicId: draft.topicId || null,
            type: 'VIDEO',
            source: 'YOUTUBE',
            youtubeUrl: draft.youtubeUrl,
            publishOnReady: publishImmediately,
            freePreview: draft.freePreview,
          }),
        });
        setToast(publishImmediately ? 'YouTube video published to the course.' : 'YouTube video saved as a draft.');
        await refreshMedia();
        setDraft(defaultDraft());
        setSelectedFile(null);
        return;
      } catch (error) {
        setErrorMessage(errorText(error));
        return;
      }
    }
    if (!selectedFile) {
      if (publishImmediately) {
        setErrorMessage('Choose a video or audio file to upload before publishing.');
        return;
      }
      try {
        const created = await api<{ media: Media }>(mediaBase, {
          method: 'POST',
          body: JSON.stringify({
            title: draft.title,
            description: draft.description,
            courseId: draft.courseId,
            topicId: draft.topicId || null,
            type: draft.type,
            publishOnReady: false,
            freePreview: draft.freePreview,
          }),
        });
        setToast(`Draft saved for ${created.media.title}.`);
        await refreshMedia();
        setDraft(defaultDraft());
        setSelectedFile(null);
      } catch (error) {
        setErrorMessage(errorText(error));
      }
      return;
    }
    const maximumBytes = draft.type === 'VIDEO'
      ? configuredLimits.data?.limits.maxVideoBytes
      : configuredLimits.data?.limits.maxAudioBytes;
    if (maximumBytes !== undefined && selectedFile.size > maximumBytes) {
      setErrorMessage(`This file exceeds the configured ${draft.type.toLowerCase()} size limit.`);
      return;
    }
    try {
      const created = await api<{ media: Media }>(mediaBase, {
        method: 'POST',
        body: JSON.stringify({
          title: draft.title,
          description: draft.description,
          courseId: draft.courseId,
          topicId: draft.topicId || null,
          type: draft.type,
          sizeBytes: selectedFile.size,
          extension: extensionFor(selectedFile),
          mimeType: selectedFile.type,
          fileName: selectedFile.name,
          publishOnReady: publishImmediately,
          freePreview: draft.freePreview,
        }),
      });
      await transmit(created.media.id, selectedFile);
    } catch (error) {
      setErrorMessage(errorText(error));
    }
  };

  const cancelUpload = async () => {
    const upload = pendingUpload;
    xhrRef.current?.abort();
    xhrRef.current = null;
    if (!upload) return;
    try {
      await api<void>(`${mediaBase}/${upload.id}/cancel`, { method: 'POST' });
      setPendingUpload(null);
      setSelectedFile(null);
      setToast('Upload cancelled.');
      await refreshMedia();
    } catch (error) {
      setErrorMessage(errorText(error));
    }
  };

  const chooseFile = (file: File | undefined) => {
    if (!file) return;
    if (draft.type === 'AUDIO' && !isValidAudioFile(file)) {
      setSelectedFile(null);
      setErrorMessage(invalidAudioMessage);
      return;
    }
    setSelectedFile(file);
    setRestoredDraft(false);
    setErrorMessage('');
  };

  const cancelDraft = () => {
    setDraft(defaultDraft());
    setSelectedFile(null);
    setErrorMessage('');
    setToast('Draft changes cleared.');
  };

  const retryUpload = async (event: ChangeEvent<HTMLInputElement>, media: Media) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (retryUploadIdRef.current === media.id) return;
    if (media.type === 'AUDIO' && !isValidAudioFile(file)) {
      setErrorMessage(invalidAudioMessage);
      event.target.value = '';
      return;
    }
    if (media.sizeBytes > 0 && file.size !== media.sizeBytes) {
      setErrorMessage('Select the same file with its original size to retry this upload.');
      event.target.value = '';
      return;
    }
    retryUploadIdRef.current = media.id;
    setRetryUploadId(media.id);
    try {
      if (media.status === 'FAILED' && !media.hasOriginalFile) {
        await api(`${mediaBase}/${media.id}/retry-upload`, { method: 'POST' });
      }
      await transmit(media.id, file);
    } catch (error) {
      setErrorMessage(errorText(error));
    } finally {
      retryUploadIdRef.current = null;
      setRetryUploadId(null);
      event.target.value = '';
    }
  };

  const beginEdit = (media: Media) => {
    setEditing(media);
    setEditDraft({
      title: media.title,
      description: media.description ?? '',
      courseId: media.courseId,
      topicId: media.topicId ?? '',
      freePreview: media.freePreview,
    });
  };

  const editTopics = courses.data?.courses.find((course) => course.id === editDraft.courseId)?.topics ?? [];
  const selectedCourseTopics = courses.data?.courses.find((course) => course.id === draft.courseId)?.topics ?? [];
  const displayedMedia = (list.data?.media ?? []).filter((media) => !embeddedSource || media.source === embeddedSource);
  const adminStorage = storageUsage.data?.storage;
  const uploadLimit = draft.type === 'VIDEO' ? configuredLimits.data?.limits.maxVideoBytes : configuredLimits.data?.limits.maxAudioBytes;
  const isUploading = Boolean(pendingUpload);
  const uploadMutationInFlight = updateMutation.isPending || visibilityMutation.isPending || deleteMutation.isPending || retryMutation.isPending;

  useEffect(() => {
    if (!pendingUpload) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [pendingUpload]);

  const dropFile = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    chooseFile(event.dataTransfer.files[0]);
  };

  return (
    <div className={embeddedCourseId ? 'media-page-embedded' : 'portal-layout'}>
      {!embeddedCourseId && <PortalSidebar role={role} />}
      <section className="portal-content media-page">
        {!embeddedCourseId && <PageHeader title="Upload Media" backTo={dashboardPath(role)} breadcrumbs={['Workspace', 'Media']} hasUnsavedChanges={!isUploading && (draft.title.length > 0 || Boolean(selectedFile))} />}
        <p className="muted">{embeddedCourseId ? 'Manage course-specific media and YouTube links.' : 'Upload video and audio resources for your organization’s courses. Your uploads will be available to manage here.'}</p>

        {isAdmin && adminStorage && (
          <section className="card media-storage" aria-label="Organization storage usage">
            <div className="media-storage-heading"><strong>Organization storage</strong><span>{formatBytes(adminStorage.usedBytes)} / {formatBytes(adminStorage.quotaBytes)}</span></div>
            <progress max={adminStorage.quotaBytes} value={Math.min(adminStorage.usedBytes, adminStorage.quotaBytes)} />
          </section>
        )}

        <section className="card media-upload-card">
          <h2>Add course media</h2>
          <div className="media-form-grid">
            <Field label="Title" value={draft.title} maxLength={160} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            {!embeddedCourseId && <ControlField label="Media type"><select className="input" value={draft.type} disabled={isUploading} onChange={(event) => { setDraft({ ...draft, type: event.target.value as MediaType }); setSelectedFile(null); }}><option value="VIDEO">Video</option><option value="AUDIO">Audio</option></select></ControlField>}
            {!embeddedCourseId && <ControlField label="Source"><select className="input" value={draft.source} disabled={isUploading || draft.type === 'AUDIO'} onChange={(event) => { setDraft({ ...draft, source: event.target.value as MediaSource }); setSelectedFile(null); }}><option value="UPLOAD">Upload file</option><option value="YOUTUBE">YouTube link</option></select></ControlField>}
            {!embeddedCourseId && <ControlField label="Course"><select className="input" value={draft.courseId} onChange={(event) => setDraft({ ...draft, courseId: event.target.value, topicId: '' })}><option value="">Select a course</option>{courses.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></ControlField>}
            <ControlField label="Topic (optional)"><select className="input" value={draft.topicId} disabled={!draft.courseId} onChange={(event) => setDraft({ ...draft, topicId: event.target.value })}><option value="">No topic</option>{selectedCourseTopics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></ControlField>
            <label className="field media-description-field">Description<textarea className="input textarea" value={draft.description} maxLength={4000} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
            <label className="field checkbox-field"><input type="checkbox" checked={draft.freePreview} onChange={(event) => setDraft({ ...draft, freePreview: event.target.checked })} /><span>Free preview (accessible without a subscription)</span></label>
          </div>
          {draft.source === 'YOUTUBE' ? (
            <div className="media-youtube-entry">
              <ControlField label="YouTube video URL"><input className="input" type="url" value={draft.youtubeUrl} onChange={(event) => setDraft({ ...draft, youtubeUrl: event.target.value })} placeholder="https://www.youtube.com/watch?v=…" /></ControlField>
              <p className="muted">Only Public or Unlisted videos should be linked. YouTube-hosted content is not protected by this platform and may be shared outside your organization.</p>
              {youtubeVideoId(draft.youtubeUrl) && <iframe className="media-upload-youtube-preview" src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId(draft.youtubeUrl) ?? ''}`} title="YouTube link preview" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
            </div>
          ) : (
          <label
            className={`media-dropzone${dragging ? ' is-dragging' : ''}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={dropFile}
          >
            <input
              aria-label="Choose a media file"
              type="file"
              accept={draft.type === 'VIDEO' ? '.mp4,.mov,.webm,.mkv,video/mp4,video/quicktime,video/webm,video/x-matroska' : 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.wma,.amr,.weba,.webm,.mp4a,.mpeg,.mpg,.mpga'}
              disabled={isUploading}
              onChange={(event) => chooseFile(event.target.files?.[0])}
            />
            <strong>{selectedFile ? selectedFile.name : 'Drop a file here or browse'}</strong>
            <span>{selectedFile ? `${formatBytes(selectedFile.size)} · ${selectedFile.type || 'unknown MIME type'}` : draft.type === 'VIDEO' ? `MP4, MOV, WebM or MKV · max ${configuredLimits.data ? formatBytes(configuredLimits.data.limits.maxVideoBytes) : '…'}` : `MP3, WAV, M4A, AAC, OGG, OGA, OPUS, FLAC, WMA, AMR, WEBA, WebM or MP4A · max ${configuredLimits.data ? formatBytes(configuredLimits.data.limits.maxAudioBytes) : '…'}`}</span>
          </label>
          )}
          {selectedFile && uploadLimit !== undefined && selectedFile.size > uploadLimit && <p className="notice notice-error">This file is above the configured upload limit.</p>}
          {isUploading && (
            <div className="media-progress" aria-live="polite">
              <div><span>{(pendingUpload?.progress ?? 0) < 100 ? 'Uploading' : 'Waiting for processing queue'}</span><span>{pendingUpload?.progress ?? 0}%</span></div>
              <progress max={100} value={pendingUpload?.progress ?? 0} />
              <Button type="button" variant="secondary" onClick={() => void cancelUpload()}>Cancel upload</Button>
            </div>
          )}
          {errorMessage && <p className="notice notice-error" role="alert">{errorMessage}</p>}
          {restoredDraft && <p className="notice" role="status">Your media form was restored after sign-in.{draft.source === 'UPLOAD' ? ' Please select the file again to continue.' : ' Continue editing the YouTube link.'}</p>}
          <div className="row-actions media-form-actions">
            {!isUploading && <Button type="button" disabled={!draft.title.trim() || !draft.courseId || courses.isLoading} onClick={() => void startUpload(false)}>Save as Draft</Button>}
            {!isUploading && <Button type="button" variant="primary" disabled={(draft.source === 'UPLOAD' && !selectedFile) || !draft.title.trim() || !draft.courseId || courses.isLoading} onClick={() => void startUpload(true)}>{draft.source === 'YOUTUBE' ? 'Save & Publish' : 'Upload & Publish'}</Button>}
            {!isUploading && <Button type="button" variant="secondary" onClick={cancelDraft}>Cancel</Button>}
            {pendingUpload && failedUploadId === pendingUpload.id && <Button type="button" variant="secondary" onClick={() => void transmit(pendingUpload.id, pendingUpload.file)}>Retry upload</Button>}
          </div>
        </section>

        <section className="media-list-section">
          <div className="list-heading media-list-heading"><div><h2>{embeddedCourseId ? 'Course media' : isAdmin ? 'Organization media' : 'My Uploads'}</h2><span>{isAdmin ? 'All organization media' : 'Media uploaded by you'}</span></div><span>{displayedMedia.length} items</span></div>
          <div className="media-filters">
            <Field label="Search title" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search media" />
            {!embeddedCourseId && <ControlField label="Course"><select className="input" value={courseFilter} onChange={(event) => setCourseFilter(event.target.value)}><option value="">All courses</option>{courses.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></ControlField>}
            {!embeddedType && !embeddedSource && <ControlField label="Type"><select className="input" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="">All types</option><option value="VIDEO">Video</option><option value="AUDIO">Audio</option></select></ControlField>}
            <ControlField label="Status"><select className="input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{(['AWAITING_FILE', 'UPLOADING', 'PROCESSING', 'READY', 'FAILED'] as const).map((status) => <option key={status} value={status}>{status}</option>)}</select></ControlField>
          </div>
          {list.isLoading && <p className="loading">Loading media…</p>}
          {list.isError && <p className="notice notice-error" role="alert">{errorText(list.error)}</p>}
          {list.data && displayedMedia.length === 0 && <div className="card empty-state"><h3>No media found</h3><p>Uploads will appear here with their processing status.</p></div>}
          <div className="media-list">
            {displayedMedia.map((media) => (
              <article className="card media-card" key={media.id}>
                <div className="media-card-main">
                  <div className="media-card-title"><span className={`status-pill status-${media.status.toLowerCase()}`}>{media.status === 'PROCESSING' ? `PROCESSING · ${media.job?.progressPercent ?? 0}%` : media.status}</span><span className={`status-pill ${media.visibility === 'PUBLISHED' ? 'status-published' : 'status-draft'}`}>{media.visibility}</span>{media.freePreview && <span className="status-pill">FREE PREVIEW</span>}</div>
                  <h3>{media.title}</h3>
                  {media.source === 'YOUTUBE' && <p className="muted">YouTube link</p>}
                  <p className="muted">{media.course.code} — {media.course.title}{media.topic ? ` · ${media.topic.title}` : ''}</p>
                  <p className="media-card-description">{media.description || 'No description'} · {media.type.toLowerCase()} · {formatBytes(media.sizeBytes)}{media.durationSeconds ? ` · ${Math.floor(media.durationSeconds / 60)}:${String(media.durationSeconds % 60).padStart(2, '0')}` : ''}</p>
                  {isAdmin && <p className="media-uploader">Uploaded by {media.uploadedBy?.name ?? 'Platform administrator'}</p>}
                  {media.status === 'PROCESSING' && <progress max={100} value={media.job?.progressPercent ?? 0} aria-label={`Processing ${media.title}`} />}
                  {media.status === 'FAILED' && <p className="notice notice-error">{media.job?.error ?? 'Processing failed.'}</p>}
                </div>
                <div className="media-card-actions">
                  {(media.status === 'UPLOADING' || media.status === 'AWAITING_FILE') && (
                    <>
                      <label className="button button-secondary media-retry-file">{media.status === 'AWAITING_FILE' ? 'Upload file' : 'Retry upload'}<input type="file" disabled={retryUploadId === media.id} accept={media.type === 'AUDIO' ? 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.wma,.amr,.weba,.webm,.mp4a,.mpeg,.mpg,.mpga' : '.mp4,.mov,.webm,.mkv,video/mp4,video/quicktime,video/webm,video/x-matroska'} onChange={(event) => void retryUpload(event, media)} /></label>
                      {media.status === 'UPLOADING' && <Button type="button" variant="secondary" onClick={() => void api(`${mediaBase}/${media.id}/cancel`, { method: 'POST' }).then(refreshMedia).catch((error: unknown) => setErrorMessage(errorText(error)))}>Cancel</Button>}
                    </>
                  )}
                  {media.status === 'FAILED' && !media.hasOriginalFile && <label className="button button-secondary media-retry-file">Retry upload<input type="file" disabled={retryUploadId === media.id} accept={media.type === 'AUDIO' ? 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.wma,.amr,.weba,.webm,.mp4a,.mpeg,.mpg,.mpga' : '.mp4,.mov,.webm,.mkv,video/mp4,video/quicktime,video/webm,video/x-matroska'} onChange={(event) => void retryUpload(event, media)} /></label>}
                  {media.status === 'FAILED' && media.hasOriginalFile && <Button type="button" variant="secondary" disabled={uploadMutationInFlight} onClick={() => retryMutation.mutate(media.id)}>Retry processing</Button>}
                  {media.status === 'READY' && <Button type="button" variant="secondary" onClick={() => setPreview(media)}>Preview</Button>}
                  {media.status !== 'UPLOADING' && <Button type="button" variant="secondary" disabled={uploadMutationInFlight} onClick={() => beginEdit(media)}>Edit</Button>}
                  {media.status === 'READY' && <Button type="button" disabled={uploadMutationInFlight} onClick={() => visibilityMutation.mutate({ id: media.id, publish: media.visibility !== 'PUBLISHED' })}>{media.visibility === 'PUBLISHED' ? 'Unpublish' : 'Publish'}</Button>}
                  {(media.status === 'UPLOADING' || media.status === 'PROCESSING') && <Button type="button" disabled title={`Publish is available when processing finishes. Current status: ${media.status}.`}>Publish unavailable: {media.status.toLowerCase()}</Button>}
                  <Button type="button" variant="danger" disabled={uploadMutationInFlight} onClick={() => setPendingDelete(media)}>Delete</Button>
                </div>
                {editing?.id === media.id && (
                  <form className="media-edit-form" onSubmit={(event) => { event.preventDefault(); updateMutation.mutate({ id: media.id, data: editDraft }); }}>
                    <ControlField label="Title"><input className="input" value={editDraft.title} onChange={(event) => setEditDraft({ ...editDraft, title: event.target.value })} /></ControlField>
                    <ControlField label="Description"><textarea className="input textarea" value={editDraft.description} onChange={(event) => setEditDraft({ ...editDraft, description: event.target.value })} /></ControlField>
                    {!embeddedCourseId && <ControlField label="Course"><select className="input" value={editDraft.courseId} onChange={(event) => setEditDraft({ ...editDraft, courseId: event.target.value, topicId: '' })}>{courses.data?.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title}</option>)}</select></ControlField>}
                    <ControlField label="Topic"><select className="input" value={editDraft.topicId} onChange={(event) => setEditDraft({ ...editDraft, topicId: event.target.value })}><option value="">No topic</option>{editTopics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></ControlField>
                    <label className="field checkbox-field"><input type="checkbox" checked={editDraft.freePreview} onChange={(event) => setEditDraft({ ...editDraft, freePreview: event.target.checked })} /><span>Free preview (accessible without a subscription)</span></label>
                    <div className="row-actions"><Button type="submit" disabled={updateMutation.isPending}>Save</Button><Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div>
                  </form>
                )}
              </article>
            ))}
          </div>
        </section>
      </section>
      {pendingDelete && <ConfirmDialog title="Delete this media?" message="This media will be removed from the upload list and can no longer be published." confirmLabel="Delete media" busy={deleteMutation.isPending} onCancel={() => setPendingDelete(null)} onConfirm={() => deleteMutation.mutate(pendingDelete.id)} />}
      {preview && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreview(null); }}><section className="dialog card media-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="media-preview-title"><PageHeader title={preview.title} backTo={dashboardPath(role)} breadcrumbs={['Media', 'Preview']} onBack={() => setPreview(null)} /><MediaPreview media={preview} mediaBaseUrl={mediaBaseUrl} /><Button type="button" variant="secondary" onClick={() => setPreview(null)}>Close preview</Button></section></div>}
      {toast && <Toast message={toast} onDismiss={() => setToast('')} />}
    </div>
  );
}
