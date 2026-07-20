import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask } from 'pdfjs-dist';
import {
  CLEAR_PAGE,
  isClearPdfViewer,
  isNotesChanged,
  isOverlayReady,
  isPdfScrollRequest,
  isRequestModeToggle,
  isTogglePdfViewer,
  NOTES_CHANGED,
  PDF_VIEWER_MODE,
  REPORT_STATE,
  SCROLL_SYNC,
  SET_MODE,
  URL_PUSH,
} from '@/components/messages';
import { normalizeUrl } from '@/lib/normalizeUrl';

GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.mjs',
  import.meta.url,
).toString();

export function PdfViewerApp() {
  const pagesRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLIFrameElement | null>(null);
  const toolbarRef = useRef<HTMLIFrameElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlayOn, setOverlayOn] = useState(true);
  const sourceUrl = new URLSearchParams(location.search).get('src');
  const normalizedUrl = sourceUrl ? normalizeUrl(sourceUrl) : null;

  useEffect(() => {
    if (!sourceUrl || !normalizedUrl) {
      setError('No local PDF was provided.');
      return;
    }

    let disposed = false;
    let animationFrame = 0;
    let mode: 'annotate' | 'browse' = 'annotate';
    let overlayVisible = true;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    const postOverlayState = () => {
      overlayRef.current?.contentWindow?.postMessage(
        { type: URL_PUSH, normalizedUrl },
        '*',
      );
      overlayRef.current?.contentWindow?.postMessage(
        { type: PDF_VIEWER_MODE },
        '*',
      );
      overlayRef.current?.contentWindow?.postMessage(
        { type: SCROLL_SYNC, x: window.scrollX, y: window.scrollY },
        '*',
      );
      const modeMessage = { type: SET_MODE, mode };
      overlayRef.current?.contentWindow?.postMessage(modeMessage, '*');
      toolbarRef.current?.contentWindow?.postMessage(modeMessage, '*');
    };

    const reportState = () => {
      void browser.runtime.sendMessage({
        type: REPORT_STATE,
        normalizedUrl,
        overlayOn: overlayVisible,
        mode,
      });
    };

    const setMode = (nextMode: 'annotate' | 'browse') => {
      mode = nextMode;
      if (overlayRef.current) {
        overlayRef.current.style.pointerEvents = mode === 'annotate' ? 'auto' : 'none';
      }
      postOverlayState();
      reportState();
    };

    const renderPdf = async () => {
      try {
        loadingTask = getDocument({ url: sourceUrl });
        const pdf = await loadingTask.promise;
        const container = pagesRef.current;
        if (!container || disposed) return;
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          const page = await pdf.getPage(pageNumber);
          if (disposed) return;
          const viewport = page.getViewport({ scale: 1.5 });
          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Canvas rendering is unavailable.');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;
          canvas.style.display = 'block';
          canvas.style.background = '#fff';
          canvas.style.boxShadow = '0 2px 12px rgba(0,0,0,.35)';
          container.append(canvas);
          await page.render({ canvas, canvasContext: context, viewport }).promise;
        }
      } catch (renderError) {
        if (!disposed) {
          setError(renderError instanceof Error ? renderError.message : 'Unable to open PDF.');
        }
      }
    };

    const onWindowMessage = (event: MessageEvent) => {
      const fromOverlay = event.source === overlayRef.current?.contentWindow;
      const fromToolbar = event.source === toolbarRef.current?.contentWindow;
      if (!fromOverlay && !fromToolbar) return;
      if (isOverlayReady(event.data)) postOverlayState();
      else if (fromOverlay && isPdfScrollRequest(event.data)) {
        window.scrollBy({
          left: event.data.deltaX,
          top: event.data.deltaY,
          behavior: 'instant',
        });
      }
      else if (isRequestModeToggle(event.data)) {
        setMode(mode === 'annotate' ? 'browse' : 'annotate');
      } else if (fromOverlay && isNotesChanged(event.data)) {
        void browser.runtime.sendMessage({ type: NOTES_CHANGED, hasNotes: event.data.hasNotes });
      }
    };

    const onRuntimeMessage = (message: unknown) => {
      if (isClearPdfViewer(message) && message.normalizedUrl === normalizedUrl) {
        overlayRef.current?.contentWindow?.postMessage({ type: CLEAR_PAGE }, '*');
      } else if (
        isTogglePdfViewer(message) &&
        message.normalizedUrl === normalizedUrl
      ) {
        overlayVisible = !overlayVisible;
        setOverlayOn(overlayVisible);
        reportState();
      }
    };

    const onScroll = () => {
      if (animationFrame) return;
      animationFrame = requestAnimationFrame(() => {
        animationFrame = 0;
        overlayRef.current?.contentWindow?.postMessage(
          { type: SCROLL_SYNC, x: window.scrollX, y: window.scrollY },
          '*',
        );
      });
    };

    const onHotkey = (event: KeyboardEvent) => {
      if (event.altKey && event.shiftKey && event.code === 'KeyE') {
        event.preventDefault();
        setMode(mode === 'annotate' ? 'browse' : 'annotate');
      }
    };

    window.addEventListener('message', onWindowMessage);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onHotkey, true);
    browser.runtime.onMessage.addListener(onRuntimeMessage);
    void renderPdf();
    reportState();

    return () => {
      disposed = true;
      cancelAnimationFrame(animationFrame);
      void loadingTask?.destroy();
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onHotkey, true);
      browser.runtime.onMessage.removeListener(onRuntimeMessage);
    };
  }, [normalizedUrl, sourceUrl]);

  return (
    <>
      <div ref={pagesRef} style={{ display: 'grid', justifyContent: 'center', gap: 20, padding: '24px 0' }}>
        {error ? <div style={{ color: '#fff', fontFamily: 'system-ui' }}>{error}</div> : null}
      </div>
      {normalizedUrl && overlayOn ? (
        <>
          <iframe ref={overlayRef} src={browser.runtime.getURL('/overlay.html')} title="PDF annotations" style={overlayStyle} />
          <iframe ref={toolbarRef} src={browser.runtime.getURL('/toolbar.html')} title="Annotation mode" style={toolbarStyle} />
        </>
      ) : null}
    </>
  );
}

const overlayStyle = {
  position: 'fixed', inset: 0, width: '100vw', height: '100vh', border: 0,
  background: 'transparent', zIndex: 2147483647, pointerEvents: 'auto',
} as const;

const toolbarStyle = {
  position: 'fixed', top: 12, right: 12, width: 190, height: 46, border: 0,
  background: 'transparent', zIndex: 2147483647,
} as const;
