import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../hooks/useTheme.ts';
import { PlanReadContext, type PlanReadSource } from '../lib/plan-read-context.tsx';
import type { ResolvedTheme } from './ThemeProvider.tsx';

function canvasBackgroundForTheme(resolvedTheme: ResolvedTheme): string {
  if (typeof document === 'undefined') {
    return resolvedTheme === 'dark' ? 'oklch(18.5% 0.012 265)' : 'oklch(99.4% 0.003 255)';
  }
  const fromCss = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
  return fromCss.length > 0
    ? fromCss
    : resolvedTheme === 'dark'
      ? 'oklch(18.5% 0.012 265)'
      : 'oklch(99.4% 0.003 255)';
}

let mermaidIdSeq = 0;

function nextMermaidDomId(): string {
  mermaidIdSeq += 1;
  return `agendex-mermaid-${mermaidIdSeq}`;
}

type DiagramRequest = { source: PlanReadSource | null; definition: string; theme: ResolvedTheme };
type Diagram = { id: string; svg: string; diagramType: string };

// Only detached SVGs are available. A hit transfers all of Mermaid's IDs to one instance.
const idleFlowcharts = new WeakMap<PlanReadSource, (Diagram & Omit<DiagramRequest, 'source'>)[]>();

export function takeFlowchart({ source, definition, theme }: DiagramRequest): Diagram | undefined {
  const entries = source && idleFlowcharts.get(source);
  if (!entries) return;
  const index = entries.findIndex(
    (entry) => entry.definition === definition && entry.theme === theme,
  );
  if (index !== -1) return entries.splice(index, 1)[0];
}

export function releaseFlowchart({ source, definition, theme }: DiagramRequest, diagram: Diagram) {
  // Skip public/pending viewers, configuration directives, interactive edges and external images.
  if (
    !source ||
    source.scope === 'cloud:pending' ||
    diagram.diagramType !== 'flowchart-v2' ||
    !diagram.svg ||
    definition.length + diagram.svg.length > 128 * 1024 ||
    !/^\s*(?:flowchart|graph)\s/.test(definition) ||
    /%%\{|@\{|<|\b(?:click|animate|animation)\b/i.test(definition)
  )
    return;

  const entries = idleFlowcharts.get(source) ?? [];
  if (entries.length === 8) entries.shift();
  entries.push({ ...diagram, definition, theme });
  idleFlowcharts.set(source, entries);
}

// Mermaid queues renders internally, but initialize changes global theme settings immediately.
let renderQueue = Promise.resolve();

function ExpandIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M6 2H3a1 1 0 0 0-1 1v3m8-4h3a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1-1 1h-3M2 10v3a1 1 0 0 0 1 1h3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M2 11v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2M8 2v8.5m0 0L5 7.5m3 3L11 7.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M5 5l8 8M13 5l-8 8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function downloadSvg(svgHtml: string, filename: string) {
  const blob = new Blob([svgHtml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const pngDownloadErrorMessage = 'Unable to export PNG from this diagram.';

async function downloadPng(
  svgHtml: string,
  filename: string,
  canvasBackground: string,
): Promise<void> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgHtml, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (doc.querySelector('parsererror') || !svgEl) {
    throw new Error(pngDownloadErrorMessage);
  }

  const w = svgEl.getAttribute('width');
  const h = svgEl.getAttribute('height');
  const viewBox = svgEl.getAttribute('viewBox');
  let width = 1200;
  let height = 800;

  if (w && h) {
    const parsedWidth = Math.round(Number.parseFloat(w));
    const parsedHeight = Math.round(Number.parseFloat(h));
    if (
      Number.isFinite(parsedWidth) &&
      parsedWidth > 0 &&
      Number.isFinite(parsedHeight) &&
      parsedHeight > 0
    ) {
      width = parsedWidth * 2;
      height = parsedHeight * 2;
    }
  } else if (viewBox) {
    const parts = viewBox.split(/[\s,]+/);
    if (parts[2] && parts[3]) {
      const parsedWidth = Math.round(Number.parseFloat(parts[2]));
      const parsedHeight = Math.round(Number.parseFloat(parts[3]));
      if (
        Number.isFinite(parsedWidth) &&
        parsedWidth > 0 &&
        Number.isFinite(parsedHeight) &&
        parsedHeight > 0
      ) {
        width = parsedWidth * 2;
        height = parsedHeight * 2;
      }
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(pngDownloadErrorMessage);
  }

  const img = new Image();
  const svgBlob = new Blob([svgHtml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(pngDownloadErrorMessage));
      img.src = url;
    });

    ctx.fillStyle = canvasBackground;
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) {
          reject(new Error(pngDownloadErrorMessage));
          return;
        }
        resolve(pngBlob);
      }, 'image/png');
    });
    const pngUrl = URL.createObjectURL(blob);
    try {
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      URL.revokeObjectURL(pngUrl);
    }
  } finally {
    img.onload = null;
    img.onerror = null;
    img.src = '';
    URL.revokeObjectURL(url);
  }
}

