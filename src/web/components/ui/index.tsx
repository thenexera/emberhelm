// The panel's shared building blocks. Every page is made from these and from the class names in
// index.css (btn, panel, tag, lamp, meter, table, tabs, callout, ...), so the panel looks like one thing.
import React, { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { AlertCircle, ArrowLeft, Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, Info, RotateCw, X } from "lucide-react";
import { copyText } from "../../lib/copyText";
import { openLayer } from "../../lib/layers";
import { statusLabel, statusTone, type StatusTone } from "../../../shared/serverStatus";
import type { SpotName } from "../../lib/pictures";
import { Spot } from "../../art/Pictures";
import { answerConfirm, dismissToast, feedbackState, subscribeFeedback, toast, whyNotLoaded, type Toast } from "./feedback";

export { toast, confirmDialog } from "./feedback";
export { statusLabel, statusTone, isRunning } from "../../../shared/serverStatus";

/* ── Page header ───────────────────────────────────────────────────────── */

interface PageHeaderProps {
  title: React.ReactNode;
  /** One plain sentence under the title. Leave it out when the title says enough. */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** A link back to the page this one belongs under. */
  back?: { to: string; label: string };
  children?: React.ReactNode;
}

export function PageHeader({ title, description, actions, back, children }: PageHeaderProps) {
  return (
    <header className="mb-6">
      {back && (
        <Link to={back.to} className="mb-3 inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted hover:text-ink">
          <ArrowLeft size={14} /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="page-title">{title}</h1>
          {description && <p className="mt-1.5 max-w-[68ch] text-[13.5px] text-ink-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/* ── Status ────────────────────────────────────────────────────────────── */

const LAMP_CLASS: Record<StatusTone, string> = { ok: "lamp lamp-ok", busy: "lamp lamp-busy", bad: "lamp lamp-bad", warn: "lamp lamp-warn", off: "lamp" };
const TAG_CLASS: Record<StatusTone, string> = { ok: "tag tag-ok", busy: "tag tag-busy", bad: "tag tag-bad", warn: "tag tag-warn", off: "tag" };

export function Lamp({ tone = "off", className = "" }: { tone?: StatusTone; className?: string }) {
  return <span className={`${LAMP_CLASS[tone]} ${className}`} aria-hidden="true" />;
}

/** A server's state as a lamp and a word. */
export function StatusTag({ status, suspended = false, className = "" }: { status?: string | null; suspended?: boolean; className?: string }) {
  const tone = statusTone(status, suspended);
  return (
    <span className={`${TAG_CLASS[tone]} ${className}`}>
      <Lamp tone={tone} />
      {statusLabel(status, suspended)}
    </span>
  );
}

/** A bar for a share of something, 0 to 100: green, then yellow, then red as it fills. Never the accent by itself, which an owner may have set to red. */
export function Meter({ value, tone, className = "", label }: { value: number; tone?: "accent" | "ok" | "busy" | "warn" | "bad"; className?: string; label?: string }) {
  const share = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const shown = tone ?? (share >= 90 ? "bad" : share >= 75 ? "warn" : "ok");
  return (
    <span className={`meter ${shown === "accent" ? "" : `meter-${shown}`} ${className}`} role="meter" aria-valuenow={Math.round(share)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <span style={{ "--share": `${share}%` } as React.CSSProperties} />
    </span>
  );
}

/* ── Small pieces ──────────────────────────────────────────────────────── */

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`spinner ${className}`} role="status" aria-label="Loading" />;
}

/** Fills the space it is given while something loads. */
export function Loading({ label = "Loading", className = "" }: { label?: string; className?: string }) {
  return (
    <div className={`flex min-h-[180px] flex-col items-center justify-center gap-3 text-[13px] text-ink-muted ${className}`}>
      <Spinner className="text-accent" />
      {label}
    </div>
  );
}

/**
 * What a screen shows while there is nothing in it: a little scene in the night, what is missing, and what to do
 * about it. In a dialog and on the console's screen the night is left out.
 */
export function EmptyState({ art, title, text, action, className = "" }: { art: SpotName; title: string; text?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={`scene vacant empty ${className}`}>
      <Spot name={art} />
      <p className="empty-title">{title}</p>
      {text && <p className="empty-text">{text}</p>}
      {action}
    </div>
  );
}

/** In place of something the panel asked for and did not get. It must never look as if there were none of it. */
export function NotLoaded({ title, error, text, onRetry, className }: { title: string; error?: unknown; text?: React.ReactNode; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert">
      <EmptyState
        art="broken-bridge"
        className={className}
        title={title}
        text={text ?? whyNotLoaded(error)}
        action={onRetry && (
          <button type="button" className="btn btn-secondary" onClick={onRetry}><RotateCw /> Try again</button>
        )}
      />
    </div>
  );
}

/** A label, its control, and an optional hint or error underneath. */
export function Field({ label, hint, error, htmlFor, children, className = "" }: { label: React.ReactNode; hint?: React.ReactNode; error?: React.ReactNode; htmlFor?: string; children: React.ReactNode; className?: string }) {
  const note = useId();
  const noted = Boolean(error || hint);
  const wrong = Boolean(error);
  // The control can sit anywhere inside, so it is found by its id. A screen reader then reads the note with it.
  useEffect(() => {
    const control = htmlFor && document.getElementById(htmlFor);
    if (!control || !noted) return;
    control.setAttribute("aria-describedby", note);
    if (wrong) control.setAttribute("aria-invalid", "true");
    return () => {
      control.removeAttribute("aria-describedby");
      control.removeAttribute("aria-invalid");
    };
  }, [htmlFor, note, noted, wrong]);
  return (
    <div className={className}>
      <label className="field-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <p id={note} role="alert" className="field-error">{error}</p> : hint ? <p id={note} className="field-hint">{hint}</p> : null}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled = false, id }: { checked: boolean; onChange: (next: boolean) => void; label?: string; disabled?: boolean; id?: string }) {
  return <button type="button" id={id} role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className="switch" />;
}

/** A setting with its explanation on the left and a switch on the right. */
export function ToggleRow({ title, text, checked, onChange, disabled }: { title: string; text?: React.ReactNode; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <div className="min-w-0">
        <p className="text-[13.5px] font-medium text-ink">{title}</p>
        {text && <p className="mt-0.5 text-[12.5px] text-ink-muted">{text}</p>}
      </div>
      <Toggle checked={checked} onChange={onChange} label={title} disabled={disabled} />
    </div>
  );
}

/** Copies a value and says so for a moment. */
/** `about` says whose it is, for a screen reader, where several of these stand on one page. */
export function CopyButton({ value, label = "Copy", about, className = "btn btn-ghost btn-sm" }: { value: string; label?: string; about?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  // "Copied" is often shorter than the label. The button keeps its width, so nothing beside it moves.
  const [width, setWidth] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    if (!copied) setWidth(button.current?.offsetWidth ?? 0);
    if (!(await copyText(value))) {
      toast.error("This browser did not allow copying. Select the text and copy it yourself.");
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button ref={button} type="button" onClick={copy} className={className} title={label} aria-label={about && `${copied ? "Copied" : label}, ${about}`} style={copied ? { minWidth: width, justifyContent: "flex-start" } : undefined}>
      {copied ? <Check className="text-ok" /> : <Copy />}
      {copied ? "Copied" : label}
    </button>
  );
}

/* ── Dialog ────────────────────────────────────────────────────────────── */

/**
 * For whatever opens on top of the page. While it is open the keyboard, the mouse and screen readers stay in
 * `box`, starting at `first`, and Escape calls `onEscape`; when it closes the keyboard goes back to where it was.
 */
export function useLayer(open: boolean, box: React.RefObject<HTMLElement | null>, onEscape?: () => void, first: () => HTMLElement | null = () => box.current) {
  // What had the keyboard, noted while drawing: before anything in the new layer can take it.
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) opener.current = document.activeElement as HTMLElement | null;
  wasOpen.current = open;
  // The newest answer to Escape. Callers usually pass a fresh function on every render, and the effect below
  // must not run again for that: it would pull focus out of whatever the person is typing in.
  const latest = useRef(onEscape);
  latest.current = onEscape;

  useEffect(() => {
    if (!open || !box.current) return;
    const close = openLayer(box.current, () => latest.current?.());
    if (!box.current.contains(document.activeElement)) first()?.focus();
    return () => {
      close();
      opener.current?.focus?.();
    };
  }, [open]);
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "md" | "lg" | "xl";
  /** Set false while a save is running, so the dialog cannot be dismissed half-way. */
  dismissable?: boolean;
}

/**
 * A form is entered at its first question, if that is one to type an answer to. Not under a finger: there the
 * keyboard would come up over half of the dialog.
 */
function whereToStart(box: HTMLElement | null) {
  const first = box?.querySelector<HTMLElement>(".modal-body :is(input, select, textarea, button, a):not(:disabled)");
  const typed = first?.matches("textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])");
  return first && typed && window.matchMedia("(pointer: fine)").matches ? first : box;
}

export function Modal({ open, onClose, title, children, footer, size = "md", dismissable = true }: ModalProps) {
  const box = useRef<HTMLDivElement>(null);
  const heading = useId();
  useLayer(open, box, () => { if (dismissable) onClose(); }, () => whereToStart(box.current));

  if (!open) return null;
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && dismissable) onClose(); }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={heading} className={`modal ${size === "lg" ? "modal-lg" : size === "xl" ? "modal-xl" : ""} outline-none`}>
        <div className="modal-header">
          <h2 id={heading} className="modal-title">{title}</h2>
          {dismissable && (
            <button type="button" onClick={onClose} className="btn btn-ghost btn-icon btn-sm" aria-label="Close">
              <X />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/**
 * A row of tabs that may be wider than the screen. Arrows appear at an edge only while tabs are
 * hidden past it, and the current tab is brought into view when it changes.
 */
export function TabStrip({ children, label, current, className = "" }: { children: ReactNode; label: string; current?: string; className?: string }) {
  const strip = useRef<HTMLElement>(null);
  const [hidden, setHidden] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = strip.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setHidden((was) => (was.left === left && was.right === right ? was : { left, right }));
  }, []);

  /** Bring a tab fully into view, clear of the arrows, then update the arrows. */
  const reveal = useCallback((tab: HTMLElement | null | undefined) => {
    const el = strip.current;
    if (el && tab) {
      const edge = 36; // the arrows cover a little of each side
      const start = tab.offsetLeft - el.offsetLeft;
      const end = start + tab.offsetWidth;
      const clear = start >= el.scrollLeft + edge && end <= el.scrollLeft + el.clientWidth - edge;
      if (!clear) el.scrollLeft = end <= el.clientWidth - edge ? 0 : start - (el.clientWidth - tab.offsetWidth) / 2;
    }
    measure();
  }, [measure]);
  const revealCurrent = useCallback(() => reveal(strip.current?.querySelector<HTMLElement>(".is-active")), [reveal]);

  // Tabs change width when the font arrives or the window is resized, so watch them too.
  // (Counting the tabs keeps this from starting over on every render of the page around it.)
  const tabCount = React.Children.toArray(children).length;
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const watcher = new ResizeObserver(revealCurrent);
    watcher.observe(el);
    Array.from(el.children).forEach((child) => watcher.observe(child));
    return () => watcher.disconnect();
  }, [revealCurrent, tabCount]);

  useEffect(revealCurrent, [current, revealCurrent]);

  const move = (direction: 1 | -1) => {
    const el = strip.current;
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: direction * Math.max(160, el.clientWidth * 0.6), behavior: reduce ? "auto" : "smooth" });
  };

  const arrow = "absolute top-0 z-10 flex h-[39px] w-8 items-center text-ink-muted hover:text-ink";
  // Only for the keyboard: a tab that moves away under a pressed mouse button would not be clicked.
  const onFocus = (e: React.FocusEvent) => { if (e.target.matches(":focus-visible")) reveal(e.target.closest<HTMLElement>(".tab")); };
  return (
    <div className={`relative ${className}`}>
      {hidden.left && (
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => move(-1)} className={`${arrow} left-0 justify-start`}>
          <ChevronLeft size={16} />
        </button>
      )}
      <nav ref={strip} onScroll={measure} onFocus={onFocus} className={`tabs ${hidden.left ? "fades-left" : ""} ${hidden.right ? "fades-right" : ""}`} aria-label={label}>
        {children}
      </nav>
      {hidden.right && (
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => move(1)} className={`${arrow} right-0 justify-end`}>
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  );
}

/* ── Notices and questions, drawn once for the whole panel ─────────────── */

const TOAST_ICON = { success: CheckCircle2, error: AlertCircle, info: Info };
const TOAST_MARK = { success: "var(--color-ok)", error: "var(--color-bad)", info: "var(--color-busy)" };

function ToastCard({ item }: { item: Toast; key?: React.Key }) {
  const Icon = TOAST_ICON[item.kind];
  useEffect(() => {
    const timer = window.setTimeout(() => dismissToast(item.id), item.kind === "error" ? 8000 : 4500);
    return () => window.clearTimeout(timer);
  }, [item.id, item.kind]);
  return (
    <div role={item.kind === "error" ? "alert" : "status"} style={{ "--mark": TOAST_MARK[item.kind] } as React.CSSProperties} className="float notice">
      <Icon size={16} className="mt-0.5 shrink-0 text-[var(--mark)]" />
      <p className="min-w-0 flex-1 break-words text-[13px] text-ink">{item.message}</p>
      <button type="button" onClick={() => dismissToast(item.id)} className="relative -mr-1 shrink-0 p-0.5 text-ink-faint after:absolute after:-inset-[11px] hover:text-ink" aria-label="Dismiss">
        <X size={14} />
      </button>
    </div>
  );
}

/** Mounted once in App. Shows notices raised with toast.*() and questions asked with confirmDialog(). */
export function Feedback() {
  const state = useSyncExternalStore(subscribeFeedback, feedbackState, feedbackState);
  const question = state.confirm;
  return (
    <>
      {/* Outside the page, so a notice can still be read and dismissed while a dialog is open. */}
      {createPortal(<div className="notices">{state.toasts.map((item) => <ToastCard key={item.id} item={item} />)}</div>, document.body)}
      <Modal
        open={Boolean(question)}
        onClose={() => answerConfirm(false)}
        title={question?.title ?? ""}
        // Where something would be lost for good, a hasty Enter must not do it: the keyboard starts on "Cancel".
        footer={
          <>
            <button type="button" autoFocus={question?.danger} className="btn btn-secondary" onClick={() => answerConfirm(false)}>{question?.cancelLabel ?? "Cancel"}</button>
            <button type="button" autoFocus={!question?.danger} className={`btn ${question?.danger ? "btn-danger" : "btn-primary"}`} onClick={() => answerConfirm(true)}>
              {question?.confirmLabel ?? "Confirm"}
            </button>
          </>
        }
      >
        <p className="whitespace-pre-line text-[13.5px] leading-relaxed text-ink-muted">{question?.body ?? "Do you want to go ahead?"}</p>
      </Modal>
    </>
  );
}
