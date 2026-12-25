import { AlertCircle, CheckCircle2 } from "lucide-react";
import { toast } from "../ui";

export interface SectionProps {
  /** Hears whether something in this section is typed but not saved yet. */
  onUnsaved: (unsaved: boolean) => void;
}

export interface Message { type: "success" | "error"; text: string }

/** What the panel said about a request that failed, or `otherwise` when it said nothing. */
export const saidBy = (error: any, otherwise: string): string => error?.response?.data?.error || otherwise;
export const failed = (error: unknown, otherwise: string) => toast.error(saidBy(error, otherwise));

/** How the last save or check in a section ended, beside what was pressed. */
export function Notice({ message }: { message: Message | null }) {
  if (!message) return null;
  return message.type === "success"
    ? <div className="callout callout-ok" role="status"><CheckCircle2 /><span>{message.text}</span></div>
    : <div className="callout callout-bad" role="alert"><AlertCircle /><span>{message.text}</span></div>;
}

/** What to do outside the panel, one thing after the other. */
export function Steps({ steps }: { steps: React.ReactNode[] }) {
  return (
    <ol className="space-y-3 text-[13px] text-ink-muted">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-3">
          <span className="step-mark num text-ink" aria-hidden="true">{i + 1}</span>
          <span className="min-w-0 max-w-[68ch] pt-0.5">{step}</span>
        </li>
      ))}
    </ol>
  );
}
