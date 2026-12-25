import { useRef } from "react";
import { createPortal } from "react-dom";
import { Spinner, useLayer } from "../ui";

interface LoadingOverlayProps {
  message?: string;
}

/** Covers the whole window while something that must not be interrupted is running. Prefer a spinner in the button for anything quick. */
export function LoadingOverlay({ message = "Working" }: LoadingOverlayProps) {
  const cover = useRef<HTMLDivElement>(null);
  useLayer(true, cover);
  return createPortal(
    <div ref={cover} tabIndex={-1} className="modal-backdrop !z-[110] outline-none" role="status" aria-live="polite">
      <div className="float flex items-center gap-3 px-5 py-4 text-[13.5px] text-ink">
        <Spinner className="text-accent" />
        {message}
      </div>
    </div>,
    document.body
  );
}