function MermaidDownloadControls({
  svg,
  resolvedTheme,
}: {
  svg: string;
  resolvedTheme: ResolvedTheme;
}) {
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [pngDownloadBusy, setPngDownloadBusy] = useState(false);
  const menuRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!downloadOpen) return;
    function onClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setDownloadOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [downloadOpen]);

  useEffect(() => {
    if (downloadOpen) return;
    setDownloadError(null);
  }, [downloadOpen]);

  return (
    <span ref={menuRef} className="plan-mermaid-download-wrap">
      <button
        type="button"
        className="plan-mermaid-toolbar-btn"
        onClick={() => {
          setDownloadError(null);
          setDownloadOpen((p) => !p);
        }}
        title="Download diagram"
      >
        <DownloadIcon />
      </button>
      {downloadOpen && (
        <span className="plan-mermaid-download-menu">
          <button
            type="button"
            className="plan-mermaid-download-item"
            onClick={() => {
              setDownloadError(null);
              downloadSvg(svg, 'diagram.svg');
              setDownloadOpen(false);
            }}
          >
            Download SVG
          </button>
          <button
            type="button"
            className="plan-mermaid-download-item"
            disabled={pngDownloadBusy}
            aria-busy={pngDownloadBusy}
            onClick={() => {
              setDownloadError(null);
              setPngDownloadBusy(true);
              void downloadPng(svg, 'diagram.png', canvasBackgroundForTheme(resolvedTheme))
                .then(() => {
                  setDownloadOpen(false);
                })
                .catch((error) => {
                  setDownloadError(
                    error instanceof Error ? error.message : pngDownloadErrorMessage,
                  );
                })
                .finally(() => {
                  setPngDownloadBusy(false);
                });
            }}
          >
            {pngDownloadBusy ? 'Preparing PNG…' : 'Download PNG'}
          </button>
          {downloadError && (
            <output className="plan-mermaid-download-status" aria-live="polite">
              {downloadError}
            </output>
          )}
        </span>
      )}
    </span>
  );
}

function MermaidToolbar({
  svg,
  onExpand,
  resolvedTheme,
}: {
  svg: string;
  onExpand: () => void;
  resolvedTheme: ResolvedTheme;
}) {
  return (
    <span className="plan-mermaid-toolbar">
      <button
        type="button"
        className="plan-mermaid-toolbar-btn"
        onClick={onExpand}
        title="Expand diagram"
      >
        <ExpandIcon />
      </button>
      <MermaidDownloadControls svg={svg} resolvedTheme={resolvedTheme} />
    </span>
  );
}

const modalExitMs = 220;

