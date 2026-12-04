import { useEffect, useRef, useState } from 'react';

type JitsiRoomProps = {
  domain: string;
  roomName: string;
  displayName: string;
  onLeave?: () => void;
  onJoined?: () => void;
};

type JitsiApi = {
  dispose: () => void;
  addListener: (event: string, handler: () => void) => void;
};

declare global {
  interface Window {
    JitsiMeetExternalAPI?: new (domain: string, options: Record<string, unknown>) => JitsiApi;
  }
}

export function JitsiRoom({ domain, roomName, displayName, onLeave, onJoined }: JitsiRoomProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let api: JitsiApi | null = null;
    let cancelled = false;
    const scriptUrl = `https://${domain}/external_api.js`;
    let script = document.querySelector<HTMLScriptElement>(`script[src="${scriptUrl}"]`);
    const onLoaded = () => {
      if (cancelled || !containerRef.current || !window.JitsiMeetExternalAPI) return;
      api = new window.JitsiMeetExternalAPI(domain, {
        roomName,
        parentNode: containerRef.current,
        userInfo: { displayName },
        configOverwrite: {
          prejoinConfig: { enabled: false },
          startWithAudioMuted: true,
          startWithVideoMuted: true,
        },
      });
      api.addListener('videoConferenceJoined', () => onJoined?.());
    };

    if (!script) {
      script = document.createElement('script');
      script.src = scriptUrl;
      script.async = true;
      script.addEventListener('load', onLoaded, { once: true });
      script.addEventListener('error', () => setError('The video room could not be loaded. Please try again.'), { once: true });
      document.head.appendChild(script);
    } else if (window.JitsiMeetExternalAPI) {
      onLoaded();
    } else {
      script.addEventListener('load', onLoaded, { once: true });
    }

    return () => {
      cancelled = true;
      api?.dispose();
    };
  }, [displayName, domain, onJoined, roomName]);

  return <section className="card platform-video-room">
    {error && <p role="alert" className="notice notice-error">{error}</p>}
    <div ref={containerRef} className="platform-video-room-frame" />
    {onLeave && <button className="button button-secondary" type="button" onClick={onLeave}>Leave session</button>}
  </section>;
}
