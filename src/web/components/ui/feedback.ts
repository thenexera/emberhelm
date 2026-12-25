// Notices and yes/no questions raised from anywhere in the panel. This file only keeps the list;
// <Feedback /> draws it. Kept free of React so it can be called from plain functions.
export type ToastKind = "success" | "error" | "info";
export interface Toast { id: number; kind: ToastKind; message: string }
interface ConfirmOptions {
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}
interface PendingConfirm extends ConfirmOptions { resolve: (answer: boolean) => void }
interface FeedbackState { toasts: Toast[]; confirm: ConfirmOptions | null }

const MOST_SHOWN = 4;
let toasts: Toast[] = [];
let questions: PendingConfirm[] = [];
let nextId = 1;
let snapshot: FeedbackState = { toasts, confirm: null };
const listeners = new Set<() => void>();

function changed() {
  snapshot = { toasts, confirm: questions[0] ?? null };
  listeners.forEach((listener) => listener());
}

/** Why something did not load and what to do about it, from what the failed request says. */
export function whyNotLoaded(error: unknown): string {
  const answer = (error as any)?.response;
  if (!answer) return "The panel did not answer. Check your connection, then try again.";
  if (answer.status === 403) return "You do not have access to this. Ask the server's owner if you need it.";
  const told = answer.data?.error;
  return `The panel could not read it${typeof told === "string" && told ? ` (${told})` : ""}. Try again in a moment.`;
}

/** What a failed request says by itself when the panel gave no reason. It means nothing to most people. */
const RAW_FAILURE = /^(Request failed with status code \d+|Network Error|Request aborted|timeout .* exceeded)$/;

/** Text for a notice from whatever was thrown or passed: a string, an Error, or a failed request. */
function readable(message: unknown): string {
  const answer = (message as any)?.response;
  const text = [message, answer?.data?.error, (message as any)?.message].find((said) => typeof said === "string" && said.trim());
  if (!text) return "Something went wrong.";
  if (!RAW_FAILURE.test(text)) return text;
  if (answer?.status === 403) return "You do not have access to this. Ask the owner if you need it.";
  if (text.startsWith("Request failed")) return "The panel could not do that. Try again in a moment.";
  return "The panel did not answer. Check your connection, then try again.";
}

function show(kind: ToastKind, message: unknown): number {
  const text = readable(message);
  const last = toasts[toasts.length - 1];
  if (last && last.kind === kind && last.message === text) return last.id;
  const id = nextId++;
  toasts = [...toasts, { id, kind, message: text }].slice(-MOST_SHOWN);
  changed();
  return id;
}

export const toast = {
  success: (message: unknown) => show("success", message),
  error: (message: unknown) => show("error", message),
  info: (message: unknown) => show("info", message),
};

export function dismissToast(id: number) {
  if (!toasts.some((t) => t.id === id)) return;
  toasts = toasts.filter((t) => t.id !== id);
  changed();
}

/** Asks a yes/no question in the panel's own dialog. Resolves true when the person confirms. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    questions = [...questions, { ...options, resolve }];
    changed();
  });
}

export function answerConfirm(answer: boolean) {
  const [current, ...rest] = questions;
  if (!current) return;
  questions = rest;
  changed();
  current.resolve(answer);
}

export const feedbackState = (): FeedbackState => snapshot;

export function subscribeFeedback(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function resetFeedback() {
  toasts = [];
  questions = [];
  snapshot = { toasts, confirm: null };
}