function MermaidExpandedModal({
  svg,
  onClose,
  resolvedTheme,
}: {
  svg: string;
  onClose: () => void;
  resolvedTheme: ResolvedTheme;
}) {
  const [open, setOpen] = useState(false);
  const closeTimeoutRef = useRef<number | null>(null);
  const closeRequestedRef = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const handleClose = useCallback(() => {
    if (closeRequestedRef.current) return;
    closeRequestedRef.current = true;
    setOpen(false);
    closeTimeoutRef.current = window.setTimeout(() => {
      closeTimeoutRef.current = null;
      onClose();
    }, modalExitMs);
  }, [onClose]);

  useEffect(() => {
    const animationFrame = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(animationFrame);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
      }
    };
  }, []);

  // Native modal dialog: traps focus and makes the page inert; Escape arrives as `cancel`,
  // which runs the exit animation. Focus returns to the opener on unmount.
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.showModal();
    closeButtonRef.current?.focus();
    return () => {
      if (dialog?.open) dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-label="Expanded diagram"
      className="plan-mermaid-dialog"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClose={() => {
        // The browser can force-close on a repeated Escape without a cancel event.
        if (!closeRequestedRef.current) onClose();
      }}
      style={{
        background: 'rgba(0,0,0,0.55)',
        opacity: open ? 1 : 0,
        pointerEvents: open ? 'auto' : 'none',
        backdropFilter: open ? 'blur(4px)' : 'blur(0px)',
        transition: `opacity ${modalExitMs}ms ease, backdrop-filter 260ms ease`,
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className="relative w-full max-w-[90vw] max-h-[90vh] rounded-[14px] bg-surface border border-border shadow-[0_24px_50px_rgba(0,0,0,0.3)] overflow-auto"
        style={{
          opacity: open ? 1 : 0,
          transform: open ? 'scale(1)' : 'scale(0.95)',
          transition: `opacity ${modalExitMs}ms ease, transform 260ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
      >
        <div className="sticky top-0 right-0 z-10 flex justify-end p-3 gap-2">
          <MermaidDownloadControls svg={svg} resolvedTheme={resolvedTheme} />
          <button
            ref={closeButtonRef}
            type="button"
            className="plan-mermaid-toolbar-btn"
            onClick={handleClose}
            title="Close"
            aria-label="Close expanded diagram"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="flex items-center justify-center p-6 pt-0 plan-mermaid-expanded-svg">
          {/* SVG from Mermaid (trusted renderer) */}
          {/* oxlint-disable react/no-danger */}
          <div dangerouslySetInnerHTML={{ __html: svg }} />
          {/* oxlint-enable react/no-danger */}
        </div>
      </div>
    </dialog>
  );
}

export const MermaidDiagram = memo(function MermaidDiagram({
  code,
  className,
}: {
  code: string;
  className?: string | undefined;
}) {
  const { resolvedTheme } = useTheme();
  const source = useContext(PlanReadContext);
  const definition = code.replace(/\n$/, '');
  // Keep the current SVG visible while repainting a theme, never across edits or sessions.
  const input = useMemo(() => ({ source, definition }), [source, definition]);
  const [result, setResult] = useState<{
    input: typeof input;
    theme: ResolvedTheme;
    diagram?: Diagram;
    error?: string;
  }>();
  const current = result?.input === input ? result : undefined;
  const [expanded, setExpanded] = useState(false);

  useEffect(() => setExpanded(false), [input]);

  // Wait for React to remove the committed SVG, including any expanded copy, before reuse.
  useEffect(() => {
    return () => {
      if (current?.diagram && !document.getElementById(current.diagram.id)) {
        releaseFlowchart({ ...current.input, theme: current.theme }, current.diagram);
      }
    };
  }, [current]);

  useEffect(() => {
    const cached = takeFlowchart({ ...input, theme: resolvedTheme });
    if (cached) {
      setResult({ input, theme: resolvedTheme, diagram: cached });
      return;
    }

    let cancelled = false;
    async function run() {
      if (cancelled) return;
      try {
        const mermaid = (await import('mermaid')).default;
        if (cancelled) return;
        mermaid.initialize({
          startOnLoad: false,
          theme: resolvedTheme === 'dark' ? 'dark' : 'default',
          securityLevel: 'strict',
          // Each miss gets a fresh ID, so a retry cannot clean up a failed render's temporary SVG.
          suppressErrorRendering: true,
        });
        const id = nextMermaidDomId();
        const { svg, diagramType } = await mermaid.render(id, input.definition);
        if (cancelled) return;
        setResult({ input, theme: resolvedTheme, diagram: { id, svg, diagramType } });
      } catch (e) {
        if (cancelled) return;
        setExpanded(false);
        setResult({
          input,
          theme: resolvedTheme,
          error: e instanceof Error ? e.message : 'Invalid Mermaid diagram',
        });
      }
    }

    renderQueue = renderQueue.then(run);

    return () => {
      cancelled = true;
    };
  }, [input, resolvedTheme]);

  const svg = current?.diagram?.svg;
  const error = current?.error;
  const mergedClassName = [className, 'plan-mermaid-host'].filter(Boolean).join(' ');
  const expandedModal =
    expanded && svg && typeof document !== 'undefined'
      ? createPortal(
          <MermaidExpandedModal
            svg={svg}
            onClose={() => setExpanded(false)}
            resolvedTheme={resolvedTheme}
          />,
          document.body,
        )
      : null;

  if (error) {
    return (
      <code className={mergedClassName}>
        <span className="plan-mermaid-error">{error}</span>
      </code>
    );
  }

  if (!svg) {
    return (
      <code className={mergedClassName}>
        <span className="plan-mermaid-loading">Rendering diagram…</span>
      </code>
    );
  }

  return (
    <>
      <code className={mergedClassName}>
        <span className="plan-mermaid-container">
          {svg && (
            <MermaidToolbar
              svg={svg}
              onExpand={() => setExpanded(true)}
              resolvedTheme={resolvedTheme}
            />
          )}
          {/* SVG from Mermaid (trusted renderer) */}
          {/* oxlint-disable react/no-danger */}
          <span
            className="plan-mermaid-svg plan-mermaid-clickable"
            dangerouslySetInnerHTML={{ __html: svg ?? '' }}
            onClick={() => setExpanded(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setExpanded(true);
              }
            }}
            role="button"
            tabIndex={0}
            aria-label="Click to expand diagram"
          />
          {/* oxlint-enable react/no-danger */}
        </span>
      </code>
      {expandedModal}
    </>
  );
});
