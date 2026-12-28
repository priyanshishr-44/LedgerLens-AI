import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasViewerProps {
  src: string; // data:application/pdf;base64,... or http/relative URL
  fileName?: string;
  heightClassName?: string;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const binary = window.atob(base64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function PdfCanvasViewer({
  src,
  fileName = 'document.pdf',
  heightClassName = 'h-[540px]',
}: PdfCanvasViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [scale, setScale] = useState(1.15);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState('');

  // Load PDF document
  useEffect(() => {
    let cancelled = false;
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    async function loadPdf() {
      setLoading(true);
      setError('');
      setPdfDoc(null);
      setNumPages(0);
      setPageNum(1);

      try {
        const source = src.startsWith('data:')
          ? { data: dataUrlToUint8Array(src) }
          : { url: src };

        activeTask = pdfjsLib.getDocument(source);
        const loadedDoc = await activeTask.promise;

        if (cancelled) {
          activeTask.destroy().catch(() => {});
          return;
        }

        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setPageNum(1);
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Unable to parse PDF file.';
          setError(msg);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    if (src) {
      loadPdf();
    } else {
      setLoading(false);
      setError('No PDF source provided.');
    }

    return () => {
      cancelled = true;
      if (activeTask) {
        activeTask.destroy().catch(() => {});
      }
    };
  }, [src]);

  // Render active page to high-DPI canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    async function renderPage() {
      if (!pdfDoc || !canvasRef.current) return;
      setRendering(true);
      setError('');

      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        // Compute responsive base scale so page fits comfortably inside container
        const baseViewport = page.getViewport({ scale: 1 });
        const containerWidth = containerRef.current?.clientWidth
          ? Math.max(280, containerRef.current.clientWidth - 32)
          : 520;
        const fitScale = containerWidth / baseViewport.width;
        const effectiveScale = Math.max(0.4, Math.min(3, fitScale * scale));

        const viewport = page.getViewport({ scale: effectiveScale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas 2D context unavailable.');
        }

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        });

        await renderTask.promise;
      } catch (err: unknown) {
        const errName = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
        if (!cancelled && errName !== 'RenderingCancelledException') {
          const msg = err instanceof Error ? err.message : 'Failed to render PDF page.';
          setError(msg);
        }
      } finally {
        if (!cancelled) {
          setRendering(false);
        }
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore cancellation errors
        }
      }
    };
  }, [pdfDoc, pageNum, scale]);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = src;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="flex flex-col w-full h-full">
      {/* Compact PDF Toolbar */}
      <div className="px-3 py-2 bg-slate-800 text-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={pageNum <= 1 || loading}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            title="Previous page"
            aria-label="Previous page"
            className="p-1 rounded hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono tabular-nums min-w-[54px] text-center">
            {numPages > 0 ? `${pageNum} / ${numPages}` : '— / —'}
          </span>
          <button
            type="button"
            disabled={pageNum >= numPages || loading}
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            title="Next page"
            aria-label="Next page"
            className="p-1 rounded hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
            title="Zoom out"
            aria-label="Zoom out"
            className="p-1 rounded hover:bg-slate-700 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono tabular-nums min-w-[44px] text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.4, Number((s + 0.15).toFixed(2))))}
            title="Zoom in"
            aria-label="Zoom in"
            className="p-1 rounded hover:bg-slate-700 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setScale(1.0)}
            title="Fit width"
            aria-label="Fit width"
            className="p-1 rounded hover:bg-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            title="Download PDF"
            aria-label="Download PDF"
            className="p-1 ml-1 rounded hover:bg-slate-700 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Canvas Viewport */}
      <div
        ref={containerRef}
        className={`relative flex-1 overflow-auto bg-slate-200/80 flex items-start justify-center p-4 ${heightClassName}`}
      >
        {(loading || rendering) && (
          <div className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 bg-slate-900/85 text-white text-[11px] font-medium px-2.5 py-1 rounded-md">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>{loading ? 'Loading PDF...' : 'Rendering...'}</span>
          </div>
        )}

        {error ? (
          <div className="m-auto max-w-xs text-center bg-white border border-red-200 rounded-lg p-5 shadow-xs">
            <AlertCircle className="w-6 h-6 text-red-600 mx-auto mb-2" />
            <div className="text-xs font-semibold text-slate-900">Unable to preview PDF</div>
            <p className="text-[11px] text-slate-600 mt-1 break-words">{error}</p>
            <button
              type="button"
              onClick={handleDownload}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download Original
            </button>
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            className="shadow-md rounded-sm bg-white block max-w-none"
          />
        )}
      </div>
    </div>
  );
}
