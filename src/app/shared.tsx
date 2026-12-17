// ─── Shared utilities, UI components and small modals used across pages ───────
import React from "react";
import { createPortal } from "react-dom";
import { X, ArrowUpRight, ArrowDownRight, Package, Trash2, Eye, EyeOff, AlertTriangle, ShieldAlert, CircleCheck, Info, ChevronLeft, ChevronRight, Printer, FileDown } from "lucide-react";
import { getReorderUnits, hasUserRole, type Product, type StockStatus, type Transaction, type TxStatus, type TxType } from "./data";
import type { ReceiptSettings } from "./api";

// ─── Currency helpers ─────────────────────────────────────────────────────────
export const PESO = "\u20b1";
export const fmt = (n: number) =>
  `${PESO}${n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ─── Universal ConfirmDialog ──────────────────────────────────────────────────
// In TrackHub mode: directly morphs the TrackHub Dynamic Island into the confirm card.
// No background blur, no disconnected floating scrim over the island.
export interface IslandConfirmConfig {
  id: string;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "info";
  icon?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

type ConfirmListener = (config: IslandConfirmConfig | null) => void;
const confirmListeners = new Set<ConfirmListener>();
let currentConfirmConfig: IslandConfirmConfig | null = null;

export function registerIslandConfirm(config: IslandConfirmConfig) {
  currentConfirmConfig = config;
  confirmListeners.forEach(l => l(config));
}

export function unregisterIslandConfirm(id: string) {
  if (currentConfirmConfig?.id === id) {
    currentConfirmConfig = null;
    confirmListeners.forEach(l => l(null));
  }
}

export function useIslandConfirm() {
  const [config, setConfig] = React.useState<IslandConfirmConfig | null>(currentConfirmConfig);
  React.useEffect(() => {
    confirmListeners.add(setConfig);
    return () => { confirmListeners.delete(setConfig); };
  }, []);
  return config;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel  = "Cancel",
  variant      = "danger",
  icon,
  onConfirm,
  onCancel,
  forceModal   = false,
}: {
  title:        string;
  message:      React.ReactNode;
  confirmLabel?: string;
  cancelLabel?:  string;
  variant?:     "danger" | "warning" | "info";
  icon?:        React.ReactNode;
  onConfirm:    () => void;
  onCancel:     () => void;
  /** When true, always renders as a centered modal overlay regardless of nav mode.
   *  Use this when the dialog is triggered from inside another modal. */
  forceModal?:  boolean;
}) {
  const colors = {
    danger:  { ring: "bg-red-500/15 text-red-400",    btn: "bg-red-600 hover:bg-red-500 text-white shadow-md shadow-red-600/30",       dot: "text-red-400",   accent: "#ef4444" },
    warning: { ring: "bg-amber-500/15 text-amber-400", btn: "bg-amber-500 hover:bg-amber-400 text-white shadow-md shadow-amber-500/30",   dot: "text-amber-400", accent: "#f59e0b" },
    info:    { ring: "bg-blue-500/15 text-blue-400",   btn: "bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-600/30", dot: "text-blue-400", accent: "#2563eb" },
  }[variant];

  const isIslandMode = React.useMemo(() => {
    if (forceModal) return false;
    try { return (localStorage.getItem("st_nav_mode") ?? "island") === "island"; }
    catch { return true; }
  }, [forceModal]);

  const id = React.useId();

  // Stable refs for ALL props — prevents the registration effect from re-firing
  // when callers pass new JSX/object/function references on every render.
  const onConfirmRef   = React.useRef(onConfirm);
  const onCancelRef    = React.useRef(onCancel);
  const messageRef     = React.useRef(message);
  const titleRef       = React.useRef(title);
  const confirmLabelRef = React.useRef(confirmLabel);
  const cancelLabelRef  = React.useRef(cancelLabel);
  const variantRef     = React.useRef(variant);
  const iconRef        = React.useRef(icon);
  React.useLayoutEffect(() => {
    onConfirmRef.current    = onConfirm;
    onCancelRef.current     = onCancel;
    messageRef.current      = message;
    titleRef.current        = title;
    confirmLabelRef.current = confirmLabel;
    cancelLabelRef.current  = cancelLabel;
    variantRef.current      = variant;
    iconRef.current         = icon;
  });

  React.useEffect(() => {
    if (isIslandMode) {
      registerIslandConfirm({
        id,
        // All values proxied through refs — effect runs once on mount only
        get title()        { return titleRef.current; },
        get message()      { return messageRef.current; },
        get confirmLabel() { return confirmLabelRef.current; },
        get cancelLabel()  { return cancelLabelRef.current; },
        get variant()      { return variantRef.current; },
        get icon()         { return iconRef.current; },
        onConfirm: () => onConfirmRef.current(),
        onCancel:  () => onCancelRef.current(),
      });
      return () => unregisterIslandConfirm(id);
    }
  // All props intentionally omitted — proxied via stable refs above
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isIslandMode]);

  // Close on Escape for non-island mode
  React.useEffect(() => {
    if (isIslandMode) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onCancelRef.current(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isIslandMode]);

  // In TrackHub mode, the dialog is natively embedded inside the TrackHub island (no blur, no detached overlay)
  if (isIslandMode) {
    return null;
  }

  // ── Sidebar mode: clean centered modal without heavy background blur ────────
  return (
    <div data-st-confirm="true" className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      {/* Clean backdrop without blur */}
      <div className="absolute inset-0 bg-black/40 st-overlay-in" onClick={onCancel} />
      <div data-st-modal-panel="true" className="relative bg-card border border-border rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center space-y-4 st-modal-in">
        <div className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto ${colors.ring}`}>
          {icon ?? <AlertTriangle size={26} className={colors.dot} />}
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-bold text-foreground">{title}</h3>
          <div className="text-sm text-muted-foreground leading-relaxed">{message}</div>
        </div>
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onCancel}
            className="flex-1 py-2.5 border border-border rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all st-btn-ghost">
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm}
            className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all st-btn ${colors.btn}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PrintPreviewDialog({
  open,
  title,
  targetId,
  onClose,
  onPrint,
}: {
  open: boolean;
  title: string;
  targetId: string;
  onClose: () => void;
  onPrint: () => void;
}) {
  const previewRef = React.useRef<HTMLDivElement>(null);
  const [savingPdf, setSavingPdf] = React.useState(false);
  const [actionStatus, setActionStatus] = React.useState<{ message: string; error: boolean } | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const target = document.getElementById(targetId);
    if (!target) {
      previewRef.current?.replaceChildren(document.createTextNode("Unable to load the print preview. Close this window and try again."));
      return;
    }

    const preview = target.cloneNode(true) as HTMLElement;
    preview.removeAttribute("id");
    preview.querySelectorAll(".no-print, style").forEach(element => element.remove());
    preview.style.height = "auto";
    preview.style.maxHeight = "none";
    preview.style.overflow = "visible";
    preview.style.position = "static";
    preview.style.width = "100%";
    preview.style.flex = "none";

    previewRef.current?.replaceChildren(preview);
    preview.querySelectorAll<HTMLElement>("*").forEach(element => {
      const style = window.getComputedStyle(element);
      if (style.overflowX !== "visible" || style.overflowY !== "visible") {
        element.style.overflow = "visible";
        element.style.maxHeight = "none";
      }
    });
    return () => previewRef.current?.replaceChildren();
  }, [open, targetId]);

  React.useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  React.useEffect(() => {
    if (open) setActionStatus(null);
  }, [open]);

  const handleSavePdf = async () => {
    setActionStatus(null);
    const smarttrack = window.smarttrack;
    if (!smarttrack?.isElectron) {
      onPrint();
      return;
    }

    if (!smarttrack.saveAsPdf) {
      setActionStatus({ message: "PDF export is unavailable in this desktop app version.", error: true });
      return;
    }

    setSavingPdf(true);
    try {
      const documentTitle = title.replace(/\s+preview$/i, "").trim() || "SmartTrack Report";
      const result = await smarttrack.saveAsPdf(documentTitle);
      if (result.canceled) return;
      if (!result.filePath) throw new Error("The PDF was not saved.");
      setActionStatus({ message: `PDF saved to ${result.filePath}`, error: false });
    } catch (error) {
      console.error("PDF export failed:", error);
      setActionStatus({
        message: error instanceof Error ? `Could not save PDF: ${error.message}` : "Could not save PDF.",
        error: true,
      });
    } finally {
      setSavingPdf(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <div className="st-print-preview-dialog fixed inset-0 z-[10001] flex flex-col bg-slate-950/70 p-3 sm:p-5">
      <style>{`
        @media print { .st-print-preview-dialog { display: none !important; } }
        .st-print-preview-content .st-page-shell,
        .st-print-preview-content .st-page-fixed-body,
        .st-print-preview-content .st-page-scroll-body,
        .st-print-preview-content .st-page-passthrough {
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          overflow: visible !important;
        }
        .st-print-preview-content [class~="flex-1"] {
          flex: initial !important;
          min-height: 0 !important;
        }
        .st-print-preview-content [data-table-scroll="fixed"] {
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          overflow: visible !important;
        }
      `}</style>
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close print preview" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="st-print-preview-title"
        className="relative z-10 mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-card shadow-2xl"
      >
        <header className="flex flex-shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
          <div>
            <h2 id="st-print-preview-title" className="text-sm font-bold text-foreground">{title}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {window.smarttrack?.isElectron
                ? "Review the document below before printing. The printer dialog may not include its own preview."
                : "Print opens the print dialog. To save a PDF, choose Save as PDF there."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted/50">
              Close
            </button>
            <button type="button" onClick={() => void handleSavePdf()} disabled={savingPdf}
              className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-bold text-foreground hover:bg-muted/50 disabled:cursor-wait disabled:opacity-60">
              <FileDown size={13} /> {savingPdf ? "Saving PDF..." : "Save as PDF"}
            </button>
            <button type="button" onClick={onPrint} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground hover:opacity-90">
              <Printer size={13} /> Print
            </button>
          </div>
        </header>
        {actionStatus && (
          <p role="status" aria-live="polite" className={`border-b border-border px-4 py-2 text-xs sm:px-6 ${actionStatus.error ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
            {actionStatus.message}
          </p>
        )}
        <div className="st-print-preview-content flex-1 overflow-y-auto bg-muted/60 p-3 sm:p-6">
          <div className="mx-auto min-h-full w-full max-w-[210mm] bg-white p-4 text-slate-900 shadow-xl sm:p-8">
            <div ref={previewRef} />
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export function PesoIcon({ size, style }: { size?: number; style?: React.CSSProperties }) {
  return <span style={{ ...style, fontSize: size, lineHeight: 1 }}>{PESO}</span>;
}

// ─── Logic helpers ────────────────────────────────────────────────────────────
export function computeStatus(stock: number, reorderPacks: number, unitsPerPack = 1): StockStatus {
  if (stock <= 0) return "out_of_stock";
  const reorder = reorderPacks * Math.max(1, unitsPerPack);
  if (stock < reorder * 0.4) return "critical";
  if (stock < reorder) return "low";
  if (stock < reorder * 1.5) return "moderate";
  return "good";
}

export function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join("");
}

export function nowDateStr() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  return `${mm}/${dd}/${yyyy} ${hh}:${min}`;
}

export function staffAbbrev(name: string) {
  return name
    .split(" ")
    .map((w, i) => (i === 0 ? w[0] + "." : w))
    .join(" ");
}

// ─── SVG Charts ───────────────────────────────────────────────────────────────
export const SvgAreaChart = React.memo(function SvgAreaChart({
  data,
  lines,
  yFormatter = (v: number) => String(v),
  xTickInterval = 1,
}: {
  data: Record<string, any>[];
  lines: { key: string; color: string; name: string; axis?: "left" | "right" }[];
  yFormatter?: (v: number) => string;
  xTickInterval?: number;
}) {
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);

  const W = 500; const H = 200;
  const hasRightAxis = lines.some(line => line.axis === "right");
  const pad = { t: 8, r: hasRightAxis ? 42 : 8, b: 24, l: 46 };
  const cw = W - pad.l - pad.r; const ch = H - pad.t - pad.b;

  const geometry = React.useMemo(() => {
    if (!data || data.length === 0) return null;
    const maxForAxis = (axis: "left" | "right") => Math.max(
      ...data.flatMap(d => lines
        .filter(line => (line.axis ?? "left") === axis)
        .map(line => Number(d[line.key]) || 0)),
      1
    ) * 1.08;
    const leftMax = maxForAxis("left");
    const rightMax = hasRightAxis ? maxForAxis("right") : leftMax;
    const xs = (i: number) => data.length === 1 ? pad.l + cw / 2 : pad.l + (i / (data.length - 1)) * cw;
    const ys = (v: number, axis: "left" | "right" = "left") =>
      pad.t + ch - (v / (axis === "right" ? rightMax : leftMax)) * ch;

    const linePaths = lines.map(line => {
      const axis = line.axis ?? "left";
      const pts = data.map((d, i) => [xs(i), ys(Number(d[line.key]) || 0, axis)] as [number, number]);
      const linePts = pts.map(p => p.join(",")).join(" ");
      const areaPts = [`${xs(0)},${pad.t + ch}`, ...pts.map(p => p.join(",")), `${xs(data.length - 1)},${pad.t + ch}`].join(" ");
      return { key: line.key, color: line.color, name: line.name, axis, linePts, areaPts };
    });

    const hitAreas = data.map((d, i) => {
      const tooltipWidth = 132;
      const tooltipHeight = 22 + lines.length * 15;
      const tooltipX = Math.max(2, Math.min(W - tooltipWidth - 2, xs(i) + 10));
      const tooltipAnchorY = Math.min(...lines.map(line =>
        ys(Number(d[line.key]) || 0, line.axis ?? "left")
      ));
      const tooltipY = Math.max(2, Math.min(H - tooltipHeight - 2, tooltipAnchorY - tooltipHeight / 2));
      const hoverWidth = data.length === 1 ? cw : i === 0 ? (xs(1) - xs(0)) / 2 : i === data.length - 1 ? (xs(i) - xs(i - 1)) / 2 : (xs(i + 1) - xs(i - 1)) / 2;
      const hoverX = i === 0 ? pad.l : (xs(i - 1) + xs(i)) / 2;
      return { d, i, tooltipWidth, tooltipHeight, tooltipX, tooltipY, hoverWidth, hoverX };
    });

    return { leftMax, rightMax, linePaths, hitAreas, xs };
  }, [data, lines, hasRightAxis, pad.l, pad.t, cw, ch]);

  // Handle empty or single data point
  if (!geometry) {
    return (
      <div className="w-full h-full flex items-center justify-center text-sm text-muted-foreground">
        No data available
      </div>
    );
  }

  const { leftMax, rightMax, linePaths, hitAreas, xs } = geometry;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full" style={{ overflow: "visible" }}>
      {[0, 0.25, 0.5, 0.75, 1].map(t => {
        const y = pad.t + t * ch;
        return (
          <g key={t}>
            <line x1={pad.l} y1={y} x2={W - pad.r} y2={y} stroke="currentColor" strokeOpacity={0.06} strokeDasharray="3 3" />
            <text x={pad.l - 4} y={y + 3} textAnchor="end" fontSize={9} fill="currentColor" opacity={0.45}>{yFormatter(leftMax * (1 - t))}</text>
            {hasRightAxis && (
              <text x={W - pad.r + 5} y={y + 3} textAnchor="start" fontSize={9} fill="currentColor" opacity={0.45}>
                {yFormatter(rightMax * (1 - t))}
              </text>
            )}
          </g>
        );
      })}
      {data.map((d, i) => (i % Math.max(1, xTickInterval) === 0 || i === data.length - 1) && (
        <text key={String(d.day ?? d.month ?? i)} x={xs(i)} y={H - 5} textAnchor="middle" fontSize={10} fill="currentColor" opacity={0.55}>{d.day ?? d.month}</text>
      ))}
      {linePaths.map(lp => (
        <g key={lp.key}>
          <polygon points={lp.areaPts} fill={lp.color} fillOpacity={0.1} />
          <polyline points={lp.linePts} fill="none" stroke={lp.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        </g>
      ))}
      {hitAreas.map(({ d, i, tooltipWidth, tooltipHeight, tooltipX, tooltipY, hoverWidth, hoverX }) => (
        <g key={`hover-${String(d.day ?? d.month ?? i)}`}>
          <rect
            x={hoverX}
            y={pad.t}
            width={hoverWidth}
            height={ch}
            fill="transparent"
            onMouseEnter={() => setHoveredIndex(i)}
            onMouseLeave={() => setHoveredIndex(null)}
          />
          {hoveredIndex === i && (
            <g pointerEvents="none">
              <rect x={tooltipX} y={tooltipY} width={tooltipWidth} height={tooltipHeight} rx={6} fill="var(--card)" stroke="var(--border)" />
              <text x={tooltipX + 8} y={tooltipY + 15} fontSize={10} fontWeight={700} fill="currentColor">{d.month ?? d.day ?? `Point ${i + 1}`}</text>
              {lines.map((line, lineIndex) => (
                <text key={line.key} x={tooltipX + 8} y={tooltipY + 30 + lineIndex * 15} fontSize={9} fill={line.color}>
                  {line.name}: {yFormatter(Number(d[line.key]) || 0)}
                </text>
              ))}
            </g>
          )}
        </g>
      ))}
    </svg>
  );
});

export function SvgBarChart({ data }: { data: { name: string; sold: number }[] }) {
  if (data.length === 0) {
    return <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">No sales recorded yet.</div>;
  }
  const W = 280; const H = 210;
  const pad = { t: 4, r: 12, b: 4, l: 82 };
  const cw = W - pad.l - pad.r; const ch = H - pad.t - pad.b;
  const maxV = Math.max(...data.map(d => d.sold)) * 1.1;
  const rowH = ch / data.length;
  const barH = Math.min(rowH * 0.55, 18);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full">
      {data.map((d, i) => {
        const y = pad.t + i * rowH + (rowH - barH) / 2;
        const bw = (d.sold / maxV) * cw;
        return (
          <g key={d.name}>
            <text x={pad.l - 6} y={y + barH / 2 + 3.5} textAnchor="end" fontSize={10} fill="currentColor" opacity={0.6}>
              <title>{d.name}</title>{d.name.length > 13 ? `${d.name.slice(0, 12)}…` : d.name}
            </text>
            <rect
              x={pad.l}
              y={y}
              width={bw}
              height={barH}
              rx={3}
              fill="#2563eb"
              fillOpacity={0.8}
              className="st-svg-bar-fill"
              style={{ animationDelay: `${Math.min(i * 45, 270)}ms` }}
            />
            <text
              x={pad.l + bw + 4}
              y={y + barH / 2 + 3.5}
              fontSize={9}
              fill="currentColor"
              opacity={0.45}
              className="st-fade-in"
              style={{ animationDelay: `${Math.min(i * 45 + 140, 410)}ms` }}
            >
              {d.sold}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// ─── Base UI components ───────────────────────────────────────────────────────
export function FieldInput({
  label, type = "text", value, onChange, placeholder, required, min, step, helperText, autoFocus, readOnly, onKeyDown, list,
}: {
  label: string; type?: string; value: string | number; onChange: (v: string) => void;
  placeholder?: string; required?: boolean; min?: number; step?: number; helperText?: string;
  autoFocus?: boolean; readOnly?: boolean; onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void; list?: string;
}) {
  return (
    <div>
      <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">{label}</label>
      <input
        type={type} value={value} onChange={e => onChange(e.target.value)} autoFocus={autoFocus} readOnly={readOnly} onKeyDown={onKeyDown} list={list}
        placeholder={placeholder} required={required} min={min} step={step}
        className="w-full bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
      />
      {helperText && <p className="text-[10px] text-muted-foreground mt-1">{helperText}</p>}
    </div>
  );
}

export function FieldSelect({
  label, value, onChange, options, required, roleLabels, placeholder,
}: {
  label: string; value: string; onChange: (v: string) => void; options: string[]; required?: boolean;
  roleLabels?: Record<string, string>;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">{label}</label>
      <select
        value={value} onChange={e => onChange(e.target.value)} required={required}
        className="app-select w-full bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
      >
        {/* Placeholder option — visible only when nothing is selected, hidden in the open dropdown */}
        {placeholder !== undefined && (
          <option value="" disabled hidden={value !== ""}>{placeholder}</option>
        )}
        {!placeholder && <option value="">Select</option>}
        {options.map(o => <option key={o} value={o}>{roleLabels?.[o] ?? o}</option>)}
      </select>
    </div>
  );
}

// ─── Help & Guide Popover (?) ────────────────────────────────────────────────
export function InfoTip({
  title,
  lines,
  color = "default",
  trigger,
}: {
  title: string;
  lines: (string | { label: string; value: string })[];
  color?: "default" | "emerald" | "sky" | "amber";
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const [coords, setCoords] = React.useState<{ top: number; left: number; placeAbove: boolean } | null>(null);

  const updateCoords = React.useCallback(() => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const width = Math.min(336, window.innerWidth - 32);
    let left = rect.left + rect.width / 2 - width / 2;
    if (left < 16) left = 16;
    if (left + width > window.innerWidth - 16) {
      left = window.innerWidth - 16 - width;
    }
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < 260 && rect.top > 260;
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8;
    setCoords({ top, left, placeAbove });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    updateCoords();

    let rafId = 0;
    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updateCoords();
      });
    };
    window.addEventListener("scroll", scheduleUpdate, { capture: true, passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    function handleClick(e: MouseEvent) {
      const target = e.target as Node;
      if (
        ref.current && !ref.current.contains(target) &&
        popoverRef.current && !popoverRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleUpdate, true);
      window.removeEventListener("resize", scheduleUpdate);
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, updateCoords]);

  const tone = {
    default: {
      trigger: "ring-1 ring-border/80 bg-muted/60 text-muted-foreground hover:text-primary hover:bg-primary/10 hover:ring-primary/40",
      badge: "bg-primary/10 text-primary ring-1 ring-primary/15 dark:bg-primary/15 dark:ring-primary/25",
    },
    emerald: {
      trigger: "ring-1 ring-emerald-300/80 dark:ring-emerald-700/80 text-emerald-600 dark:text-emerald-400 bg-emerald-50/90 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70",
      badge: "bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-500/20",
    },
    sky: {
      trigger: "ring-1 ring-sky-300/80 dark:ring-sky-700/80 text-sky-600 dark:text-sky-400 bg-sky-50/90 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70",
      badge: "bg-sky-500/10 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 ring-1 ring-sky-500/20",
    },
    amber: {
      trigger: "ring-1 ring-amber-300/80 dark:ring-amber-700/80 text-amber-600 dark:text-amber-400 bg-amber-50/90 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/70",
      badge: "bg-amber-500/10 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/20",
    },
  }[color];

  const segments = React.useMemo(() => {
    const out: Array<
      | { kind: "text"; text: string; isLead: boolean }
      | { kind: "group"; rows: { label: string; value: string }[] }
    > = [];
    lines.forEach((line, idx) => {
      if (typeof line === "string") {
        out.push({ kind: "text", text: line, isLead: idx === 0 });
      } else {
        const prev = out[out.length - 1];
        if (prev && prev.kind === "group") {
          prev.rows.push(line);
        } else {
          out.push({ kind: "group", rows: [line] });
        }
      }
    });
    return out;
  }, [lines]);

  return (
    <div ref={ref} className="relative inline-flex items-center">
      {trigger ? (
        <div onClick={() => setOpen(v => !v)} className="cursor-pointer inline-flex items-center">
          {trigger}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          className={`inline-flex h-5 w-5 items-center justify-center rounded-full transition-transform duration-150 cursor-pointer shadow-2xs hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${tone.trigger}`}
          aria-label={`Information: ${title}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          title="Click for guide and information"
        >
          <Info size={13.5} strokeWidth={2.4} className="shrink-0" />
        </button>
      )}
      {open && coords && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={title}
          style={{
            position: "fixed",
            top: coords.placeAbove ? undefined : `${coords.top}px`,
            bottom: coords.placeAbove ? `${window.innerHeight - coords.top}px` : undefined,
            left: `${coords.left}px`,
            zIndex: 99999,
          }}
          className="st-glass-popover font-sans antialiased w-[min(21rem,calc(100vw-2rem))] rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-[0_18px_48px_-12px_rgba(15,23,42,0.22),0_4px_16px_-4px_rgba(15,23,42,0.08)] dark:shadow-[0_20px_54px_-12px_rgba(0,0,0,0.68)] st-dropdown-in text-left"
        >
          <div className="flex items-center justify-between gap-2.5 pb-2.5 border-b border-border/50">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${tone.badge}`}>
                <Info size={13} strokeWidth={2.25} />
              </span>
              <p className="text-[13px] font-semibold tracking-tight text-foreground leading-snug">
                {title}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X size={12.5} strokeWidth={2.25} />
            </button>
          </div>
          <div className="space-y-2.5 max-h-68 overflow-y-auto pr-0.5">
            {segments.map((seg, i) =>
              seg.kind === "text" ? (
                <p
                  key={i}
                  className={
                    seg.isLead
                      ? "text-[12px] text-foreground/85 leading-[1.52] font-normal"
                      : "text-[11.5px] text-muted-foreground leading-[1.5] font-normal"
                  }
                >
                  {seg.text}
                </p>
              ) : (
                <div
                  key={i}
                  className="st-glass-inset rounded-xl border border-border/60 bg-muted/35 dark:bg-white/[0.04] divide-y divide-border/50 overflow-hidden"
                >
                  {seg.rows.map((row, j) => {
                    const isCompact =
                      row.label.length <= 16 &&
                      row.value.length <= 24 &&
                      row.label.length + row.value.length <= 34;
                    return isCompact ? (
                      <div key={j} className="flex items-baseline justify-between gap-3 px-3 py-2">
                        <span className="text-[11.5px] font-medium text-muted-foreground shrink-0">{row.label}</span>
                        <span className="text-[12px] font-semibold text-foreground text-right tabular-nums">{row.value}</span>
                      </div>
                    ) : (
                      <div key={j} className="px-3 py-2.5 space-y-0.5">
                        <div className="text-[11.5px] font-semibold text-foreground leading-snug">{row.label}</div>
                        <div className="text-[11.5px] font-normal text-muted-foreground leading-[1.48]">{row.value}</div>
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

function parseNumericMetric(raw: string): { prefix: string; number: number; decimals: number; suffix: string } | null {
  const trimmed = raw.trim();
  const match = /^([^\d]*?)(-?[\d,]+(?:\.\d+)?)(.*)$/.exec(trimmed);
  if (!match) return null;
  const [, prefix, rawNumber, suffix] = match;
  if (/\d/.test(suffix)) return null;
  const parsed = Number(rawNumber.replace(/,/g, ""));
  if (!Number.isFinite(parsed)) return null;
  const decimals = rawNumber.includes(".") ? rawNumber.split(".")[1].length : 0;
  return { prefix, number: parsed, decimals, suffix };
}

const enPhNumberFormatters = new Map<number, Intl.NumberFormat>();
function getEnPhFormatter(decimals: number): Intl.NumberFormat {
  let formatter = enPhNumberFormatters.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-PH", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    enPhNumberFormatters.set(decimals, formatter);
  }
  return formatter;
}

/**
 * Lightweight GPU-friendly KPI number roll-up on live updates (240ms ease-out).
 * Renders immediately on initial mount to keep page transitions at 60fps.
 */
export function AnimatedMetricText({ value, className }: { value: string; className?: string }) {
  const [rendered, setRendered] = React.useState(value);
  const currentNumRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    const parsed = parseNumericMetric(value);
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!parsed || reduced || currentNumRef.current === null) {
      currentNumRef.current = parsed?.number ?? null;
      setRendered(value);
      return;
    }

    const from = currentNumRef.current;
    const to = parsed.number;
    if (Math.abs(to - from) < 0.005) {
      currentNumRef.current = to;
      setRendered(value);
      return;
    }

    const duration = 220;
    const startTime = performance.now();
    const formatter = getEnPhFormatter(parsed.decimals);
    let rafId = 0;

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const val = from + (to - from) * eased;
      currentNumRef.current = val;

      if (progress >= 1) {
        currentNumRef.current = to;
        setRendered(value);
        return;
      }

      setRendered(`${parsed.prefix}${formatter.format(val)}${parsed.suffix}`);
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [value]);

  return <span className={className}>{rendered}</span>;
}

export interface SegmentedTabItem<T extends string = string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
}

/**
 * Apple-style sliding segmented control / underline tabs with zero layout thrash.
 * Uses offsetLeft/offsetWidth only on change/resize and transforms on the GPU layer.
 */
export function SegmentedTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = "pill",
  tone = "card",
  size = "md",
  fullWidth = false,
  wrap = false,
  className = "",
  buttonClassName = "",
}: {
  items: readonly SegmentedTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  variant?: "pill" | "underline";
  tone?: "card" | "primary";
  size?: "sm" | "md";
  fullWidth?: boolean;
  wrap?: boolean;
  className?: string;
  buttonClassName?: string;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const btnRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const [animateIndicator, setAnimateIndicator] = React.useState(false);
  const [indicator, setIndicator] = React.useState({ left: 0, top: 0, width: 0, height: 0, ready: false });

  const itemsKey = items.map(item => String(item.id)).join("|");

  React.useEffect(() => {
    const frame = window.requestAnimationFrame(() => setAnimateIndicator(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  React.useLayoutEffect(() => {
    const measure = () => {
      const btn = btnRefs.current[value];
      if (!btn) {
        setIndicator(prev => (prev.ready ? { ...prev, ready: false } : prev));
        return;
      }
      const left = btn.offsetLeft;
      const top = btn.offsetTop;
      const width = btn.offsetWidth;
      const height = btn.offsetHeight;
      setIndicator(prev =>
        prev.ready && prev.left === left && prev.top === top && prev.width === width && prev.height === height
          ? prev
          : { left, top, width, height, ready: width > 0 }
      );
    };

    measure();

    const node = containerRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        measure();
      });
    });
    ro.observe(node);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [value, itemsKey]);

  const isUnderline = variant === "underline";
  const baseTrackClass = isUnderline
    ? `relative flex items-center gap-5 border-b border-border/80 ${className}`
    : `relative ${fullWidth ? "flex w-full" : "inline-flex"} ${wrap ? "flex-wrap" : ""} items-center gap-1 rounded-xl border border-slate-300/75 dark:border-white/12 bg-slate-200/85 dark:bg-[#08101d] p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_1px_3px_rgba(0,0,0,0.45)] ${className}`;

  return (
    <div ref={containerRef} role="tablist" aria-label={ariaLabel} className={baseTrackClass}>
      {indicator.ready && (
        <span
          aria-hidden="true"
          className={
            isUnderline
              ? "pointer-events-none absolute -bottom-[1px] left-0 h-[3px] rounded-full bg-primary shadow-[0_1px_8px_rgba(37,99,235,0.42)] motion-reduce:transition-none"
              : `pointer-events-none absolute top-0 left-0 rounded-lg motion-reduce:transition-none ${
                  tone === "primary"
                    ? "bg-primary border border-primary/90 shadow-[0_2px_10px_rgba(37,99,235,0.34)]"
                    : "bg-white dark:bg-[#1a3154] border border-blue-500/35 dark:border-blue-400/55 shadow-[0_2px_8px_-1px_rgba(37,99,235,0.18),0_1px_3px_rgba(15,23,42,0.12)] dark:shadow-[0_2px_10px_rgba(37,99,235,0.28),0_1px_2px_rgba(0,0,0,0.45)]"
                }`
          }
          style={
            isUnderline
              ? {
                  width: `${indicator.width}px`,
                  transform: `translate3d(${indicator.left}px, 0, 0)`,
                  transition: animateIndicator
                    ? "transform 250ms cubic-bezier(0.22, 1.12, 0.36, 1), width 220ms cubic-bezier(0.16, 1, 0.3, 1)"
                    : "none",
                }
              : {
                  width: `${indicator.width}px`,
                  height: `${indicator.height}px`,
                  transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
                  transition: animateIndicator
                    ? "transform 250ms cubic-bezier(0.22, 1.12, 0.36, 1), width 220ms cubic-bezier(0.16, 1, 0.3, 1)"
                    : "none",
                }
          }
        />
      )}
      {items.map(item => {
        const isActive = item.id === value;
        const fallbackActiveBg = !indicator.ready
          ? tone === "primary"
            ? "bg-primary text-primary-foreground shadow-sm"
            : "bg-white dark:bg-[#1a3154] text-blue-700 dark:text-blue-100 shadow-xs border border-blue-500/30"
          : "";
        const activeTextClass = isUnderline
          ? "font-semibold text-primary"
          : tone === "primary"
            ? "text-primary-foreground"
            : "text-blue-700 dark:text-blue-100";
        const idleClass = isUnderline
          ? "font-medium text-muted-foreground hover:text-foreground"
          : "text-slate-600 dark:text-slate-400 hover:text-foreground";
        const pillSizeClass = size === "sm"
          ? "rounded-lg px-2.5 py-1 text-[11px] font-semibold"
          : "rounded-lg px-3 py-1.5 text-xs font-semibold";

        return (
          <button
            key={item.id}
            ref={el => { btnRefs.current[item.id] = el; }}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed ${
              fullWidth ? "flex-1" : ""
            } ${
              isUnderline
                ? `px-0.5 py-3 text-sm ${isActive ? activeTextClass : idleClass}`
                : `${pillSizeClass} ${isActive ? `${activeTextClass} ${fallbackActiveBg}` : idleClass}`
            } ${buttonClassName}`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}

export function Modal({
  title, onClose, children, wide, compact = false, maxWidthClass, hideCloseButton = false, closeOnOverlay = true,
}: {
  title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; compact?: boolean; maxWidthClass?: string; hideCloseButton?: boolean; closeOnOverlay?: boolean;
}) {
  const modalRef = React.useRef<HTMLDivElement>(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  React.useEffect(() => {
    if (hideCloseButton) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (currentConfirmConfig !== null || document.querySelector('[data-st-confirm="true"]')) return;
      const openModals = document.querySelectorAll('[data-st-modal="true"]');
      if (openModals.length === 0 || openModals[openModals.length - 1] !== modalRef.current) return;
      onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hideCloseButton]);

  return (
    <div ref={modalRef} data-st-modal="true" className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 sm:items-center sm:pt-4">
      <div className="absolute inset-0 bg-black/50 st-overlay-in" onClick={closeOnOverlay ? onClose : undefined} />
      <div data-st-modal-panel="true" className={`relative bg-card border border-border/80 ring-1 ring-black/[0.04] dark:ring-white/[0.08] rounded-2xl shadow-[0_24px_60px_-15px_rgba(15,23,42,0.22),0_10px_25px_-5px_rgba(0,0,0,0.08)] w-full ${maxWidthClass ?? (wide ? compact ? "max-w-4xl" : "max-w-6xl" : "max-w-md")} max-h-[90vh] flex flex-col overflow-hidden st-modal-in`}>
        <div data-st-modal-header="true" className="flex items-center justify-between px-6 py-4 border-b border-border/60 flex-shrink-0 bg-card">
          <h2 className="text-sm font-bold text-foreground">{title}</h2>
          {!hideCloseButton && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              title="Close (Esc)"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors st-btn-ghost"
            >
              <X size={15} />
            </button>
          )}
        </div>
        <div className="p-6 overflow-y-auto space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function DeleteConfirmModal({
  product, onClose, onConfirm,
}: {
  product: Product; onClose: () => void; onConfirm: () => void;
}) {
  return (
    <ConfirmDialog
      title="Delete Product?"
      message={
        <span>
          Move <span className="font-semibold text-foreground">{product.name}</span> to the recycle bin?
          You can restore it within 30 days.
        </span>
      }
      confirmLabel="Delete Product"
      cancelLabel="Cancel"
      variant="danger"
      onConfirm={onConfirm}
      onCancel={onClose}
    />
  );
}

export function StockBadge({ status, expiredQty }: { status: StockStatus; expiredQty?: number }) {
  const cls: Record<StockStatus, string> = {
    out_of_stock: "bg-red-500/10 text-red-700 border-red-200/80 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/30",
    good: "bg-teal-500/10 text-teal-700 border-teal-200/80 dark:bg-teal-500/20 dark:text-teal-300 dark:border-teal-500/30",
    moderate: "bg-amber-500/10 text-amber-700 border-amber-200/80 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/30",
    low: "bg-orange-500/10 text-orange-700 border-orange-200/80 dark:bg-orange-500/20 dark:text-orange-300 dark:border-orange-500/30",
    critical: "bg-rose-500/10 text-rose-700 border-rose-200/80 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30",
  };
  const label = status === "out_of_stock" ? "Out of Stock" : status.charAt(0).toUpperCase() + status.slice(1);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold tracking-wide border shadow-2xs ${cls[status]}`}>{label}</span>
      {expiredQty != null && expiredQty > 0 && (
        <span className="inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold tracking-wide border bg-purple-500/10 text-purple-700 border-purple-200/80 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/30 shadow-2xs">
          ⚠ Expired stock
        </span>
      )}
    </span>
  );
}

export function TxBadge({ status }: { status: TxStatus }) {
  return <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold tracking-wide border bg-teal-500/10 text-teal-700 border-teal-200/80 dark:bg-teal-500/20 dark:text-teal-300 dark:border-teal-500/30 shadow-2xs">Completed</span>;
}

export function TxTypeBadge({ type }: { type: TxType }) {
  const cfg: Record<TxType, { label: string; cls: string }> = {
    sale: { label: "Sale", cls: "bg-blue-500/10 text-blue-700 border-blue-200/80 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/30" },
    return: { label: "Return", cls: "bg-orange-500/10 text-orange-700 border-orange-200/80 dark:bg-orange-500/20 dark:text-orange-300 dark:border-orange-500/30" },
    adjustment: { label: "Adjustment", cls: "bg-slate-500/10 text-slate-700 border-slate-200/80 dark:bg-slate-500/20 dark:text-slate-300 dark:border-slate-500/30" },
  };
  const { label, cls } = cfg[type];
  return <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold tracking-wide border shadow-2xs ${cls}`}>{label}</span>;
}

export function StatCard({
  label, value, sub, icon: Icon, trend, trendUp, color, showTrendIcon = true, tip,
}: {
  label: string; value: string; sub: string; icon: any; trend?: React.ReactNode; trendUp?: boolean; color: string; showTrendIcon?: boolean;
  tip?: { title: string; lines: (string | { label: string; value: string })[] };
}) {
  return (
    <div className="bg-card border border-border/80 rounded-2xl p-5 shadow-[0_2px_12px_-4px_rgba(13,148,136,0.06),0_1px_3px_rgba(0,0,0,0.02)] flex flex-col gap-3 transition-colors duration-150 st-card">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">{label}</span>
          {tip && <InfoTip title={tip.title} lines={tip.lines} />}
        </div>
        <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 shadow-2xs" style={{ backgroundColor: color + "14", border: `1px solid ${color}24` }}>
          <Icon size={17} style={{ color }} />
        </div>
      </div>
      <div>
        <p className="text-2xl font-bold text-foreground tracking-tight tabular-nums">
          <AnimatedMetricText value={value} />
        </p>
        <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>
      </div>
      {trend && (
        <div className={`flex items-center gap-1 text-xs font-medium ${trendUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500 dark:text-rose-400"}`}>
          {showTrendIcon && (trendUp ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />)}
          {trend}
        </div>
      )}
    </div>
  );
}

/* ---------- Shared Table Pagination Controls ---------- */
export function TablePager({
  total,
  page,
  pageSize,
  onPage,
  alwaysShow,
}: {
  total: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  alwaysShow?: boolean;
}) {
  if (total === 0) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1 && !alwaysShow) return null;
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);

  const pages: (number | "…")[] = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - 1 && i <= page + 1)) {
      pages.push(i);
    } else if (pages[pages.length - 1] !== "…") {
      pages.push("…");
    }
  }

  return (
    <div className="flex items-center justify-between px-5 py-3 border-t border-border/70 bg-muted/10">
      <span className="text-[11px] text-muted-foreground">
        Showing <span className="font-semibold text-foreground">{start}–{end}</span> of{" "}
        <span className="font-semibold text-foreground">{total}</span> results
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page === 1}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-border/80 bg-card/90 text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-[background-color,transform] active:scale-95 cursor-pointer shadow-2xs"
        >
          <ChevronLeft size={12} />
          <span>Prev</span>
        </button>
        {pages.map((p, i) =>
          p === "…" ? (
            <span key={`e${i}`} className="px-1 text-[11px] text-muted-foreground">…</span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPage(p as number)}
              className={`w-7 h-7 rounded-full text-[11px] font-semibold border transition-[background-color,transform] active:scale-95 cursor-pointer ${
                p === page
                  ? "bg-primary text-primary-foreground border-primary shadow-sm shadow-primary/25"
                  : "bg-card/90 border-border/80 hover:bg-muted text-foreground"
              }`}
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page === totalPages}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-border/80 bg-card/90 text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-[background-color,transform] active:scale-95 cursor-pointer shadow-2xs"
        >
          <span>Next</span>
          <ChevronRight size={12} />
        </button>
      </div>
    </div>
  );
}

export function ViewReasonModal({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  return (
    <Modal title="Return Reason" onClose={onClose}>
      <div className="space-y-3">
        <div className="bg-muted/40 border border-border rounded-xl p-3 text-xs space-y-1.5">
          <div className="flex justify-between"><span className="text-muted-foreground">Transaction ID</span><span className="font-semibold text-foreground">{tx.id}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Product</span><span className="font-semibold text-foreground">{tx.product}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Qty Returned</span><span className="font-semibold text-foreground">{tx.qty}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Refund Amount</span><span className="font-semibold text-foreground">{fmt(tx.amount)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Date</span><span className="font-semibold text-foreground">{tx.date}</span></div>
        </div>
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Reason</p>
          <p className="text-sm text-foreground bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 rounded-xl px-4 py-3 leading-relaxed">
            {tx.note || "No reason provided."}
          </p>
        </div>
      </div>
    </Modal>
  );
}

// ─── Notification Panel ───────────────────────────────────────────────────────
import { useRef, useEffect, useState, useMemo } from "react";
import { AlertTriangle as _AlertTriangle, BellRing as _BellRing, FileText as _FileText, Check as _Check, CheckCheck, RefreshCw, X as _X, ShoppingCart } from "lucide-react";
import { sortBatchesFIFO, sortBatchesByExpiry, deductFIFO, getTotalStock, getEarliestExpiry, parseExpiry, formatExpiryString, ROLE_LABELS, computeTax, VAT_RATE_LABEL, type Notification, type ProductBatch } from "./data";

function formatNotificationTime(value: string): string {
  const minutes = /^(\d+)\s+min ago$/i.exec(value.trim());
  if (minutes) return `${minutes[1]}m ago`;
  const hours = /^(\d+)\s+hr ago$/i.exec(value.trim());
  if (hours) return `${hours[1]}h ago`;
  return value;
}

/** Global top-bar Refresh event — pages with their own API data subscribe to this. */
export const GLOBAL_REFRESH_EVENT = "smarttrack:refresh";

export function useGlobalRefresh(callback: () => void) {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  useEffect(() => {
    const handler = () => callbackRef.current();
    window.addEventListener(GLOBAL_REFRESH_EVENT, handler);
    return () => window.removeEventListener(GLOBAL_REFRESH_EVENT, handler);
  }, []);
}

export function NotificationPanel({
  notifs, onMarkAll, onMarkOne, onNotificationClick, onNotificationHover, productMap, onClose,
}: {
  notifs: Notification[];
  onMarkAll: () => void;
  onMarkOne: (id: number) => void;
  onNotificationClick: (notification: Notification) => void;
  onNotificationHover: (productId: string | null) => void;
  productMap: Record<string, string>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<"all" | "unread" | "alerts">("all");
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);

  const iconMap = {
    alert: { icon: <_AlertTriangle size={14} />, className: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/20" },
    order: { icon: <_FileText size={14} />, className: "bg-primary/15 text-primary border border-primary/20" },
    info: { icon: <_Check size={14} />, className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20" },
  };
  const unreadCount = notifs.filter(notification => !notification.read).length;
  const alertCount = notifs.filter(notification => notification.type === "alert").length;
  const filteredNotifs = notifs.filter(notification => {
    if (filter === "unread") return !notification.read;
    if (filter === "alerts") return notification.type === "alert";
    return true;
  });
  const noNotifications = notifs.length === 0;
  const noUnread = filter === "unread" && unreadCount === 0;

  return (
    <div ref={ref} role="dialog" aria-label="Notifications" className="st-glass-popover absolute right-0 top-full mt-2 w-[min(24rem,calc(100vw-2rem))] bg-card border border-border rounded-2xl shadow-[0_20px_50px_-10px_rgba(15,23,42,0.18),0_10px_20px_-5px_rgba(0,0,0,0.08)] overflow-hidden st-dropdown-in" style={{ zIndex: 200 }}>
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight text-foreground">Notifications</p>
          <p className="text-xs text-muted-foreground mt-0.5">{unreadCount} unread</p>
        </div>
        <button type="button" onClick={onMarkAll} disabled={unreadCount === 0} className="flex flex-shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/5 disabled:cursor-default disabled:opacity-45">
          <CheckCheck size={14} />Mark all read
        </button>
      </div>
      <div className="mx-3 mb-2">
        <SegmentedTabs<"all" | "unread" | "alerts">
          size="sm"
          fullWidth
          ariaLabel="Filter notifications"
          value={filter}
          onChange={setFilter}
          items={[
            {
              id: "all",
              label: "All",
              badge: (
                <span className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${filter === "all" ? "bg-primary/12 text-primary dark:bg-blue-400/20 dark:text-blue-100" : "text-muted-foreground/80"}`}>
                  {notifs.length}
                </span>
              ),
            },
            {
              id: "unread",
              label: "Unread",
              badge: (
                <span className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${filter === "unread" ? "bg-primary/12 text-primary dark:bg-blue-400/20 dark:text-blue-100" : "text-muted-foreground/80"}`}>
                  {unreadCount}
                </span>
              ),
            },
            {
              id: "alerts",
              label: "Alerts",
              badge: (
                <span className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${filter === "alerts" ? "bg-primary/12 text-primary dark:bg-blue-400/20 dark:text-blue-100" : "text-muted-foreground/80"}`}>
                  {alertCount}
                </span>
              ),
            },
          ]}
        />
      </div>

      <div className="max-h-[min(65vh,420px)] overflow-y-auto border-y border-border/70">
        {filteredNotifs.length > 0 ? (
          <div className="divide-y divide-border/60">
            {filteredNotifs.map(n => {
              const icon = iconMap[n.type];
              const linkedProduct = productMap[n.productId ?? ""];
              return (
                <article
                  key={n.id}
                  onMouseEnter={() => onNotificationHover(n.productId ?? null)}
                  onMouseLeave={() => onNotificationHover(null)}
                  className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/35"
                >
                  <button
                    type="button"
                    onClick={() => onNotificationClick(n)}
                    className="flex min-w-0 flex-1 items-start gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    aria-label={`${n.title}${linkedProduct ? `, open ${linkedProduct}` : ""}`}
                  >
                    <span className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${icon.className}`}>
                      {icon.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className={`text-sm leading-snug ${n.read ? "font-medium text-foreground" : "font-semibold text-foreground"}`}>{n.title}</span>
                        {!n.read && <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{n.body}</span>
                      {linkedProduct && (
                        <span className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/20 bg-primary/8 px-2.5 py-1 text-[11px] font-semibold text-primary">
                          <Package size={12} className="flex-shrink-0" />
                          <span className="truncate">{linkedProduct}</span>
                        </span>
                      )}
                      <span className="mt-2 block text-[11px] text-muted-foreground">{formatNotificationTime(n.time)}</span>
                    </span>
                  </button>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => onMarkOne(n.id)}
                      title="Mark as read"
                      aria-label={`Mark ${n.title} as read`}
                      className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-100 transition-all hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 group-hover:opacity-100 sm:opacity-0"
                    >
                      <_Check size={15} />
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center px-6 py-9 text-center">
            <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              {filter === "alerts" ? <_BellRing size={18} /> : <CheckCheck size={18} />}
            </span>
            <p className="text-sm font-semibold text-foreground">
              {filter === "alerts" && !noNotifications ? "No pharmacy alerts right now." : "You're all caught up!"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {filter === "alerts" && !noNotifications
                ? "There are no stock or expiry notices to review."
                : noNotifications || noUnread
                ? "No pending pharmacy alerts."
                : "No notifications match this filter."}
            </p>
          </div>
        )}
      </div>

      <div className="p-2.5">
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent("smarttrack:navigate", { detail: "stock-alerts" }));
            onClose();
          }}
          className="st-chip-btn w-full py-2 justify-center"
        >
          View All Stock &amp; Expiry Alerts
        </button>
      </div>
    </div>
  );
}

// ─── Product Form Modal ───────────────────────────────────────────────────────
export function ProductFormModal({
  initial, inventory, transactions = [], categories, onClose, onSave, onAddCategory, suggestedBatchQty = 0,
}: {
  initial?: Product;
  inventory: Product[];
  transactions?: Transaction[];
  categories: string[];
  onClose: () => void;
  onSave: (original: Product | null, updated: Product) => void;
  onAddCategory: (cat: string) => void;
  suggestedBatchQty?: number;
}) {
  const isEdit = !!initial;
  const supplierListId = React.useId();

  // Compute units sold per batchId from sale transactions (via batchesConsumed)
  const soldPerBatch = React.useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const tx of transactions) {
      if (tx.type !== "sale" || !tx.batchesConsumed) continue;
      // Coerce both to string — productId arrives as a number from the API
      if (initial && String(tx.productId) !== String(initial.id)) continue;
      for (const bc of tx.batchesConsumed) {
        map[bc.batchId] = (map[bc.batchId] ?? 0) + bc.qty;
      }
    }
    return map;
  }, [transactions, initial]);

  const supplierSuggestions = React.useMemo(() => {
    const suppliers = new Map<string, string>();
    inventory.forEach(product => {
      const supplier = product.supplier.trim();
      if (supplier) suppliers.set(supplier.toLocaleLowerCase(), supplier);
    });
    return [...suppliers.values()].sort((a, b) => a.localeCompare(b));
  }, [inventory]);
  const [form, setForm] = useState({
    barcode: initial?.barcode ?? "",
    name: initial?.name ?? "",
    supplier: initial?.supplier ?? "",
    reorder: initial?.reorder != null ? String(initial.reorder) : "",
    price: initial?.price != null ? String(initial.price) : "",
    salePrice: initial?.salePrice != null ? String(initial.salePrice) : "",
    unitLabel: initial?.unitLabel ?? "unit",
    unitsPerPack: initial?.unitsPerPack != null && initial.unitsPerPack > 1 ? String(initial.unitsPerPack) : "",
    packPrice: initial?.packPrice != null ? String(initial.packPrice) : "",
  });
  const [customCategory, setCustomCategory] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    initial?.categories?.length ? initial.categories : (initial?.category ? initial.category.split(",").map(c => c.trim()).filter(Boolean) : [])
  );
  const set = (k: keyof typeof form) => (v: string) => setForm(f => ({ ...f, [k]: v }));

  const [batches, setBatches] = useState<ProductBatch[]>(initial?.batches ?? []);
  const [newBatchQty, setNewBatchQty] = useState(suggestedBatchQty > 0 ? String(suggestedBatchQty) : "");
  const [newBatchExpiry, setNewBatchExpiry] = useState("");
  const [newBatchTotalCost, setNewBatchTotalCost] = useState("");
  const [newBatchInputMode, setNewBatchInputMode] = useState<"unit" | "pack">("unit");

  const toggleCategory = (category: string) => {
    setSelectedCategories(current =>
      current.includes(category) ? current.filter(item => item !== category) : [...current, category]
    );
  };

  const handleAddCustomCategory = () => {
    const newCategories = customCategory.split("/").map(category => category.trim()).filter(Boolean);
    if (newCategories.length === 0) return;
    setSelectedCategories(current => {
      const selected = new Set(current.map(category => category.toLocaleLowerCase()));
      return [...current, ...newCategories.filter(category => {
        const key = category.toLocaleLowerCase();
        if (selected.has(key)) return false;
        selected.add(key);
        return true;
      })];
    });
    newCategories.forEach(onAddCategory);
    setCustomCategory("");
  };

  const handleAddBatch = () => {
    const inputQty = parseInt(newBatchQty, 10);
    if (!inputQty || inputQty <= 0) return;
    const unitsPerPack = Math.max(1, parseInt(form.unitsPerPack, 10) || 1);
    const qty = newBatchInputMode === "pack" ? inputQty * unitsPerPack : inputQty;
    const batchNum = batches.length + 1;
    const batchId = `${initial?.id ?? "NEW"}-B${Date.now()}-${batchNum}`;
    const expiryDate = newBatchExpiry.trim() ? parseExpiry(newBatchExpiry.trim()) : null;
    if (expiryDate && Number.isNaN(expiryDate.getTime())) return;
    // Batch cost is always the total paid for the whole batch regardless of input mode
    const rawCost = newBatchTotalCost.trim() !== "" ? parseFloat(newBatchTotalCost) : null;
    const totalCost = rawCost != null ? parseFloat(rawCost.toFixed(2)) : null;
    const unitCost = totalCost != null && qty > 0 ? parseFloat((totalCost / qty).toFixed(4)) : null;
    const newBatch: ProductBatch = {
      batchId, qty,
      originalQty: qty,
      expiry: expiryDate ? formatExpiryString(expiryDate) : null,
      expiryDate: expiryDate ? formatExpiryString(expiryDate) : null,
      receivedDate: new Date().toLocaleDateString("en-PH"),
      batchTotalCost: totalCost,
      unitCost,
    };
    setBatches(prev => sortBatchesFIFO([...prev, newBatch]));
    setNewBatchQty("");
    setNewBatchExpiry("");
    setNewBatchTotalCost("");
    setNewBatchInputMode("unit");
  };

  function handleRemoveBatch(batchId: string) {
    setBatches(prev => prev.filter(b => b.batchId !== batchId));
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let currentBatches = [...batches];
    const pendingQty = parseInt(newBatchQty, 10);
    if (pendingQty > 0) {
      const batchNum = currentBatches.length + 1;
      const batchId = `${initial?.id ?? "NEW"}-B${Date.now()}-${batchNum}`;
      const expiryDate = newBatchExpiry.trim() ? parseExpiry(newBatchExpiry.trim()) : null;
      if (!expiryDate || !Number.isNaN(expiryDate.getTime())) {
        const totalCost = newBatchTotalCost.trim() !== "" ? parseFloat(newBatchTotalCost) : null;
        const unitCost  = totalCost != null && pendingQty > 0 ? parseFloat((totalCost / pendingQty).toFixed(4)) : null;
        currentBatches.push({
          batchId,
          qty: pendingQty,
          originalQty: pendingQty,
          expiry: expiryDate ? formatExpiryString(expiryDate) : null,
          expiryDate: expiryDate ? formatExpiryString(expiryDate) : null,
          receivedDate: new Date().toLocaleDateString("en-PH"),
          batchTotalCost: totalCost,
          unitCost,
        });
      }
    }

    if (currentBatches.length === 0) return;
    const reorder = parseInt(form.reorder, 10) || 0;
    const price = parseFloat(form.price) || 0;
    const salePriceVal = form.salePrice.trim() !== "" ? parseFloat(form.salePrice) : undefined;
    const unitsPerPack = Math.max(1, parseInt(form.unitsPerPack, 10) || 1);
    const packPriceVal = form.packPrice.trim() !== "" ? parseFloat(form.packPrice) : undefined;
    const finalCategories = selectedCategories.map(category => category.trim()).filter(Boolean);
    if (customCategory.trim()) {
      const customCategories = customCategory.split("/").map(category => category.trim()).filter(Boolean);
      for (const custom of customCategories) {
        if (!finalCategories.some(category => category.toLocaleLowerCase() === custom.toLocaleLowerCase())) {
          finalCategories.push(custom);
        }
        onAddCategory(custom);
      }
    }
    if (finalCategories.length === 0) return;
    const sortedBatches = sortBatchesFIFO(currentBatches);
    const totalStock = getTotalStock(sortedBatches);
    const updated: Product = {
      id: initial?.id ?? "", barcode: form.barcode.trim(), name: form.name, category: finalCategories.join(", "), categories: finalCategories, supplier: form.supplier.trim(),
      stock: totalStock, reorder, price, salePrice: salePriceVal,
      unitLabel: form.unitLabel.trim() || "unit", unitsPerPack, packPrice: packPriceVal,
      expiry: getEarliestExpiry(sortedBatches), status: computeStatus(totalStock, reorder, unitsPerPack), batches: sortedBatches,
    };
    onSave(initial ?? null, updated);
    onClose();
  };

  return (
    <Modal title={isEdit ? "Edit Product" : "Add New Product"} onClose={onClose} wide compact closeOnOverlay={false}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <details open className="group rounded-xl border border-border/80 bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-3">
              <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/10 text-primary flex-shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Z"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>
              </span>
              <span>
                <span className="block text-sm font-semibold text-foreground">Product details</span>
                <span className="block text-[11px] text-muted-foreground">Name, barcode, supplier, and categories</span>
              </span>
            </span>
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-muted-foreground transition-transform group-open:rotate-180 flex-shrink-0"><polyline points="6 9 12 15 18 9"/></svg>
          </summary>
          <div className="space-y-3 border-t border-border/60 px-4 py-4">
        {isEdit && <FieldInput label="Product ID (auto-generated)" value={initial?.id ?? ""} onChange={() => {}} readOnly />}
        <FieldInput
          label="Barcode"
          value={form.barcode}
          onChange={set("barcode")}
          placeholder="Scan or enter barcode"
          required={!isEdit}
          autoFocus={!isEdit}
          onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
          helperText="Use a USB or Bluetooth scanner, or type the code."
        />
        <FieldInput label="Product Name" value={form.name} onChange={set("name")} placeholder="e.g. Amoxicillin 500mg" required />
        <FieldInput label="Supplier" value={form.supplier} onChange={set("supplier")} placeholder="e.g. Apex Pharma" required list={supplierListId} />
        <datalist id={supplierListId}>
          {supplierSuggestions.map(supplier => <option key={supplier} value={supplier} />)}
        </datalist>
        <div className="space-y-2">
          <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Categories (select all that apply)</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto rounded-lg border border-border p-3">
            {categories.map(category => (
              <label key={category} className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={selectedCategories.includes(category)} onChange={() => toggleCategory(category)} />
                {category}
              </label>
            ))}
            {categories.length === 0 && <p className="text-xs text-muted-foreground">Add a custom category below.</p>}
          </div>
          <div className="flex gap-2">
            <input type="text" value={customCategory} onChange={e => setCustomCategory(e.target.value)}
              onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); handleAddCustomCategory(); } }}
              placeholder="Add a custom category"
              className="min-w-0 flex-1 bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all" />
            <button type="button" onClick={handleAddCustomCategory} disabled={!customCategory.trim()}
              className="rounded-lg border border-border px-3 py-2 text-sm font-semibold text-foreground disabled:opacity-50">Add</button>
          </div>
          {selectedCategories.length === 0 && <p className="text-xs text-muted-foreground">Select or add at least one category.</p>}
        </div>
          </div>
        </details>

        <details className="group rounded-xl border border-border/80 bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-3">
              <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex-shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
              </span>
              <span>
                <span className="block text-sm font-semibold text-foreground">Pricing &amp; pack sizes</span>
                <span className="block text-[11px] text-muted-foreground">Selling price, discount, unit, and pack pricing</span>
              </span>
            </span>
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-muted-foreground transition-transform group-open:rotate-180 flex-shrink-0"><polyline points="6 9 12 15 18 9"/></svg>
          </summary>
          <div className="space-y-3 border-t border-border/60 px-4 py-4">
        <div className="grid grid-cols-2 gap-3">
          <FieldInput label={`Selling Price (${PESO}) — VAT-inclusive`} type="number" value={form.price} onChange={set("price")} placeholder="0.00" required min={0} step={0.01} />
          <FieldInput label={`Sale/Discounted Price (${PESO})`} type="number" value={form.salePrice} onChange={set("salePrice")} placeholder="Optional" min={0} step={0.01} helperText="Discounted price (optional)" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FieldInput label="Base Unit Label" value={form.unitLabel} onChange={set("unitLabel")} placeholder="tablet, bottle, piece" required />
          <FieldInput
            label="Units per Pack/Box (optional)"
            type="number"
            value={form.unitsPerPack}
            onChange={set("unitsPerPack")}
            placeholder="e.g. 12"
            min={1}
            step={1}
            helperText="Leave blank for single items with no pack."
          />
          <FieldInput label={`Pack/Box Price (${PESO})`} type="number" value={form.packPrice} onChange={set("packPrice")} placeholder="Optional" min={0} step={0.01} helperText="Optional whole-pack price" />
        </div>

        {/* Live VAT breakdown — always standard 12% */}
        {parseFloat(form.price) > 0 && (() => {
          const activePrice = parseFloat(form.salePrice || form.price) || parseFloat(form.price) || 0;
          const breakdown = computeTax(activePrice, false);
          return (
            <div className="bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/20 rounded-xl px-4 py-3 space-y-1.5">
              <p className="text-[10px] font-bold text-sky-700 dark:text-sky-400 uppercase tracking-wide">
                VAT Breakdown — {VAT_RATE_LABEL} Standard VAT
              </p>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Selling Price (VAT-inclusive)</span>
                  <span className="font-semibold text-foreground tabular-nums">{PESO}{activePrice.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Pre-tax Amount (Net)</span>
                  <span className="font-semibold text-foreground tabular-nums">{PESO}{breakdown.preTax.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">VAT ({VAT_RATE_LABEL})</span>
                  <span className="tabular-nums font-semibold text-sky-600 dark:text-sky-400">
                    {PESO}{breakdown.tax.toFixed(2)}
                  </span>
                </div>
                <div className="border-t border-sky-200 dark:border-sky-500/30 pt-1 flex justify-between font-bold">
                  <span className="text-foreground">Total</span>
                  <span className="tabular-nums text-sky-700 dark:text-sky-400">{PESO}{breakdown.total.toFixed(2)}</span>
                </div>
              </div>
            </div>
          );
        })()}
          </div>
        </details>

        <details open className="group rounded-xl border border-border/80 bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-3">
              <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 flex-shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
              </span>
              <span>
                <span className="block text-sm font-semibold text-foreground">Stock &amp; reorder</span>
                <span className="block text-[11px] text-muted-foreground">Set the low-stock alert and manage received batches</span>
              </span>
            </span>
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-muted-foreground transition-transform group-open:rotate-180 flex-shrink-0"><polyline points="6 9 12 15 18 9"/></svg>
          </summary>
          <div className="space-y-3 border-t border-border/60 px-4 py-4">
        <FieldInput
          label={parseInt(form.unitsPerPack, 10) > 1 ? "Alert me when stock is below (packs/boxes)" : `Alert me when stock is below (${form.unitLabel.trim() || "units"})`}
          type="number"
          value={form.reorder}
          onChange={set("reorder")}
          placeholder="0"
          required
          min={0}
          helperText="This is the low-stock alert threshold, not the quantity to order."
        />
        {suggestedBatchQty > 0 && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
            <strong>Suggested reorder: {suggestedBatchQty.toLocaleString()} {form.unitLabel || "units"}.</strong>
            {" "}The quantity is prefilled below; adjust it to match your supplier pack size.
          </div>
        )}
        <div className="space-y-2">
          <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
            Current batches <span className="text-primary">(oldest received stock is used first)</span>
          </label>
          {batches.length > 0 && (
            <div className="bg-muted/30 border border-border rounded-xl overflow-hidden">
              <div className="grid grid-cols-[1.4fr_0.8fr_0.8fr_0.9fr_1fr_1fr_auto] px-3 py-1.5 bg-muted/50 text-[10px] font-semibold text-muted-foreground uppercase tracking-wide gap-2">
                <span>Batch ID</span>
                <span>Received</span>
                <span className="text-rose-500 dark:text-rose-400">Sold</span>
                <span className="text-emerald-600 dark:text-emerald-400">Remaining</span>
                <span>Expiry</span>
                <span>Batch Cost</span>
                <span />
              </div>
              {sortBatchesFIFO(batches).map((b, i) => {
                const soldFromBatch = soldPerBatch[b.batchId] ?? 0;
                // Received = current remaining + units sold from this batch (reconstructed original qty)
                const received = b.qty + soldFromBatch;
                const sold = soldFromBatch;
                return (
                  <div key={b.batchId} className={`grid grid-cols-[1.4fr_0.8fr_0.8fr_0.9fr_1fr_1fr_auto] px-3 py-2 text-xs items-center border-t border-border/40 gap-2 ${i === 0 ? "bg-amber-50/50 dark:bg-amber-500/5" : ""}`}>
                    {/* Batch ID */}
                    <span className="text-muted-foreground font-mono text-[11px] truncate">
                      {i === 0 && <span className="text-amber-600 dark:text-amber-400 mr-1">▶</span>}{b.batchId}
                    </span>
                    {/* Received */}
                    <span className="font-semibold text-foreground tabular-nums">{received}</span>
                    {/* Sold */}
                    <span className={`tabular-nums font-semibold ${sold > 0 ? "text-rose-500 dark:text-rose-400" : "text-muted-foreground/50"}`}>
                      {sold > 0 ? `−${sold}` : "—"}
                    </span>
                    {/* Remaining */}
                    <span className={`tabular-nums font-bold ${b.qty === 0 ? "text-muted-foreground/50 line-through" : "text-emerald-600 dark:text-emerald-400"}`}>
                      {b.qty}
                    </span>
                    {/* Expiry */}
                    <span className={i === 0 ? "font-semibold text-amber-700 dark:text-amber-400" : "text-foreground"}>
                      {b.expiry ?? <span className="text-muted-foreground/60 italic text-[10px]">No expiry</span>}
                    </span>
                    {/* Batch Cost */}
                    <span className="text-foreground tabular-nums text-[11px]">
                      {b.batchTotalCost != null
                        ? <>{PESO}{b.batchTotalCost.toFixed(2)} <span className="text-muted-foreground font-normal">({PESO}{(b.unitCost ?? 0).toFixed(4)}/u)</span></>
                        : <span className="text-muted-foreground/60 italic">—</span>}
                    </span>
                    {/* Delete */}
                    <button type="button" onClick={() => handleRemoveBatch(b.batchId)} className="text-muted-foreground hover:text-red-500 transition-colors justify-self-end"><_X size={11} /></button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[10px] text-muted-foreground">Qty</label>
                {parseInt(form.unitsPerPack, 10) > 1 && (
                  <div className="flex items-center rounded-lg border border-slate-300/75 dark:border-white/12 bg-slate-200/85 dark:bg-[#08101d] p-0.5 gap-0.5 shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)]">
                    <button type="button"
                      onClick={() => setNewBatchInputMode("unit")}
                      title={form.unitLabel || "unit"}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors whitespace-nowrap max-w-[52px] truncate ${newBatchInputMode === "unit" ? "bg-white dark:bg-[#1a3154] text-blue-700 dark:text-blue-100 shadow-sm border border-blue-500/30" : "text-slate-500 dark:text-slate-400 hover:text-foreground"}`}>
                      {form.unitLabel || "unit"}
                    </button>
                    <button type="button"
                      onClick={() => setNewBatchInputMode("pack")}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${newBatchInputMode === "pack" ? "bg-white dark:bg-[#1a3154] text-blue-700 dark:text-blue-100 shadow-sm border border-blue-500/30" : "text-slate-500 dark:text-slate-400 hover:text-foreground"}`}>
                      pack
                    </button>
                  </div>
                )}
              </div>
              <input type="number" value={newBatchQty} onChange={e => setNewBatchQty(e.target.value)}
                placeholder={newBatchInputMode === "pack" ? "e.g. 10 packs" : "e.g. 100"}
                min={1}
                className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all" />
              {parseInt(form.unitsPerPack, 10) > 1 && parseInt(newBatchQty, 10) > 0 && (() => {
                const upp = Math.max(1, parseInt(form.unitsPerPack, 10));
                const inputQty = parseInt(newBatchQty, 10);
                return newBatchInputMode === "pack"
                  ? <p className="text-[10px] text-primary mt-0.5 tabular-nums">{inputQty} packs × {upp} = {inputQty * upp} {form.unitLabel || "units"}</p>
                  : null;
              })()}
            </div>
            <div className="flex-1">
              <label className="block text-[10px] text-muted-foreground mb-1">Expiry <span className="text-muted-foreground/60">(optional)</span></label>
              <input type="date" value={newBatchExpiry} onChange={e => setNewBatchExpiry(e.target.value)}
                className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all" />
            </div>
            <div className="flex-1">
              {(() => {
                const upp = Math.max(1, parseInt(form.unitsPerPack, 10) || 1);
                const inputQty = parseInt(newBatchQty, 10) || 0;
                const baseUnits = newBatchInputMode === "pack" && upp > 1 ? inputQty * upp : inputQty;
                const isPackMode = newBatchInputMode === "pack" && upp > 1;
                return (
                  <>
                    <label className="block text-[10px] text-muted-foreground mb-1">
                      Batch Cost ({PESO}){" "}
                      <span className="text-muted-foreground/60 font-normal">
                        {isPackMode && baseUnits > 0
                          ? `— total for ${baseUnits} ${form.unitLabel || "units"}`
                          : "optional — total paid"}
                      </span>
                    </label>
                    <input type="number" value={newBatchTotalCost} onChange={e => setNewBatchTotalCost(e.target.value)}
                      placeholder={isPackMode && baseUnits > 0 ? `total for ${baseUnits} ${form.unitLabel || "units"}` : "e.g. 5000"}
                      min={0} step={0.01}
                      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all" />
                    {newBatchTotalCost && baseUnits > 0 && (() => {
                      const totalCost = parseFloat(newBatchTotalCost);
                      const unitCost = totalCost / baseUnits;
                      return (
                        <p className="text-[10px] text-primary mt-0.5 tabular-nums">
                          {PESO}{unitCost.toFixed(4)} / {form.unitLabel || "unit"}
                        </p>
                      );
                    })()}
                  </>
                );
              })()}
            </div>
            <button type="button" onClick={handleAddBatch}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex-shrink-0 self-end ${
                newBatchQty && parseInt(newBatchQty, 10) > 0
                  ? "bg-primary text-primary-foreground shadow-md ring-2 ring-primary/40 hover:opacity-90 animate-pulse"
                  : "bg-primary text-primary-foreground hover:opacity-90"
              }`}>
              + Add Batch
            </button>
          </div>
          {batches.length === 0 && !newBatchQty && (
            <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1.5 font-medium">
              <_AlertTriangle size={12} className="flex-shrink-0" />
              <span>Enter quantity above, then click <strong>+ Add Batch</strong> (or Save Changes) to set stock under FIFO.</span>
            </p>
          )}
          {newBatchQty && parseInt(newBatchQty, 10) > 0 && (() => {
            const upp = Math.max(1, parseInt(form.unitsPerPack, 10) || 1);
            const baseUnits = newBatchInputMode === "pack" ? parseInt(newBatchQty, 10) * upp : parseInt(newBatchQty, 10);
            return (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 font-medium">
                <_Check size={12} className="flex-shrink-0" />
                <span><strong>{baseUnits.toLocaleString()} {form.unitLabel || "units"}</strong> will be added as a new batch when saved.</span>
              </p>
            );
          })()}
        </div>
          </div>
        </details>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-border rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all">Cancel</button>
          <button
            type="submit"
            disabled={batches.length === 0 && !(newBatchQty && parseInt(newBatchQty, 10) > 0)}
            className="flex-1 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {isEdit ? "Save Changes" : "Add Product"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─── New Sale Modal ───────────────────────────────────────────────────────────
// Expiry helpers used in sale flow (30-day Tangub Pharmacy sale-blocking rule)
const EXPIRY_BLOCK_DAYS = 30;

/** Returns days left until expiry — negative means already expired. */
function daysUntilExpiry(expiryStr: string): number {
  const [mm, dd, yyyy] = expiryStr.split("/");
  const expDate = new Date(`${yyyy}-${mm.padStart(2,"0")}-${dd.padStart(2,"0")}T00:00:00`);
  return (expDate.getTime() - Date.now()) / 86400000;
}

/** Returns the next batch that will be consumed according to FIFO. */
function getFirstBatch(product: import("./data").Product) {
  return sortBatchesFIFO(product.batches)[0] ?? null;
}

/** Returns "blocked" | "warning" | "ok" and days left for a product. */
export function getExpiryStatus(product: import("./data").Product): { status: "blocked" | "ok"; daysLeft: number; batchId: string } | null {
  const batch = getFirstBatch(product);
  if (!batch?.expiry) return null;
  const days = daysUntilExpiry(batch.expiry);
  if (days <= EXPIRY_BLOCK_DAYS) return { status: "blocked", daysLeft: Math.ceil(days), batchId: batch.batchId };
  return null;
}

// ── Expiry block dialog (SweetAlert-style) ────────────────────────────────────
export function ExpiryBlockDialog({
  product, batchId, daysLeft, onClose, onGoToInventory, canManage,
}: {
  product: import("./data").Product;
  batchId: string;
  daysLeft: number;
  onClose: () => void;
  onGoToInventory: () => void;
  canManage: boolean;
}) {
  const expired    = daysLeft <= 0;
  const isOneBatch = product.batches.filter(b => b.qty > 0).length === 1;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 st-modal-in">
        {/* Icon */}
        <div className="flex flex-col items-center gap-3">
          <div className={`w-14 h-14 rounded-full flex items-center justify-center ${expired ? "bg-red-100 dark:bg-red-500/20" : "bg-amber-100 dark:bg-amber-500/20"}`}>
            <ShieldAlert size={28} className={expired ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"} />
          </div>
          <h2 className={`text-base font-bold text-center ${expired ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400"}`}>
            {expired ? "Batch Expired" : "Near-Expiry — Sale Blocked"}
          </h2>
        </div>

        {/* Body */}
        <div className="bg-muted/40 border border-border rounded-xl p-3 space-y-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Product</span>
            <span className="font-semibold text-foreground">{product.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Batch</span>
            <span className="font-mono text-foreground">{batchId}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Status</span>
            <span className={`font-bold ${expired ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`}>
              {expired ? `Expired ${Math.abs(daysLeft)}d ago` : `Expires in ${daysLeft}d`}
            </span>
          </div>
        </div>

        <p className="text-xs text-muted-foreground text-center leading-relaxed">
          {expired
            ? "This product cannot be sold — the first batch has already expired."
            : `Products expiring within ${EXPIRY_BLOCK_DAYS} days cannot be dispensed for patient safety.`}
          {canManage
            ? isOneBatch
              ? " This is the only batch — please remove the product from inventory."
              : " Please remove this batch from inventory. The next batch will then become available for sale."
            : " Please inform your Inventory Manager to remove this batch from the system."}
        </p>

        {/* Actions */}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose}
            className="flex-1 py-2.5 border border-border rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all">
            {canManage ? "Cancel" : "Understood"}
          </button>
          {canManage && (
            <button onClick={onGoToInventory}
              className={`flex-1 py-2.5 rounded-xl text-sm font-bold text-white transition-all hover:opacity-90 ${expired ? "bg-red-500" : "bg-amber-500"}`}>
              {isOneBatch ? "Remove Product" : "Update Inventory"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const CUSTOMER_EXEMPTION_TYPES = ["Senior Citizen", "PWD", "Other Qualified ID"] as const;
type CustomerExemptionType = typeof CUSTOMER_EXEMPTION_TYPES[number];
export type SaleCartItem = { product: Product; qty: number; saleQty: number; saleUnit: "unit" | "pack" };
export type SaleDraftState = {
  cart: SaleCartItem[];
  selectedProduct: Product | null;
  qty: string;
  saleUnit: "unit" | "pack";
  applyDiscount: boolean;
  customerExemptionType: CustomerExemptionType;
  customerIdNumber: string;
};
const roundCurrency = (value: number) => Math.round(value * 100) / 100;

export function NewSaleModal({
  onClose, onAdd, inventory, currentUser, onGoToInventory,
  initialDraft = null, onMinimize, onDiscardDraft,
}: {
  onClose: () => void;
  onAdd: (t: Transaction, productId: string, qty: number, saleQty?: number, saleUnit?: string, items?: Array<{ product_id: string; qty: number; sale_qty?: number; sale_unit?: string }>) => void;
  inventory: Product[];
  currentUser: import("./data").AuthUser;
  onGoToInventory: () => void;
  initialDraft?: SaleDraftState | null;
  onMinimize?: (draft: SaleDraftState) => void;
  onDiscardDraft?: () => void;
}) {
  const canManage = hasUserRole(currentUser, "inventory_manager");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(initialDraft?.selectedProduct ?? null);
  const [qty, setQty] = useState(initialDraft?.qty ?? "");
  const [saleUnit, setSaleUnit] = useState<"unit" | "pack">(initialDraft?.saleUnit ?? "unit");
  const [cart, setCart] = useState<SaleCartItem[]>(initialDraft?.cart ?? []);
  const [editingCartKey, setEditingCartKey] = useState<string | null>(null);
  const [editingCartQty, setEditingCartQty] = useState("");
  const [expiryBlock, setExpiryBlock] = useState<{ batchId: string; daysLeft: number } | null>(null);
  const [stockLimit, setStockLimit] = useState<{ product: Product; requested: number; available: number } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState(false);
  const [applyDiscount, setApplyDiscount] = useState(initialDraft?.applyDiscount ?? false);
  const [customerExemptionType, setCustomerExemptionType] = useState<CustomerExemptionType>(initialDraft?.customerExemptionType ?? "Senior Citizen");
  const [customerIdNumber, setCustomerIdNumber] = useState(initialDraft?.customerIdNumber ?? "");

  const qtyNum = parseInt(qty) || 0;
  const quantityInputRef = React.useRef<HTMLInputElement>(null);
  const unitsPerPack = selectedProduct?.unitsPerPack ?? 1;
  const baseQty = saleUnit === "pack" ? qtyNum * unitsPerPack : qtyNum;
  const unitPrice = selectedProduct ? (selectedProduct.salePrice ?? selectedProduct.price) : 0;
  const packPrice = selectedProduct?.packPrice ?? null;
  const selectedPrice = saleUnit === "pack" && packPrice != null ? packPrice : saleUnit === "pack" ? unitPrice * unitsPerPack : unitPrice;
  const shelfTotal = roundCurrency(selectedPrice * qtyNum);
  const singleDiscountBase = applyDiscount ? roundCurrency(shelfTotal / 1.12) : 0;
  const singleVatRemoved = applyDiscount ? roundCurrency(shelfTotal - singleDiscountBase) : 0;
  const singleDiscountAmount = applyDiscount ? roundCurrency(singleDiscountBase * 0.2) : 0;
  const singleNetTotal = applyDiscount ? roundCurrency(singleDiscountBase - singleDiscountAmount) : shelfTotal;
  const taxBreakdown = selectedProduct
    ? (applyDiscount
        ? { preTax: singleDiscountBase, tax: 0, total: singleNetTotal, rate: 0, isExempt: true }
        : computeTax(shelfTotal, false))
    : null;
  const customerVatExempt = applyDiscount;
  const customerExemptionMissing = applyDiscount && customerIdNumber.trim() === "";

  React.useEffect(() => {
    if (selectedProduct && !expiryBlock) quantityInputRef.current?.focus();
  }, [selectedProduct, expiryBlock]);

  // Check expiry whenever a product is selected
  const handleSelect = (p: Product | null) => {
    setStockLimit(null);
    if (p && p.stock <= 0) {
      setSelectedProduct(null);
      setExpiryBlock(null);
      setStockLimit({ product: p, requested: 1, available: 0 });
      return;
    }
    setSelectedProduct(p);
    setExpiryBlock(null);
    if (p) {
      const exp = getExpiryStatus(p);
      if (exp) setExpiryBlock({ batchId: exp.batchId, daysLeft: exp.daysLeft });
    }
  };

  const fifoPreview = useMemo(() => {
    if (!selectedProduct || baseQty <= 0 || baseQty > selectedProduct.stock) return [];
    try { const { consumed } = deductFIFO(selectedProduct.batches, baseQty); return consumed; } catch { return []; }
  }, [selectedProduct, baseQty]);

  const addCurrentToCart = () => {
    if (!selectedProduct || qtyNum <= 0) return;
    if (baseQty > selectedProduct.stock) {
      setStockLimit({ product: selectedProduct, requested: baseQty, available: selectedProduct.stock });
      return;
    }
    const exp = getExpiryStatus(selectedProduct);
    if (exp) { setExpiryBlock({ batchId: exp.batchId, daysLeft: exp.daysLeft }); return; }
    setCart(prev => {
      const existingIndex = prev.findIndex(item => item.product.id === selectedProduct.id && item.saleUnit === saleUnit);
      if (existingIndex >= 0) {
        const next = [...prev];
        next[existingIndex] = { ...next[existingIndex], qty: baseQty, saleQty: qtyNum, saleUnit };
        return next;
      }
      return [...prev, { product: selectedProduct, qty: baseQty, saleQty: qtyNum, saleUnit }];
    });
    setSelectedProduct(null);
    setQty("");
    setSaleUnit("unit");
  };

  const getCartLineAmounts = (item: SaleCartItem) => {
    const price = item.product.salePrice ?? item.product.price;
    const lineUnitPrice = item.saleUnit === "pack" && item.product.packPrice != null ? item.product.packPrice : item.saleUnit === "pack" ? price * (item.product.unitsPerPack ?? 1) : price;
    const shelfTotal = roundCurrency(lineUnitPrice * item.saleQty);
    // Discount applies to ALL products in the sale when applyDiscount is on
    const discountBase = applyDiscount ? roundCurrency(shelfTotal / 1.12) : 0;
    const vatRemoved = applyDiscount ? roundCurrency(shelfTotal - discountBase) : 0;
    const discountAmount = applyDiscount ? roundCurrency(discountBase * 0.2) : 0;
    const total = applyDiscount ? roundCurrency(discountBase - discountAmount) : shelfTotal;
    return { unitPrice: lineUnitPrice, shelfTotal, vatRemoved, discountAmount, total };
  };
  const cartTotal = cart.reduce((sum, item) => sum + getCartLineAmounts(item).total, 0);

  const saveCartQuantity = (item: SaleCartItem) => {
    const editedSaleQty = parseInt(editingCartQty, 10) || 0;
    const itemUnitsPerPack = item.product.unitsPerPack ?? 1;
    const editedBaseQty = editedSaleQty * (item.saleUnit === "pack" ? itemUnitsPerPack : 1);
    if (editedSaleQty <= 0) return;
    if (editedBaseQty > item.product.stock) {
      setStockLimit({ product: item.product, requested: editedBaseQty, available: item.product.stock });
      return;
    }
    setCart(prev => prev.map(line => line === item ? { ...line, qty: editedBaseQty, saleQty: editedSaleQty } : line));
    setEditingCartKey(null);
    setEditingCartQty("");
  };

  const pendingQtyExceedsStock = !!selectedProduct && qtyNum > 0 && baseQty > selectedProduct.stock;
  const hasValidPendingItem = !!selectedProduct && qtyNum > 0 && !expiryBlock && !customerExemptionMissing;
  const canConfirmSale = !pendingQtyExceedsStock && (cart.length > 0
    ? !selectedProduct || qtyNum === 0
    : hasValidPendingItem);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedProduct) {
      if (qtyNum <= 0 && cart.length === 0) {
        quantityInputRef.current?.focus();
        return;
      }
      if (qtyNum > 0 && baseQty > selectedProduct.stock) {
        setStockLimit({ product: selectedProduct, requested: baseQty, available: selectedProduct.stock });
        return;
      }
      if (qtyNum > 0 && (expiryBlock || customerExemptionMissing)) return;
    }
    const itemsToSubmit = cart.length > 0 ? cart : selectedProduct ? [{ product: selectedProduct, qty: qtyNum, saleQty: qtyNum, saleUnit }] : [];
    if (itemsToSubmit.length === 0) return;
    if (customerExemptionMissing) return;
    // Show confirmation dialog before completing the sale
    setConfirmDialog(true);
  };

  const doSubmit = () => {
    setConfirmDialog(false);
    const itemsToSubmit = cart.length > 0 ? cart : selectedProduct ? [{ product: selectedProduct, qty: qtyNum, saleQty: qtyNum, saleUnit }] : [];
    if (itemsToSubmit.length === 0) return;
    if (customerExemptionMissing) return;

    const salePayload = itemsToSubmit.map(item => ({
      product_id: item.product.id,
      qty: item.saleUnit === "pack" ? item.saleQty * (item.product.unitsPerPack ?? 1) : item.saleQty,
      sale_qty: item.saleQty,
      sale_unit: item.saleUnit,
    }));

    const first = itemsToSubmit[0];
    const firstLineAmounts = getCartLineAmounts(first);
    const firstTaxBreakdown = applyDiscount
      ? { total: firstLineAmounts.total, preTax: firstLineAmounts.total, tax: 0, rate: 0, isExempt: true }
      : computeTax(firstLineAmounts.shelfTotal, false);

    const note = applyDiscount
      ? `Customer discount: ${customerExemptionType} ID ${customerIdNumber.trim()}`
      : undefined;

    const tx: Transaction = {
      id: `TXN-${Date.now().toString().slice(-4)}`, type: "sale", product: first.product.name,
      qty: salePayload[0]?.qty ?? 0, saleQty: first.saleQty, saleUnit: first.saleUnit,
      unitsPerSale: first.saleUnit === "pack" ? (first.product.unitsPerPack ?? 1) : 1,
      amount: firstLineAmounts.total,
      discountAmount: firstLineAmounts.discountAmount,
      preTaxAmount: firstTaxBreakdown.preTax, taxAmount: firstTaxBreakdown.tax, taxRate: firstTaxBreakdown.rate,
      customerVatExempt: applyDiscount,
      customerExemptionType: applyDiscount ? customerExemptionType : null,
      customerIdNumber: applyDiscount ? customerIdNumber.trim() : null,
      staff: staffAbbrev(currentUser.name), date: nowDateStr(),
      status: "completed", productId: first.product.id, note,
    };
    onAdd(tx, first.product.id, salePayload[0]?.qty ?? 0, first.saleQty, first.saleUnit, salePayload);
    onDiscardDraft?.();
    onClose();
  };

  const hasDraftContent = cart.length > 0 || (selectedProduct !== null && qtyNum > 0);
  const buildDraft = (): SaleDraftState => ({
    cart,
    selectedProduct,
    qty,
    saleUnit,
    applyDiscount,
    customerExemptionType,
    customerIdNumber,
  });

  const handleMinimizeToHub = () => {
    if (onMinimize && hasDraftContent) {
      onMinimize(buildDraft());
    } else {
      onDiscardDraft?.();
    }
    onClose();
  };

  const handleCancelSale = () => {
    onDiscardDraft?.();
    onClose();
  };

  const handleGoToInventory = () => {
    if (onMinimize && hasDraftContent) {
      onMinimize(buildDraft());
    }
    onClose();
    onGoToInventory();
  };

  return (
    <>
      {confirmDialog && (
        <ConfirmDialog
          title="Confirm Sale?"
          message={
            <span>
              {cart.length > 0 ? `${cart.length} product${cart.length !== 1 ? "s" : ""}` : "1 product"} · Total <span className="font-semibold text-foreground">{fmt(cart.length > 0 ? cartTotal : singleNetTotal)}</span>. Stock will be deducted once confirmed.
            </span>
          }
          confirmLabel="Complete Sale"
          cancelLabel="Edit Sale"
          variant="info"
          onConfirm={doSubmit}
          onCancel={() => setConfirmDialog(false)}
        />
      )}
      {stockLimit && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 dark:bg-red-500/15">
              <_AlertTriangle size={26} className="text-red-600 dark:text-red-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Insufficient Stock</h2>
              <p className="mt-1 text-sm font-semibold text-foreground">{stockLimit.product.name}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                Requested {stockLimit.requested} {stockLimit.product.unitLabel ?? "units"}; only {stockLimit.available} available.
              </p>
              <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-400">
                {stockLimit.available === 0 ? "This product is out of stock and cannot be sold." : "Reduce the quantity to continue."}
              </p>
            </div>
            <button type="button" onClick={() => { setStockLimit(null); quantityInputRef.current?.focus(); }} className="w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground hover:opacity-90">
              Adjust Quantity
            </button>
          </div>
        </div>
      )}
      {/* Expiry block dialog — shown on top of modal */}
      {expiryBlock && selectedProduct && (
        <ExpiryBlockDialog
          product={selectedProduct}
          batchId={expiryBlock.batchId}
          daysLeft={expiryBlock.daysLeft}
          onClose={() => setExpiryBlock(null)}
          onGoToInventory={handleGoToInventory}
          canManage={canManage}
        />
      )}
    <Modal title="New Sale" onClose={handleMinimizeToHub} wide hideCloseButton>
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(260px,0.9fr)] lg:items-start">
          <div className="space-y-4">
            <ProductSearchWidget inventory={inventory} onSelect={handleSelect} selectedProduct={selectedProduct} />
            {selectedProduct && (
              <SegmentedTabs
                fullWidth
                ariaLabel="Sale unit mode"
                value={saleUnit}
                onChange={setSaleUnit}
                size="sm"
                buttonClassName="py-1 text-[11px]"
                items={[
                  { id: "unit", label: selectedProduct.unitLabel ?? "unit" },
                  { id: "pack", label: unitsPerPack > 1 ? `pack · ${unitsPerPack}u` : "pack", disabled: unitsPerPack <= 1 },
                ]}
              />
            )}
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Quantity</label>
              <input ref={quantityInputRef} type="number" min={selectedProduct ? 1 : undefined} value={qty} onChange={e => {
                const value = e.target.value;
                const parsed = parseInt(value, 10) || 0;
                // Auto-switch to pack mode when qty is an exact non-zero multiple of unitsPerPack
                if (saleUnit === "unit" && unitsPerPack > 1 && parsed > 0 && parsed % unitsPerPack === 0) {
                  setSaleUnit("pack");
                  setQty(String(parsed / unitsPerPack));
                  const requested = (parsed / unitsPerPack) * unitsPerPack;
                  if (selectedProduct && requested > selectedProduct.stock) {
                    setStockLimit({ product: selectedProduct, requested, available: selectedProduct.stock });
                  }
                  return;
                }
                setQty(value);
                const requested = parsed * (saleUnit === "pack" ? unitsPerPack : 1);
                if (selectedProduct && requested > selectedProduct.stock) {
                  setStockLimit({ product: selectedProduct, requested, available: selectedProduct.stock });
                }
              }} onKeyDown={e => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                e.stopPropagation();
                if (selectedProduct && qtyNum > 0) {
                  addCurrentToCart();
                }
              }} className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30" />
              {/* Pack breakdown hint — shown when in unit mode and qty spans at least one full pack */}
              {saleUnit === "unit" && unitsPerPack > 1 && qtyNum >= unitsPerPack && (() => {
                const packs = Math.floor(qtyNum / unitsPerPack);
                const remainder = qtyNum % unitsPerPack;
                const unitLabel = selectedProduct?.unitLabel ?? "unit";
                return (
                  <p className="mt-1 text-[11px] text-primary tabular-nums">
                    = {packs} pack{packs !== 1 ? "s" : ""}
                    {remainder > 0 ? ` + ${remainder} ${unitLabel}${remainder !== 1 ? "s" : ""}` : ""}
                  </p>
                );
              })()}
            </div>
            {cart.length > 0 && (
              <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Sale cart · {cart.length} {cart.length === 1 ? "item" : "items"}</p>
                  <p className="text-xs font-semibold tabular-nums text-foreground">{fmt(cartTotal)}</p>
                </div>
                {cart.map(item => {
                  const key = `${item.product.id}-${item.saleUnit}`;
                  const line = getCartLineAmounts(item);
                  const isEditing = editingCartKey === key;
                  return (
                    <div key={key} className="st-cart-item-in space-y-1.5 rounded-lg border border-border bg-background px-3 py-2.5 transition-shadow hover:shadow-xs">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          {item.product.barcode && <p className="truncate text-[10px] font-semibold text-primary">{item.product.barcode}</p>}
                          <p className="truncate text-xs font-semibold text-foreground">{item.product.name}</p>
                          <p className="text-[10px] text-muted-foreground">{fmt(line.unitPrice)} / {item.saleUnit === "pack" ? "pack" : item.product.unitLabel ?? "unit"}</p>
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-2">
                          {isEditing ? (
                            <>
                              <input type="number" min={1} value={editingCartQty} onChange={e => setEditingCartQty(e.target.value)} aria-label={`Edit quantity for ${item.product.name}`} className="w-20 rounded-md border border-border bg-background px-2 py-1 text-xs" />
                              <button type="button" onClick={() => saveCartQuantity(item)} className="text-[10px] font-semibold text-primary">Save</button>
                              <button type="button" onClick={() => { setEditingCartKey(null); setEditingCartQty(""); }} className="text-[10px] font-semibold text-muted-foreground">Cancel</button>
                            </>
                          ) : (
                            <>
                              <span className="text-xs font-semibold text-foreground">{item.saleQty} {item.saleUnit === "pack" ? "pack" : item.product.unitLabel ?? "unit"}</span>
                              <button type="button" onClick={() => { setEditingCartKey(key); setEditingCartQty(String(item.saleQty)); }} className="text-[10px] font-semibold text-primary">Edit</button>
                              <button type="button" onClick={() => {
                                setCart(prev => prev.filter(entry => !(entry.product.id === item.product.id && entry.saleUnit === item.saleUnit)));
                                if (editingCartKey === key) setEditingCartKey(null);
                              }} className="text-[10px] font-semibold text-red-500 hover:text-red-600">Remove</button>
                            </>
                          )}
                        </div>
                      </div>
                      {applyDiscount && (
                        <div className="space-y-0.5 text-[10px] text-orange-700 dark:text-orange-300 border-t border-border/60 pt-1.5">
                          <p>VAT removed: −{fmt(line.vatRemoved)}</p>
                          <p>SC/PWD discount (20%): −{fmt(line.discountAmount)}</p>
                        </div>
                      )}
                      <div className="flex justify-between border-t border-border pt-1.5 text-[11px]">
                        <span className="text-muted-foreground">Line total</span>
                        <span className="font-bold text-foreground">{fmt(line.total)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {fifoPreview.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-xl px-4 py-3 space-y-1.5">
                <p className="text-[10px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wide flex items-center gap-1">
                  <RefreshCw size={10} /> FIFO — Batches to be consumed
                </p>
                {fifoPreview.map(b => (
                  <div key={b.batchId} className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{b.batchId} · Expiry: <span className="font-semibold text-foreground">{b.expiry ?? "No expiry"}</span></span>
                    <span className="font-bold text-amber-700 dark:text-amber-400">{b.qty} units</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            {/* SC/PWD Discount Panel — always visible */}
            <div className="border border-border rounded-xl px-4 py-3 space-y-3 bg-muted/20">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-semibold text-foreground">SC / PWD Discount</p>
                    <InfoTip
                      title="SC / PWD Discount Rule"
                      color="amber"
                      lines={[
                        "Applies Philippine Senior Citizen and PWD VAT-exemption pricing to all items in this sale.",
                        { label: "Formula", value: "(Price ÷ 1.12) × 0.80" },
                        { label: "Step 1 · Less VAT", value: "Removes 12% standard VAT from shelf price" },
                        { label: "Step 2 · 20% Off", value: "Applies 20% discount on the VAT-exempt base" },
                        { label: "Requirement", value: "Valid SC or PWD ID number must be recorded" },
                      ]}
                    />
                  </div>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">Removes VAT + 20% off for all products in this sale.</p>
                </div>
                <button type="button" onClick={() => { setApplyDiscount(v => !v); if (applyDiscount) setCustomerIdNumber(""); }}
                  className={`relative rounded-full transition-colors duration-200 flex-shrink-0 ${applyDiscount ? "bg-primary" : "bg-muted"}`}
                  style={{ width: 40, height: 22 }}>
                  <span className={`absolute top-0.5 left-0.5 w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-200 ${applyDiscount ? "translate-x-[18px]" : "translate-x-0"}`} />
                </button>
              </div>
              {applyDiscount && (
                <div className="st-reveal-in space-y-2">
                  <div>
                    <label className="block text-[10px] text-muted-foreground mb-1">ID Type</label>
                    <select value={customerExemptionType} onChange={e => setCustomerExemptionType(e.target.value as CustomerExemptionType)}
                      className="app-select w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all">
                      {CUSTOMER_EXEMPTION_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-muted-foreground mb-1">ID Number <span className="text-red-500">*</span></label>
                    <input type="text" value={customerIdNumber} onChange={e => setCustomerIdNumber(e.target.value)}
                      placeholder="Enter ID number"
                      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all" />
                  </div>
                  {customerExemptionMissing && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1">
                      <_AlertTriangle size={11} /> ID number is required to apply the discount.
                    </p>
                  )}
                </div>
              )}
            </div>

            {selectedProduct && (
              <button type="button" onClick={addCurrentToCart} className="w-full py-2.5 bg-amber-500 text-white rounded-xl text-sm font-bold hover:opacity-90 transition-all disabled:opacity-50 st-btn" disabled={qtyNum <= 0 || !!expiryBlock}>
                Add to sale cart
              </button>
            )}

            {shelfTotal > 0 && taxBreakdown && (
              <div className={`rounded-xl px-4 py-3 space-y-1.5 border transition-colors duration-200 ${
                applyDiscount
                  ? "bg-amber-50/90 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/25"
                  : "bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/20"
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <p className={`text-[10px] font-bold uppercase tracking-wide ${
                    applyDiscount ? "text-amber-700 dark:text-amber-300" : "text-sky-700 dark:text-sky-400"
                  }`}>
                    Price Breakdown — {applyDiscount ? "SC/PWD Discount Applied" : `${VAT_RATE_LABEL} VAT Inclusive`}
                  </p>
                  {applyDiscount && (
                    <span className="st-reveal-in rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[9.5px] font-bold tabular-nums text-amber-700 dark:text-amber-300">
                      VAT Exempt · −20%
                    </span>
                  )}
                </div>
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{saleUnit === "pack" ? "Pack/Box Price" : "Unit Price"} × {qtyNum}</span>
                    <span className="tabular-nums text-foreground">{fmt(selectedPrice)} × {qtyNum}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Pre-tax Amount</span>
                    <span className="tabular-nums text-foreground">{fmt(taxBreakdown.preTax)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">VAT ({applyDiscount ? "Exempt" : VAT_RATE_LABEL})</span>
                    <span className={`tabular-nums font-semibold ${applyDiscount ? "text-muted-foreground/60" : "text-sky-600 dark:text-sky-400"}`}>
                      {fmt(taxBreakdown.tax)}
                    </span>
                  </div>
                  {applyDiscount && (
                    <>
                      <div className="flex justify-between text-amber-600 dark:text-amber-400">
                        <span>VAT Removed</span>
                        <span className="tabular-nums">-{fmt(singleVatRemoved)}</span>
                      </div>
                      <div className="flex justify-between text-amber-600 dark:text-amber-400">
                        <span>SC/PWD Discount (20%)</span>
                        <span className="tabular-nums">-{fmt(singleDiscountAmount)}</span>
                      </div>
                    </>
                  )}
                  <div className="border-t border-sky-200 dark:border-sky-500/30 pt-1.5 flex justify-between font-bold">
                    <span className="text-foreground">Total</span>
                    <span className="tabular-nums text-primary text-base">{fmt(taxBreakdown.total)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-3 pt-2">
          <button type="button" onClick={handleCancelSale} className="flex-1 py-2.5 border border-border rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all">Cancel</button>
          {onMinimize && hasDraftContent && (
            <button type="button" onClick={handleMinimizeToHub}
              className="px-4 py-2.5 border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 rounded-xl text-sm font-semibold hover:bg-emerald-500/15 transition-all">
              Pause in Hub
            </button>
          )}
          <button type="submit"
            disabled={!canConfirmSale}
            className="flex-1 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-bold hover:opacity-90 transition-all disabled:opacity-50 st-btn">
            Confirm Sale
          </button>
        </div>
      </form>
    </Modal>
    </>
  );
}

// ─── Return Modal ─────────────────────────────────────────────────────────────
export function ReturnModal({
  saleTx, onClose, onAdd, inventory, currentUser,
}: {
  saleTx: Transaction;
  onClose: () => void;
  onAdd: (t: Transaction, productId: string, qty: number) => Promise<void>;
  inventory: Product[];
  currentUser: import("./data").AuthUser;
}) {
  const saleItems = saleTx.cartItems?.length ? saleTx.cartItems : [saleTx];
  const [selectedSaleItemId, setSelectedSaleItemId] = useState(saleItems[0].id);
  const selectedSaleItem = saleItems.find(item => item.id === selectedSaleItemId) ?? saleItems[0];
  const product = inventory.find(p => String(p.id) === String(selectedSaleItem.productId)) ?? null;
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [confirmReturn, setConfirmReturn] = useState(false);
  const qtyNum = parseInt(qty) || 0;
  const unitPrice = selectedSaleItem.qty > 0 ? selectedSaleItem.amount / selectedSaleItem.qty : product ? (product.salePrice ?? product.price) : 0;
  const refund = qtyNum * unitPrice;
  const maxQty = selectedSaleItem.qty;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSaleItem.productId || qtyNum <= 0 || qtyNum > maxQty || !reason.trim() || submitting) return;
    // Show confirm before recording the refund
    setConfirmReturn(true);
  };

  const doSubmitReturn = async () => {
    setConfirmReturn(false);
    if (!selectedSaleItem.productId || qtyNum <= 0) return;
    const tx: Transaction = {
      id: `RET-${Date.now().toString().slice(-4)}`, type: "return", product: selectedSaleItem.product,
      qty: qtyNum, amount: refund, staff: staffAbbrev(currentUser.name), date: nowDateStr(),
      status: "completed", productId: selectedSaleItem.productId, note: reason, returnedTxId: selectedSaleItem.id,
    };
    setSubmitting(true);
    setSubmitError("");
    try {
      await onAdd(tx, selectedSaleItem.productId, qtyNum);
      setSubmitted(true);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Return request failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
    <Modal title="Process Return" onClose={onClose} wide hideCloseButton>
      <form onSubmit={handleSubmit} className="space-y-4">
        {submitted ? (
          <div className="py-3 text-center">
            <CircleCheck size={52} className="mx-auto mb-4 text-emerald-500" />
            <h3 className="text-lg font-bold text-foreground">Return submitted successfully</h3>
            <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
              The refund has been recorded. An inventory manager will inspect the product and decide whether it can be restocked or must be marked broken.
            </p>
            <button type="button" onClick={onClose} className="mt-6 w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700">
              Done
            </button>
          </div>
        ) : (
          <>
        <div className="bg-muted/40 border border-border rounded-xl p-3 text-xs space-y-1.5">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1">Returning from Sale</p>
          <div className="flex justify-between"><span className="text-muted-foreground">Transaction</span><span className="font-semibold text-foreground">{saleTx.id}</span></div>
          {saleItems.length > 1 ? (
            <label className="block">
              <span className="mb-1 block text-muted-foreground">Product</span>
              <select value={selectedSaleItemId} onChange={e => { setSelectedSaleItemId(e.target.value); setQty("1"); }} className="app-select w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground">
                {saleItems.map(item => <option key={item.id} value={item.id}>{item.product} · {item.qty} units</option>)}
              </select>
            </label>
          ) : <div className="flex justify-between"><span className="text-muted-foreground">Product</span><span className="font-semibold text-foreground">{selectedSaleItem.product}</span></div>}
          <div className="flex justify-between"><span className="text-muted-foreground">Max Returnable</span><span className="font-semibold text-foreground">{maxQty} units</span></div>
        </div>
        <FieldInput label="Quantity to Return" type="number" value={qty} onChange={setQty} placeholder="1" required min={1} />
        {qtyNum > maxQty && <p className="text-xs text-red-500 flex items-center gap-1"><AlertTriangle size={11} /> Cannot exceed sold quantity ({maxQty} units)</p>}
        <div>
          <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Reason for Return <span className="text-red-500">*</span></label>
          <textarea value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain reason for return..." required rows={3}
            className="w-full bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all resize-none" />
        </div>
        {refund > 0 && (
          <div className="flex items-center justify-between bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 rounded-xl px-4 py-3">
            <span className="text-sm font-semibold text-foreground">Refund Amount</span>
            <span className="text-lg font-bold text-orange-600 dark:text-orange-400">{fmt(refund)}</span>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">The refund is recorded now. An inventory manager will inspect the item and decide whether to restock it or mark it broken.</p>
        {submitError && <p role="alert" className="text-xs text-destructive">{submitError}</p>}
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} disabled={submitting} className="flex-1 py-2.5 border border-border rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={!selectedSaleItem.productId || qtyNum <= 0 || qtyNum > maxQty || !reason.trim() || submitting}
            className="flex-1 py-2.5 bg-orange-500 text-white rounded-xl text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50">{submitting ? "Submitting…" : "Submit Return & Refund"}</button>
        </div>
          </>
        )}
      </form>
    </Modal>
    {confirmReturn && (
      <ConfirmDialog
        title="Submit Return & Refund?"
        message={<>Record a refund of <span className="font-semibold text-foreground">{fmt(refund)}</span> for <span className="font-semibold text-foreground">{qtyNum} unit{qtyNum !== 1 ? "s" : ""}</span> of <span className="font-semibold text-foreground">{selectedSaleItem.product}</span>? This cannot be undone.</>}
        confirmLabel="Yes, Submit Return"
        variant="warning"
        onConfirm={() => void doSubmitReturn()}
        onCancel={() => setConfirmReturn(false)}
      />
    )}
    </>
  );
}

// ─── Inventory Adjustment Modal ───────────────────────────────────────────────
export function InventoryAdjustmentModal({
  onClose, onAdd, inventory, currentUser,
}: {
  onClose: () => void;
  onAdd: (tx: Transaction, productId: string, qty: number) => void;
  inventory: Product[];
  currentUser: import("./data").AuthUser;
}) {
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const [adjustType, setAdjustType] = useState<"damage" | "correction">("damage");
  const qtyNum = parseInt(qty) || 0;
  const maxQty = selectedProduct?.stock ?? 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct || qtyNum <= 0 || qtyNum > maxQty || !reason.trim()) return;
    const tx: Transaction = {
      id: `ADJ-${Date.now().toString().slice(-4)}`, type: "adjustment", product: selectedProduct.name,
      qty: qtyNum, amount: 0, staff: staffAbbrev(currentUser.name), date: nowDateStr(), status: "completed",
      productId: selectedProduct.id, note: reason,
      adjustmentReason: adjustType === "damage" ? `Damaged — ${reason}` : `Stock Correction — ${reason}`,
      damagedQty: adjustType === "damage" ? qtyNum : 0,
    };
    onAdd(tx, selectedProduct.id, qtyNum);
    onClose();
  };

  return (
    <Modal title="Record Inventory Adjustment" onClose={onClose} wide hideCloseButton>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex gap-2">
          {(["damage", "correction"] as const).map(t => (
            <button key={t} type="button" onClick={() => setAdjustType(t)}
              className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-all ${adjustType === t ? t === "damage" ? "bg-red-500 text-white border-red-500" : "bg-amber-500 text-white border-amber-500" : "bg-background border-border text-muted-foreground"}`}>
              {t === "damage" ? "🗑 Damaged Stock" : "✏ Stock Correction"}
            </button>
          ))}
        </div>
        <ProductSearchWidget inventory={inventory} onSelect={setSelectedProduct} selectedProduct={selectedProduct} />
        <FieldInput label="Quantity to Deduct" type="number" value={qty} onChange={setQty} placeholder="1" required min={1} />
        {selectedProduct && qtyNum > maxQty && (
          <p className="text-xs text-red-500 flex items-center gap-1"><_AlertTriangle size={11} /> Cannot exceed available stock ({maxQty} units)</p>
        )}
        <div>
          <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">
            {adjustType === "damage" ? "Damage Reason" : "Correction Reason"} <span className="text-red-500">*</span>
          </label>
          <textarea value={reason} onChange={e => setReason(e.target.value)} required rows={3}
            placeholder={adjustType === "damage" ? "e.g. Water damage, broken packaging..." : "e.g. Physical count discrepancy found..."}
            className="w-full bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all resize-none" />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-border rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all">Cancel</button>
          <button type="submit" disabled={!selectedProduct || qtyNum <= 0 || qtyNum > maxQty || !reason.trim()}
            className={`flex-1 py-2.5 text-white rounded-xl text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50 ${adjustType === "damage" ? "bg-red-500" : "bg-amber-500"}`}>
            Record Adjustment
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─── User Form Modal ──────────────────────────────────────────────────────────
export function UserFormModal({
  initial, onClose, onSave, currentUserRoles = [], roles = [],
}: {
  initial?: import("./data").StaffMember;
  onClose: () => void;
  onSave: (original: import("./data").StaffMember | null, updated: import("./data").StaffMember, password?: string) => void;
  currentUserRoles?: string[];
  roles?: import("./data").CustomRole[];
}) {
  const isEdit = !!initial;
  const [form, setForm] = React.useState({
    name:     initial?.name     ?? "",
    roles:    initial?.roles    ?? (initial?.role ? [initial.role] : []),
    email:    initial?.email    ?? "",
    status:   initial?.status   ?? "" as string,
    password: "",
  });
  const [showPassword, setShowPassword] = React.useState(false);
  const [formError, setFormError] = React.useState("");
  const set = (k: "name" | "email" | "status" | "password") => (v: string) => {
    setFormError("");
    setForm(f => ({ ...f, [k]: v }));
  };
  const toggleRole = (role: string) => {
    setFormError("");
    setForm(f => ({
      ...f,
      roles: f.roles.includes(role) ? f.roles.filter(r => r !== role) : [...f.roles, role],
    }));
  };

  // Dynamically map all role labels (system + custom roles from database)
  const roleLabelsMap = React.useMemo(() => {
    const map: Record<string, string> = { ...ROLE_LABELS };
    if (roles && roles.length > 0) {
      roles.forEach(r => {
        map[r.id] = r.name;
      });
    }
    return map;
  }, [roles]);

  const availableRoleIds = React.useMemo(() => {
    const customRoleIds = currentUserRoles.includes("admin/owner")
      ? roles.filter(r => !r.isSystem && r.id !== "admin/owner").map(r => r.id)
      : [];
    const assignable = currentUserRoles.includes("admin/owner")
      ? ["admin", "inventory_manager", "cashier", ...customRoleIds]
      : ["inventory_manager", "cashier"];
    const existing = (initial?.roles ?? (initial?.role ? [initial.role] : []))
      .filter(role => role !== "admin/owner" && !assignable.includes(role));
    return [...new Set([...assignable, ...existing])];
  }, [currentUserRoles, initial, roles]);

  const roleOptions = (
    <div className="rounded-2xl border border-border/70 bg-card divide-y divide-border/50 overflow-hidden">
      {availableRoleIds.map(role => {
        const selected = form.roles.includes(role);
        return (
          <label
            key={role}
            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer transition-colors ${
              selected ? "bg-primary/5" : "hover:bg-muted/25"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-foreground">{roleLabelsMap[role] ?? role}</span>
              {role === "admin" && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  Owner only
                </span>
              )}
            </div>
            <div className="relative shrink-0">
              <input
                type="checkbox"
                checked={selected}
                onChange={() => toggleRole(role)}
                className="sr-only"
              />
              <div
                aria-hidden="true"
                className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                  selected ? "bg-primary" : "bg-muted-foreground/30"
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                    selected ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </div>
            </div>
          </label>
        );
      })}
    </div>
  );

  const errorNotice = formError ? (
    <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
      <AlertTriangle size={13} className="shrink-0" />
      <span>{formError}</span>
    </div>
  ) : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (form.roles.length === 0) {
      setFormError("Select at least one role.");
      return;
    }
    if (!isEdit && form.password.trim().length < 6) {
      setFormError("Password must be at least 6 characters.");
      return;
    }
    const updated: import("./data").StaffMember = {
      id:        initial?.id ?? `U${String(Date.now()).slice(-3)}`,
      name:      form.name.trim(),
      role:      form.roles[0],
      roles:     form.roles,
      email:     form.email.trim(),
      status:    form.status as import("./data").StaffMember["status"],
      lastLogin: initial?.lastLogin ?? "Never",
      initials:  initials(form.name),
    };
    onSave(initial ?? null, updated, isEdit ? undefined : form.password);
    onClose();
  };

  // ── Edit mode: role assignments and status are editable ──
  if (isEdit && initial) {
    return (
      <Modal title="Edit User" onClose={onClose} hideCloseButton>
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Contact summary header */}
          <div className="flex items-center gap-3 rounded-2xl border border-border/70 bg-muted/25 p-3.5">
            <div className="w-10 h-10 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-xs font-semibold text-primary shrink-0">
              {initial.initials}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground truncate">{initial.name}</p>
              <p className="text-xs text-muted-foreground truncate">{initial.email}</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-muted-foreground">Assigned Roles</label>
            {roleOptions}
          </div>

          <FieldSelect
            label="Account Status"
            value={form.status}
            onChange={set("status")}
            options={["active", "inactive"]}
            required
            placeholder="Select status"
          />

          {errorNotice}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose}
              className="rounded-full border border-border/80 px-4 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all">
              Cancel
            </button>
            <button type="submit"
              className="rounded-full bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-95 transition-opacity">
              Save Changes
            </button>
          </div>
        </form>
      </Modal>
    );
  }

  // ── Add mode: full form ──
  return (
    <Modal title="Add New User" onClose={onClose} hideCloseButton>
      <form onSubmit={handleSubmit} className="space-y-4">
        <FieldInput label="Full Name" value={form.name} onChange={set("name")} placeholder="e.g. Juan Dela Cruz" required />

        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-muted-foreground">Assigned Roles</label>
          {roleOptions}
          <p className="text-[11px] text-muted-foreground">The user receives access from all selected roles.</p>
        </div>

        <FieldInput label="Email Address" type="email" value={form.email} onChange={set("email")} placeholder="user@tangub.ph" required />
        <FieldSelect label="Account Status" value={form.status} onChange={set("status")} options={["active", "inactive"]} required placeholder="Select status" />

        {/* Password */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-foreground">
            Password <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={form.password}
              onChange={e => set("password")(e.target.value)}
              placeholder="Min. 6 characters"
              required
              minLength={6}
              className="w-full rounded-xl border border-border/80 bg-background/80 px-3.5 py-2.5 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-all"
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword(v => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">The user will log in with this password.</p>
        </div>

        {errorNotice}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button type="button" onClick={onClose}
            className="rounded-full border border-border/80 px-4 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all">
            Cancel
          </button>
          <button type="submit"
            className="rounded-full bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-95 transition-opacity">
            Add User
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Password Field Component ─────────────────────────────────────────────────
const PwdField = ({ label, value, onChange, show, onToggle }: {
  label: string; value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void;
}) => (
  <div className="space-y-1.5">
    <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">{label}</label>
    <div className="relative">
      <input
        type={show ? "text" : "password"}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder="Min. 6 characters"
        required
        minLength={6}
        className="w-full rounded-xl border border-border bg-background px-3 py-2.5 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
      />
      <button type="button" tabIndex={-1} onClick={onToggle}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  </div>
);

// ─── User Info Modal (with inline password reset) ─────────────────────────────
export function UserInfoModal({
  user, onClose, onResetPassword, onUpdateProfile,
}: {
  user: import("./data").StaffMember;
  onClose: () => void;
  onResetPassword?: (newPassword: string) => Promise<void>;
  onUpdateProfile?: (name: string, email: string) => Promise<void>;
}) {
  // Profile editing state
  const [isEditingProfile, setIsEditingProfile] = React.useState(false);
  const [editName, setEditName] = React.useState(user.name);
  const [editEmail, setEditEmail] = React.useState(user.email);
  const [profileLoading, setProfileLoading] = React.useState(false);
  const [profileError, setProfileError] = React.useState("");
  const [profileSuccess, setProfileSuccess] = React.useState(false);

  // Password reset state
  const [showPwdForm, setShowPwdForm] = React.useState(false);
  const [newPwd,      setNewPwd]      = React.useState("");
  const [confirmPwd,  setConfirmPwd]  = React.useState("");
  const [showNew,     setShowNew]     = React.useState(false);
  const [showConf,    setShowConf]    = React.useState(false);
  const [pwdLoading,  setPwdLoading]  = React.useState(false);
  const [pwdError,    setPwdError]    = React.useState("");
  const [pwdSuccess,  setPwdSuccess]  = React.useState(false);

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError("");
    if (!editName.trim()) { setProfileError("Name cannot be empty."); return; }
    if (editName.length > 120) { setProfileError("Name must be 120 characters or less."); return; }
    if (!editEmail.trim()) { setProfileError("Email cannot be empty."); return; }
    
    setProfileLoading(true);
    try {
      await onUpdateProfile?.(editName.trim(), editEmail.trim());
      setProfileSuccess(true);
      setTimeout(() => { 
        setProfileSuccess(false); 
        setIsEditingProfile(false);
      }, 1500);
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : "Failed to update profile.");
    } finally {
      setProfileLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError("");
    if (newPwd.trim().length < 6) { setPwdError("Password must be at least 6 characters."); return; }
    if (newPwd !== confirmPwd)    { setPwdError("Passwords do not match."); return; }
    setPwdLoading(true);
    try {
      await onResetPassword?.(newPwd);
      setPwdSuccess(true);
      setNewPwd(""); setConfirmPwd("");
      setTimeout(() => { setPwdSuccess(false); setShowPwdForm(false); }, 1500);
    } catch (err: unknown) {
      setPwdError(err instanceof Error ? err.message : "Failed to update password.");
    } finally {
      setPwdLoading(false);
    }
  };

  return (
    <Modal title="My Profile" onClose={onClose}>
      <div className="space-y-4">
        {/* Avatar + name */}
        <div className="flex flex-col items-center gap-2 pb-3 border-b border-border">
          <div className="w-16 h-16 rounded-full bg-primary/10 border-2 border-primary/20 flex items-center justify-center text-xl font-bold text-primary">
            {user.initials}
          </div>
          <div className="text-center">
            <p className="text-sm font-bold text-foreground">{user.name}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">{user.id}</p>
          </div>
        </div>

        {/* Profile info - editable */}
        {!isEditingProfile ? (
          <div className="space-y-0.5">
            {[
              { label: "Active role",  value: ROLE_LABELS[user.role] ?? user.role },
              { label: "Name",  value: user.name },
              { label: "Email", value: user.email },
            ].map(({ label, value }) => (
              <div key={label} className="flex items-center justify-between py-2 border-b border-border/40 last:border-0">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">{label}</span>
                <span className="text-xs font-semibold text-foreground text-right max-w-[60%] truncate">{value}</span>
              </div>
            ))}
            {onUpdateProfile && (
              <button
                type="button"
                onClick={() => { setIsEditingProfile(true); setProfileError(""); setProfileSuccess(false); }}
                className="w-full mt-2 py-2 text-xs font-semibold text-primary hover:bg-primary/5 rounded-lg transition-colors"
              >
                Edit Profile
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleProfileSubmit} className="space-y-3">
            {profileSuccess && (
              <div className="text-emerald-600 dark:text-emerald-400 text-xs bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 rounded-lg px-3 py-2">
                ✓ Profile updated successfully.
              </div>
            )}
            
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Name</label>
              <input
                type="text"
                value={editName}
                onChange={e => setEditName(e.target.value)}
                placeholder="Your name"
                required
                maxLength={120}
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
              />
              <p className="text-[10px] text-muted-foreground">{editName.length}/120 characters</p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Email</label>
              <input
                type="email"
                value={editEmail}
                onChange={e => setEditEmail(e.target.value)}
                placeholder="your.email@example.com"
                required
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
              />
            </div>

            {profileError && (
              <p className="text-xs text-red-500">{profileError}</p>
            )}

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => { setIsEditingProfile(false); setEditName(user.name); setEditEmail(user.email); setProfileError(""); }}
                className="flex-1 py-2 border border-border rounded-xl text-xs font-semibold text-muted-foreground hover:bg-muted/50 transition-all">
                Cancel
              </button>
              <button type="submit" disabled={profileLoading}
                className="flex-1 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                {profileLoading ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        )}

        {/* Change Password section */}
        {onResetPassword && (
          <div className="border border-border rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => { setShowPwdForm(v => !v); setPwdError(""); setPwdSuccess(false); }}
              className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-foreground hover:bg-muted/40 transition-colors"
            >
              <span className="flex items-center gap-2">
                <Eye size={13} className="text-muted-foreground" />
                Change Password
              </span>
              <span className="text-muted-foreground text-[10px]">{showPwdForm ? "▲" : "▼"}</span>
            </button>

            {showPwdForm && (
              <form onSubmit={handlePasswordSubmit} className="px-4 pb-4 pt-1 space-y-3 border-t border-border/50 bg-muted/20">
                {pwdSuccess && (
                  <div className="text-emerald-600 dark:text-emerald-400 text-xs bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 rounded-lg px-3 py-2">
                    ✓ Password updated successfully.
                  </div>
                )}
                <PwdField label="New Password"     value={newPwd}     onChange={setNewPwd}     show={showNew}  onToggle={() => setShowNew(v => !v)} />
                <PwdField label="Confirm Password" value={confirmPwd} onChange={setConfirmPwd} show={showConf} onToggle={() => setShowConf(v => !v)} />
                
                {/* Real-time password mismatch warning */}
                {confirmPwd && newPwd && newPwd !== confirmPwd && (
                  <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 text-xs bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-lg px-3 py-2">
                    <AlertTriangle size={12} />
                    Passwords do not match
                  </div>
                )}
                
                {pwdError && (
                  <div className="flex items-center gap-2 text-red-600 dark:text-red-400 text-xs bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-lg px-3 py-2">
                    <AlertTriangle size={12} />
                    {pwdError}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={() => { setShowPwdForm(false); setPwdError(""); }}
                    className="flex-1 py-2 border border-border rounded-xl text-xs font-semibold text-muted-foreground hover:bg-muted/50 transition-all">
                    Cancel
                  </button>
                  <button type="submit" disabled={pwdLoading}
                    className="flex-1 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
                    {pwdLoading ? "Saving…" : "OK"}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}


      </div>
    </Modal>
  );
}

// ─── Reset Password Modal ─────────────────────────────────────────────────────
export function ResetPasswordModal({
  onClose, onSave,
}: {
  onClose: () => void;
  onSave: (newPassword: string) => Promise<void>;
}) {
  const [newPwd,     setNewPwd]     = React.useState("");
  const [confirmPwd, setConfirmPwd] = React.useState("");
  const [showNew,    setShowNew]    = React.useState(false);
  const [showConf,   setShowConf]   = React.useState(false);
  const [loading,    setLoading]    = React.useState(false);
  const [error,      setError]      = React.useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (newPwd.trim().length < 6) { setError("Password must be at least 6 characters."); return; }
    if (newPwd !== confirmPwd)    { setError("Passwords do not match."); return; }
    setLoading(true);
    try {
      await onSave(newPwd);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update password.");
    } finally {
      setLoading(false);
    }
  };

  const PwdField = ({ label, value, onChange, show, onToggle }: {
    label: string; value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void;
  }) => (
    <div className="space-y-1.5">
      <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">{label}</label>
      <div className="relative">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder="Min. 6 characters"
          required
          minLength={6}
          className="w-full rounded-xl border border-border bg-background px-3 py-2.5 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
        />
        <button type="button" tabIndex={-1} onClick={onToggle}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </div>
  );

  return (
    <Modal title="Reset Password" onClose={onClose} hideCloseButton>
      <form onSubmit={handleSubmit} className="space-y-4">
        <PwdField label="New Password"     value={newPwd}     onChange={setNewPwd}     show={showNew}  onToggle={() => setShowNew(v => !v)} />
        <PwdField label="Confirm Password" value={confirmPwd} onChange={setConfirmPwd} show={showConf} onToggle={() => setShowConf(v => !v)} />

        {error && (
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400 text-xs bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose}
            className="flex-1 py-2.5 border border-border rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-all">
            Cancel
          </button>
          <button type="submit" disabled={loading}
            className="flex-1 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">
            {loading ? "Saving…" : "OK"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Invoice Modal ────────────────────────────────────────────────────────────
export function InvoiceModal({ tx, settings, inventory, onClose }: {
  tx: Transaction;
  settings: ReceiptSettings | null;
  inventory: Product[];
  onClose: () => void;
}) {
  const typeHeader: Record<import("./data").TxType, string> = {
    sale: "OFFICIAL RECEIPT", return: "RETURN RECEIPT", adjustment: "INVENTORY ADJUSTMENT",
  };
  const header = typeHeader[tx.type];
  const P = "\u20b1";

  const receiptItems = tx.cartItems?.length ? tx.cartItems : [tx];
  const getReceiptQuantity = (item: Transaction) => {
    const product = inventory.find(candidate => String(candidate.id) === String(item.productId));
    const quantity = item.saleQty ?? item.qty;
    const unitLabel = product?.unitLabel?.trim();
    const baseUnit = !unitLabel || unitLabel === "unit" || unitLabel === "piece"
      ? "pcs"
      : unitLabel;
    const getUnitText = (count: number) =>
      baseUnit === "pcs" || count === 1 || baseUnit.endsWith("s") ? baseUnit : `${baseUnit}s`;

    if (item.saleUnit === "pack") {
      const unitsPerPack = Math.max(1, item.unitsPerSale ?? product?.unitsPerPack ?? 1);
      return `${quantity} pack/box${unitsPerPack > 1 ? ` (${quantity * unitsPerPack} ${getUnitText(quantity * unitsPerPack)})` : ""}`;
    }
    return `${quantity} ${getUnitText(quantity)}`;
  };
  const lineBreakdowns = receiptItems.map(item => {
    const isExempt = (item.taxRate ?? (item.taxAmount ? 0.12 : 0)) === 0;
    const storedPreTax = item.preTaxAmount;
    const preTax = storedPreTax != null && (storedPreTax > 0 || item.amount === 0)
      ? storedPreTax
      : isExempt ? item.amount : Math.round(item.amount / 1.12 * 100) / 100;
    const storedTax = item.taxAmount;
    const tax = storedTax != null && (storedTax > 0 || item.amount === 0 || isExempt)
      ? storedTax
      : isExempt ? 0 : Math.round((item.amount - preTax) * 100) / 100;
    return { item, preTax, tax, isExempt };
  });
  const getReceiptLinePrices = (line: (typeof lineBreakdowns)[number]) => {
    const discountAmount = line.item.discountAmount ?? 0;
    const beforeDiscount = line.preTax + discountAmount;
    const vatRemoved = discountAmount > 0 ? roundCurrency(beforeDiscount * 0.12) : 0;
    const listedTotal = discountAmount > 0 ? roundCurrency(beforeDiscount + vatRemoved) : line.preTax;
    return { discountAmount, vatRemoved, listedTotal };
  };
  const vatableSales = lineBreakdowns.reduce((sum, line) => sum + (line.isExempt ? 0 : line.preTax), 0);
  const discountedSales = lineBreakdowns.reduce((sum, line) => sum + (line.isExempt ? line.preTax : 0), 0);
  const taxAmt = lineBreakdowns.reduce((sum, line) => sum + line.tax, 0);
  const vatLabel = taxAmt > 0 ? "VAT (12%)" : "VAT (0.00)";
  // SC/PWD discount text shown on receipt
  // Build SC/PWD discount info — prefer dedicated DB columns, fall back to parsing the note
  const exemptionType = tx.customerVatExempt
    ? (tx.customerExemptionType ?? "Qualified ID")
    : tx.type === "sale" && (tx.note?.startsWith("Customer VAT exemption: ") || tx.note?.startsWith("Customer discount: "))
      ? tx.note.replace(/^Customer (?:VAT exemption|discount): /, "").replace(/ ID .+$/, "")
      : "";
  const exemptionIdNumber = tx.customerVatExempt
    ? (tx.customerIdNumber ?? "")
    : tx.type === "sale" && (tx.note?.startsWith("Customer VAT exemption: ") || tx.note?.startsWith("Customer discount: "))
      ? tx.note.replace(/^Customer (?:VAT exemption|discount): .+ ID /, "")
      : "";
  const hasDiscount = !!(exemptionType || exemptionIdNumber);
  const customerDiscountText = hasDiscount
    ? `${exemptionType}${exemptionType && exemptionIdNumber ? " · ID No. " : ""}${exemptionIdNumber}`.trim()
    : "";
  const customerExemptionText = customerDiscountText;
  const escapeReceiptHtml = (value: string) =>
    value.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] ?? ch));
  const businessName = settings?.businessName.trim() ?? "";
  const businessAddress = settings?.businessAddress.trim() ?? "";
  const businessPhone = settings?.businessPhone.trim() ?? "";
  const businessTin = settings?.businessTin.trim() ?? "";
  const receiptNumber = settings?.orPrefix ? `${settings.orPrefix}${tx.id}` : tx.id;
  // HTML block for printed receipt — exemption type and ID number on separate lines
  const customerExemptionHtml = hasDiscount
    ? `<div class="bold">SC/PWD Discount:</div>` +
      (exemptionType     ? `<div style="word-break:break-word">${escapeReceiptHtml(exemptionType)}</div>` : "") +
      (exemptionIdNumber ? `<div style="word-break:break-word">ID No. ${escapeReceiptHtml(exemptionIdNumber)}</div>` : "") +
      `<div class="dashes"></div>`
    : "";

  const handlePrint = () => {
    const win = window.open("", "_blank", "width=420,height=680");
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Receipt ${tx.id}</title>
    <style>
      @page{size:58mm auto;margin:0;}
      body{margin:0;padding:4mm;background:#fff;font-family:'Courier New',monospace;font-size:12px;color:#000;}
      .receipt{width:48mm;margin:0 auto;}
      .center{text-align:center;} .bold{font-weight:bold;} .right{text-align:right;}
      .dashes{border-top:1px dashed #000;margin:6px 0;}
      .row{display:flex;justify-content:space-between;gap:6px;margin:2px 0;}
      .item-name{font-weight:bold;overflow-wrap:anywhere;}
      .small{font-size:10px;}
      @media print{body{margin:0;padding:0;}.receipt{width:48mm;}}
    </style></head><body>
    <div class="receipt">
      ${businessName ? `<div class="center bold" style="font-size:14px;">${escapeReceiptHtml(businessName)}</div>` : ""}
      ${businessAddress ? `<div class="center small">${escapeReceiptHtml(businessAddress)}</div>` : ""}
      ${businessPhone ? `<div class="center small">Tel: ${escapeReceiptHtml(businessPhone)}</div>` : ""}
      ${businessTin ? `<div class="center small">TIN: ${escapeReceiptHtml(businessTin)}</div>` : ""}
      <div class="dashes"></div>
      <div class="center bold">${header}</div>
      <div class="dashes"></div>
      <div class="row"><span>OR No.:</span><span>${escapeReceiptHtml(receiptNumber)}</span></div>
      <div class="row"><span>Date:</span><span>${escapeReceiptHtml(tx.date)}</span></div>
      <div class="row"><span>Cashier:</span><span>${escapeReceiptHtml(tx.staff)}</span></div>
      <div class="dashes"></div>
      <div class="row bold"><span>ITEM</span><span>AMT</span></div>
      <div class="dashes"></div>
      ${lineBreakdowns.map(({ item, preTax: linePreTax }) => {
        const quantity = item.saleQty ?? item.qty;
        const prices = getReceiptLinePrices({ item, preTax: linePreTax, tax: 0, isExempt: (item.taxRate ?? 0) === 0 });
        const unitPrice = quantity > 0 ? prices.listedTotal / quantity : 0;
        const lineHtml = `<div class="item-name">${escapeReceiptHtml(item.product)}</div><div class="row"><span>${escapeReceiptHtml(getReceiptQuantity(item))} × ${P}${unitPrice.toFixed(2)}</span><span>${P}${prices.listedTotal.toFixed(2)}</span></div>`;
        const discountHtml = prices.discountAmount
          ? `<div class="row small"><span>VAT removed</span><span>-${P}${prices.vatRemoved.toFixed(2)}</span></div><div class="row small"><span>Customer ID discount (20%)</span><span>-${P}${prices.discountAmount.toFixed(2)}</span></div>`
          : "";
        return lineHtml + discountHtml;
      }).join("")}
      <div class="dashes"></div>
      <div class="row"><span>Vatable Sales</span><span>${P}${vatableSales.toFixed(2)}</span></div>
      <div class="row"><span>SC/PWD Discounted</span><span>${P}${discountedSales.toFixed(2)}</span></div>
      <div class="row"><span>Zero-Rated Sales</span><span>${P}0.00</span></div>
      <div class="row"><span>${vatLabel}</span><span>${P}${taxAmt.toFixed(2)}</span></div>
      <div class="dashes"></div>
      <div class="row bold"><span>${tx.type === "return" ? "TOTAL REFUND" : "TOTAL AMOUNT DUE"}</span><span>${P}${tx.amount.toFixed(2)}</span></div>
      <div class="dashes"></div>
      ${customerExemptionHtml}
      ${tx.type === "return" && tx.note ? `<div class="bold">Return Reason:</div><div style="word-break:break-word">${escapeReceiptHtml(tx.note)}</div><div class="dashes"></div>` : ""}
      <div class="center small" style="margin-top:4px">This serves as your Official Receipt</div>
      <div class="center small">Thank you for your patronage!</div>
    </div></body></html>`);
    win.document.close(); win.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-8 sm:items-center sm:pt-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-card border border-border rounded-2xl shadow-2xl w-full max-w-sm max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
          <h2 className="text-sm font-bold text-foreground">Official Receipt</h2>
          <div className="flex items-center gap-2">
            <button onClick={handlePrint} className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-bold hover:opacity-90 transition-opacity">
              Print
            </button>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors"><_X size={16} /></button>
          </div>
        </div>
        <div className="p-4 overflow-y-auto flex justify-center">
          {/* On-screen receipt preview */}
          <div style={{ width: 272, fontFamily: "'Courier New', monospace", fontSize: 12, background: "#fff", color: "#000", padding: "12px 8px", border: "1px solid #e5e7eb", borderRadius: 8 }}>
            {businessName && <div style={{ textAlign: "center", fontWeight: "bold", fontSize: 14 }}>{businessName}</div>}
            {businessAddress && <div style={{ textAlign: "center", fontSize: 10 }}>{businessAddress}</div>}
            {(businessPhone || businessTin) && <div style={{ textAlign: "center", fontSize: 10 }}>{businessPhone && `Tel: ${businessPhone}`}{businessPhone && businessTin ? " · " : ""}{businessTin && `TIN: ${businessTin}`}</div>}
            <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
            <div style={{ textAlign: "center", fontWeight: "bold" }}>{header}</div>
            <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
            {[
              ["OR No.:", receiptNumber],
              ["Date:", tx.date],
              ["Cashier:", tx.staff],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", marginBottom: 2 }}>
                <span>{k}</span><span>{v}</span>
              </div>
            ))}
            <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", marginBottom: 4 }}>
              <span>ITEM</span><span>AMT</span>
            </div>
            {lineBreakdowns.map(({ item, preTax: linePreTax }) => {
              const quantity = item.saleQty ?? item.qty;
              const prices = getReceiptLinePrices({ item, preTax: linePreTax, tax: 0, isExempt: (item.taxRate ?? 0) === 0 });
              const unitPrice = quantity > 0 ? prices.listedTotal / quantity : 0;
              return <React.Fragment key={item.id}>
                <div style={{ marginBottom: 4 }}>
                  <div style={{ fontWeight: "bold", overflowWrap: "anywhere" }}>{item.product}</div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span>{getReceiptQuantity(item)} × {P}{unitPrice.toFixed(2)}</span>
                    <span>{P}{prices.listedTotal.toFixed(2)}</span>
                  </div>
                </div>
                {!!prices.discountAmount && <>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 2, fontSize: 10, color: "#c2410c" }}><span>VAT removed</span><span>-{P}{prices.vatRemoved.toFixed(2)}</span></div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 3, fontSize: 10, color: "#c2410c" }}><span>Customer ID discount (20%)</span><span>-{P}{prices.discountAmount.toFixed(2)}</span></div>
                </>}
              </React.Fragment>;
            })}
            <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
            {/* BIR-required VAT breakdown lines */}
            {[
              ["Vatable Sales",      vatableSales.toFixed(2)],
              ["SC/PWD Discounted",  discountedSales.toFixed(2)],
              ["Zero-Rated Sales",   "0.00"],
              [vatLabel,             taxAmt.toFixed(2)],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", marginBottom: 2, fontSize: 11 }}>
                <span>{k}</span><span>{P}{v}</span>
              </div>
            ))}
            <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
              <span>{tx.type === "return" ? "TOTAL REFUND" : "TOTAL AMOUNT DUE"}</span>
              <span>{P}{tx.amount.toFixed(2)}</span>
            </div>
            <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
            {customerExemptionText && (
              <>
                <div style={{ fontWeight: "bold" }}>SC/PWD Discount:</div>
                {exemptionType     && <div style={{ wordBreak: "break-word", marginBottom: 2 }}>{exemptionType}</div>}
                {exemptionIdNumber && <div style={{ wordBreak: "break-word", marginBottom: 4 }}>ID No. {exemptionIdNumber}</div>}
                <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />
              </>
            )}
            {tx.type === "return" && tx.note && (
              <><div style={{ fontWeight: "bold" }}>Return Reason:</div><div style={{ wordBreak: "break-word", marginBottom: 4 }}>{tx.note}</div></>
            )}
            <div style={{ textAlign: "center", fontSize: 10, marginTop: 4 }}>This serves as your Official Receipt</div>
            <div style={{ textAlign: "center", fontSize: 10 }}>Thank you for your patronage!</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Product Search Widget ────────────────────────────────────────────────────
export function ProductSearchWidget({
  inventory, onSelect, selectedProduct,
}: {
  inventory: Product[];
  onSelect: (p: Product | null) => void;
  selectedProduct: Product | null;
}) {
  const [mode, setMode] = useState<"name" | "barcode">("barcode");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!selectedProduct) {
      setQuery("");
      setOpen(false);
      inputRef.current?.focus();
    }
  }, [selectedProduct]);

  const filtered = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return inventory.filter(p =>
      mode === "name"
        ? p.name.toLowerCase().includes(q)
        : (p.barcode ?? "").toLowerCase().includes(q)
    ).slice(0, 8);
  }, [query, mode, inventory]);

  const selectProduct = (p: Product) => {
    onSelect(p);
    setQuery(mode === "name" ? p.name : "");
    setOpen(false);
  };

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setOpen(true);
    if (!value) {
      onSelect(null);
      return;
    }
    if (mode === "barcode") {
      const match = inventory.find(product => product.barcode === value.trim());
      if (match) selectProduct(match);
    }
  };

  const handleQueryKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation(); // never let Enter from the barcode input reach the form
    if (mode !== "barcode") return;
    const match = inventory.find(product => product.barcode === query.trim());
    if (match) selectProduct(match);
  };

  const clear = () => { onSelect(null); setQuery(""); setOpen(false); };

  return (
    <div>
      <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Product</label>
      <div className="flex gap-1 mb-2">
        {(["barcode", "name"] as const).map(m => (
          <button key={m} type="button" onClick={() => { setMode(m); setQuery(""); onSelect(null); }}
            className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all border ${mode === m ? "bg-primary text-primary-foreground border-primary" : "bg-background border-border text-muted-foreground hover:text-foreground"}`}>
            {m === "barcode" ? "Scan Barcode" : "By Name"}
          </button>
        ))}
      </div>
      <div className="relative">
        <input ref={inputRef} type="text" value={query}
          onChange={e => handleQueryChange(e.target.value)}
          onKeyDown={handleQueryKeyDown}
          onFocus={() => setOpen(true)}
          placeholder={mode === "name" ? "Search by product name" : "Scan or enter barcode"}
          autoFocus={mode === "barcode"}
          className="w-full bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all pr-8"
        />
        {query && <button type="button" onClick={clear} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><_X size={13} /></button>}
        {open && filtered.length > 0 && (
          <div className="absolute z-20 top-full mt-1 w-full bg-card border border-border rounded-xl shadow-xl overflow-hidden">
          {filtered.map(p => {
              const expBlock = getExpiryStatus(p);
              const outOfStock = p.stock <= 0;
              return (
              <button key={p.id} type="button" onClick={() => selectProduct(p)}
                className={`w-full flex items-center justify-between px-3 py-2.5 hover:bg-muted/50 transition-colors text-left border-b border-border/40 last:border-b-0 ${expBlock || outOfStock ? "opacity-70" : ""}`}>
                <div>
                  <div className="flex items-center gap-1.5">
                    <div className="min-w-0">
                      {p.barcode && <p className="text-[10px] font-semibold text-primary">{p.barcode}</p>}
                      <p className="text-xs font-bold text-foreground">{p.name}</p>
                    </div>
                    {outOfStock && <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[9px] font-bold text-red-700 dark:bg-red-500/20 dark:text-red-300">OUT OF STOCK</span>}
                    {expBlock && (
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${expBlock.daysLeft <= 0 ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400" : "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400"}`}>
                        {expBlock.daysLeft <= 0 ? "EXPIRED" : `${expBlock.daysLeft}d left`}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground">ID {p.id} &middot; {p.stock} in stock</p>
                </div>
                <div className="flex-shrink-0 ml-2">
                  {outOfStock || expBlock ? (
                    <span className="text-[10px] font-bold text-red-600 dark:text-red-400">Cannot sell</span>
                  ) : p.salePrice != null ? (
                    <div><span className="text-[10px] text-muted-foreground line-through">{fmt(p.price)}</span><span className="text-xs font-bold text-primary ml-1">{fmt(p.salePrice)}</span></div>
                  ) : <span className="text-xs font-bold text-foreground">{fmt(p.price)}</span>}
                </div>
              </button>
              );
            })}
          </div>
        )}
      </div>
      {selectedProduct && (
        <div className="mt-2 bg-muted/40 border border-border rounded-xl p-3 text-xs space-y-1">
          {selectedProduct.barcode && <div className="flex justify-between"><span className="text-muted-foreground">Barcode</span><span className="font-semibold text-foreground">{selectedProduct.barcode}</span></div>}
          <div className="flex justify-between"><span className="text-muted-foreground">Product</span><span className="font-semibold text-foreground">{selectedProduct.name}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">ID</span><span className="font-semibold text-foreground">{selectedProduct.id}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Unit Price</span>
            <span className="font-semibold">
              {selectedProduct.salePrice != null ? (
                <><span className="line-through text-muted-foreground mr-1">{fmt(selectedProduct.price)}</span><span className="text-primary">{fmt(selectedProduct.salePrice)}</span></>
              ) : <span className="text-foreground">{fmt(selectedProduct.price)}</span>}
            </span>
          </div>
          <div className="flex justify-between"><span className="text-muted-foreground">Available</span><span className="font-semibold text-foreground">{selectedProduct.stock} units</span></div>
        </div>
      )}
    </div>
  );
}

// ─── YouTube-style Top Progress Bar Loader ──────────────────────────────────
export function YouTubeTopLoader({ active }: { active: boolean }) {
  const [visible, setVisible] = React.useState(active);
  const [progress, setProgress] = React.useState(0);

  React.useEffect(() => {
    let t1: ReturnType<typeof setTimeout>;
    let t2: ReturnType<typeof setTimeout>;
    let t3: ReturnType<typeof setTimeout>;

    if (active) {
      setVisible(true);
      setProgress(18);
      t1 = setTimeout(() => setProgress(42), 120);
      t2 = setTimeout(() => setProgress(76), 320);
      t3 = setTimeout(() => setProgress(94), 700);
    } else {
      setProgress(100);
      const doneTimer = setTimeout(() => {
        setVisible(false);
        setProgress(0);
      }, 240);
      return () => clearTimeout(doneTimer);
    }

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [active]);

  if (!visible) return null;

  return (
    <div
      className="fixed top-0 left-0 right-0 z-[99999] h-[3px] pointer-events-none select-none overflow-hidden"
      aria-hidden="true"
    >
      <div
        className="h-full w-full origin-left bg-gradient-to-r from-blue-600 via-sky-400 to-teal-300 transition-transform duration-200 ease-out relative will-change-transform"
        style={{
          transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})`,
        }}
      >
        <div className="absolute right-0 top-0 bottom-0 w-24 bg-gradient-to-r from-transparent to-white/90" />
      </div>
    </div>
  );
}

// ─── YouTube-style Wireframe Shimmer Skeleton Loader ─────────────────────────
export function YouTubeAppSkeleton({ message = "Synchronizing pharmacy operations…" }: { message?: string }) {
  return (
    <div className="min-h-screen bg-background text-foreground select-none flex flex-col">
      <YouTubeTopLoader active={true} />

      {/* Top Navbar Skeleton (YouTube/Island Header) */}
      <header className="border-b border-border/70 bg-card/60 st-shell-px py-3.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="yt-shimmer-box h-8 w-28 rounded-xl" />
          <div className="hidden sm:block yt-shimmer-box h-6 w-20 rounded-full" />
        </div>
        <div className="hidden md:flex items-center justify-center flex-1 max-w-md">
          <div className="yt-shimmer-box h-9 w-full rounded-full" />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="yt-shimmer-box h-8 w-8 rounded-full" />
          <div className="yt-shimmer-box h-8 w-8 rounded-full" />
          <div className="yt-shimmer-box h-8 w-24 rounded-xl" />
        </div>
      </header>

      {/* Main Skeleton Layout */}
      <main className="flex-1 w-full st-shell-px py-4 sm:py-6 lg:py-8 space-y-6">
        {/* Navigation Tabs Pill Skeleton */}
        <div className="flex flex-wrap items-center gap-2">
          {[80, 110, 95, 120, 85, 90].map((w, i) => (
            <div key={i} className="yt-shimmer-box h-8 rounded-xl" style={{ width: `${w}px` }} />
          ))}
        </div>

        {/* 4 KPI Summary Cards Skeleton (YouTube Card Style) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(idx => (
            <div key={idx} className="rounded-2xl border border-border/70 bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="yt-shimmer-box h-3.5 w-24 rounded-md" />
                <div className="yt-shimmer-box h-7 w-7 rounded-lg" />
              </div>
              <div className="yt-shimmer-box h-8 w-32 rounded-lg" />
              <div className="yt-shimmer-box h-2.5 w-40 rounded-md" />
            </div>
          ))}
        </div>

        {/* Content Box Skeleton (Table / Chart View) */}
        <div className="rounded-2xl border border-border/70 bg-card overflow-hidden">
          <div className="p-4 border-b border-border/60 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <div className="yt-shimmer-box h-4 w-44 rounded-md" />
              <div className="yt-shimmer-box h-3 w-64 rounded-md" />
            </div>
            <div className="flex items-center gap-2">
              <div className="yt-shimmer-box h-8 w-48 rounded-xl" />
              <div className="yt-shimmer-box h-8 w-20 rounded-xl" />
            </div>
          </div>

          {/* Shimmer Rows */}
          <div className="divide-y divide-border/40 p-2 sm:p-4 space-y-3">
            {[1, 2, 3, 4, 5, 6].map(row => (
              <div key={row} className="flex items-center justify-between gap-4 py-2.5 px-2">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="yt-shimmer-box h-9 w-9 rounded-xl shrink-0" />
                  <div className="space-y-1.5 min-w-0 flex-1 max-w-sm">
                    <div className="yt-shimmer-box h-3.5 w-3/4 rounded-md" />
                    <div className="yt-shimmer-box h-2.5 w-1/2 rounded-md" />
                  </div>
                </div>
                <div className="yt-shimmer-box h-6 w-20 rounded-full shrink-0" />
                <div className="yt-shimmer-box h-4 w-16 rounded-md shrink-0 hidden sm:block" />
                <div className="yt-shimmer-box h-4 w-20 rounded-md shrink-0" />
                <div className="yt-shimmer-box h-7 w-16 rounded-lg shrink-0" />
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Status Indicator */}
        <div className="flex items-center justify-center gap-2 pt-2 text-xs text-muted-foreground">
          <span className="h-2 w-2 rounded-full bg-primary animate-ping motion-reduce:animate-none" />
          <span>{message}</span>
        </div>
      </main>
    </div>
  );
}
