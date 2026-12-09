"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

import { cn } from "@/lib/utils";

// (On mesita.ai since MESITA-6437: the worker is served from this site, so
// the CSP's worker-src is 'self' blob:.)
// In-app PDF reader built on pdf.js — each page renders into a canvas card.
// A plain <iframe src="…pdf"> hands the file to the browser's PDF plumbing,
// which iOS Safari clips to page one and Android Chrome often turns into a
// download prompt; rendering ourselves gives every device the same pretty,
// scrollable, zoomable menu.
//
// LAZY PAGES (MESITA-6054): a page draws its canvas only while it is within
// one and a half screens of the view, and gives the pixels back (a 0×0
// canvas) once it scrolls further away, so a long menu never holds every page
// at full size at once. Each page's size is read up front (no pixels), so the
// scroll length is right before anything draws.

type PdfjsModule = typeof import("pdfjs-dist");

let pdfjsPromise: Promise<PdfjsModule> | null = null;

function loadPdfjs(): Promise<PdfjsModule> {
  // Loaded once per session; the worker bundle ships with our build so the
  // API and worker versions can never drift.
  pdfjsPromise ??= import("pdfjs-dist").then((mod) => {
    mod.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    return mod;
  });
  return pdfjsPromise;
}

export function PdfPane({
  url,
  zoom,
  onReady,
  onError,
}: {
  url: string;
  zoom: number;
  /** Fires once the document is parsed, with the page count. */
  onReady: (pages: number) => void;
  onError: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [renderWidth, setRenderWidth] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  // Stable callback refs — document loading must not restart when the
  // parent re-renders with new closures.
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onReadyRef.current = onReady;
    onErrorRef.current = onError;
  });

  useEffect(() => {
    let cancelled = false;
    // destroy() lives on the loading task (it also tears down the document
    // and its worker channel) — pdf.js v6 dropped PDFDocumentProxy.destroy.
    let task: ReturnType<PdfjsModule["getDocument"]> | null = null;
    (async () => {
      try {
        const pdfjs = await loadPdfjs();
        // Closed while pdf.js was still loading: never start the document.
        if (cancelled) return;
        task = pdfjs.getDocument({ url });
        const loaded = await task.promise;
        // Closed while parsing: the cleanup below already destroyed `task`.
        if (cancelled) return;
        // Backing-store width: container width × capped DPR with headroom so
        // pages stay crisp when zoomed in, without unbounded canvas memory.
        const containerWidth =
          scrollRef.current?.clientWidth ?? window.innerWidth;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        setRenderWidth(
          Math.min(2048, Math.round((containerWidth - 32) * dpr * 1.3)),
        );
        setDoc(loaded);
        onReadyRef.current(loaded.numPages);
      } catch {
        if (!cancelled) onErrorRef.current();
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
      setDoc(null);
    };
  }, [url]);

  // Track which page fills the viewport so the floating chip reads "2 / 6".
  const onScroll = () => {
    const container = scrollRef.current;
    if (!container || !doc) return;
    const midpoint = container.scrollTop + container.clientHeight / 2;
    let best = 1;
    let bestDist = Infinity;
    for (const [i, el] of pageElsRef.current.entries()) {
      if (!el) continue;
      const center = el.offsetTop + el.offsetHeight / 2;
      const dist = Math.abs(center - midpoint);
      if (dist < bestDist) {
        bestDist = dist;
        best = i + 1;
      }
    }
    setCurrentPage(best);
  };

  const pageCount = doc?.numPages ?? 0;

  return (
    <>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="scrollbar-thin-dark absolute inset-0 overflow-auto overscroll-contain"
      >
        {doc && renderWidth > 0 ? (
          <div
            className="mx-auto flex flex-col items-center gap-3 p-4 pb-8"
            // Zoom pans inside the scroll container, matching ImagePane.
            style={{ width: `${Math.round(zoom * 100)}%`, minWidth: "100%" }}
          >
            {Array.from({ length: pageCount }, (_, i) => (
              <div
                key={i}
                ref={(el) => {
                  pageElsRef.current[i] = el;
                }}
                className="w-full"
              >
                <PdfPageCanvas
                  root={scrollRef}
                  doc={doc}
                  pageNumber={i + 1}
                  renderWidth={renderWidth}
                />
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {pageCount > 1 ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <span className="bg-foreground/80 text-background shadow-md rounded-full text-xs px-3 py-1 font-semibold tabular-nums backdrop-blur-sm">
            {currentPage} / {pageCount}
          </span>
        </div>
      ) : null}
    </>
  );
}

function PdfPageCanvas({
  root,
  doc,
  pageNumber,
  renderWidth,
}: {
  /** The scroll container: "near" is measured against it. */
  root: RefObject<HTMLDivElement | null>;
  doc: PDFDocumentProxy;
  pageNumber: number;
  renderWidth: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [rendered, setRendered] = useState(false);
  // Height/width ratio for the skeleton so the scroll length is right
  // before the page pixels land (defaults to letter-ish portrait).
  const [aspect, setAspect] = useState(1.35);

  // The page's size only: no pixels.
  useEffect(() => {
    let cancelled = false;
    doc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        setAspect(base.height / base.width);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [doc, pageNumber]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) setNear(e.isIntersecting);
      },
      { root: root.current, rootMargin: "150% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let renderTask: ReturnType<
      Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]
    > | null = null;
    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: renderWidth / base.width });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        renderTask = page.render({ canvas, viewport });
        await renderTask.promise;
        if (!cancelled) setRendered(true);
      } catch {
        // Cancelled mid-render (scrolled away / viewer closed / zoom remount)
        // — the skeleton simply stays until a successful pass.
        // Document-level failures are surfaced by PdfPane's loader instead.
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      // Far away (or a new pass): give the pixels back.
      canvas.width = 0;
      canvas.height = 0;
      setRendered(false);
    };
  }, [near, doc, pageNumber, renderWidth]);

  return (
    <div ref={boxRef} className="relative w-full">
      {!rendered ? (
        // Skeleton-styled placeholder that reserves the true page height so
        // scrolling doesn't jump when the pixels land (Skeleton itself
        // doesn't take a style prop and this needs a dynamic aspect ratio).
        <div
          aria-hidden
          className="bg-muted w-full rounded-xl"
          style={{ aspectRatio: `1 / ${aspect}` }}
        />
      ) : null}
      <canvas
        ref={canvasRef}
        className={cn(
          "shadow-md h-auto w-full rounded-xl bg-white transition-opacity duration-300",
          rendered ? "opacity-100" : "absolute inset-0 opacity-0",
        )}
      />
    </div>
  );
}
