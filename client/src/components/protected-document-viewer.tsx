import { useEffect, useState } from 'react';
import { ApiError, apiBlob } from '../lib/api';

type Props = { pageCount: number; pageUrlBase: string };

function errorText(error: unknown) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'This document page could not be loaded.';
}

export function ProtectedDocumentViewer({ pageCount, pageUrlBase }: Props) {
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [obscured, setObscured] = useState(false);

  useEffect(() => {
    let active = true;
    let currentUrl: string | null = null;
    setLoading(true);
    setError('');
    setImageUrl(null);
    void apiBlob(`${pageUrlBase}/${page}`)
      .then((blob) => {
        if (!active) return;
        currentUrl = URL.createObjectURL(blob);
        setImageUrl(currentUrl);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorText(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [page, pageUrlBase]);

  useEffect(() => {
    const updateVisibility = () => setObscured(document.hidden || !document.hasFocus());
    const hideForPrint = () => setObscured(true);
    const restoreAfterPrint = () => setObscured(false);
    document.addEventListener('visibilitychange', updateVisibility);
    window.addEventListener('blur', updateVisibility);
    window.addEventListener('focus', updateVisibility);
    window.addEventListener('beforeprint', hideForPrint);
    window.addEventListener('afterprint', restoreAfterPrint);
    return () => {
      document.removeEventListener('visibilitychange', updateVisibility);
      window.removeEventListener('blur', updateVisibility);
      window.removeEventListener('focus', updateVisibility);
      window.removeEventListener('beforeprint', hideForPrint);
      window.removeEventListener('afterprint', restoreAfterPrint);
    };
  }, []);

  const changeZoom = (amount: number) => setZoom((current) => Math.min(1.8, Math.max(0.6, Math.round((current + amount) * 10) / 10)));
  const blockKeyboardShortcuts = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && ['p', 's', 'c', 'x'].includes(event.key.toLowerCase())) event.preventDefault();
  };

  return <section
    className="secure-document-viewer"
    aria-label="Secure document viewer"
    tabIndex={0}
    onKeyDown={blockKeyboardShortcuts}
    onContextMenu={(event) => event.preventDefault()}
    onCopy={(event) => event.preventDefault()}
    onCut={(event) => event.preventDefault()}
    onDragStart={(event) => event.preventDefault()}
  >
    <div className="secure-document-controls" role="group" aria-label="Document controls">
      <button className="button button-secondary" type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous page</button>
      <span aria-live="polite">Page {page} of {pageCount}</span>
      <button className="button button-secondary" type="button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Next page</button>
      <button className="button button-secondary" type="button" disabled={zoom <= 0.6} aria-label="Zoom out" onClick={() => changeZoom(-0.1)}>−</button>
      <span>{Math.round(zoom * 100)}%</span>
      <button className="button button-secondary" type="button" disabled={zoom >= 1.8} aria-label="Zoom in" onClick={() => changeZoom(0.1)}>+</button>
    </div>
    <div className="secure-document-stage">
      {loading && <p className="loading" role="status">Preparing page {page}…</p>}
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {imageUrl && !obscured && <img
        className="secure-document-page"
        src={imageUrl}
        alt={`Watermarked document page ${page}`}
        draggable={false}
        style={{ width: `${zoom * 100}%` }}
      />}
      {obscured && <div className="secure-document-obscured" role="status">Document hidden while this window is inactive.</div>}
    </div>
  </section>;
}
