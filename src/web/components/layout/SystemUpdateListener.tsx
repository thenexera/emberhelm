import { useEffect, useState } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import { useAuth } from "../../context/AuthContext";
import { endOfUpdate, type KnownOutcome, type UpdateNotice } from "../../../shared/updateOutcome";
import { Spinner } from "../ui";

/**
 * Tells everybody who has the panel open that it is being updated, and how that ended. It does not reload the page
 * by itself: somebody may be in the middle of editing a file.
 */
export function SystemUpdateListener() {
  const { token } = useAuth();
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<UpdateNotice | "running" | null>(null);

  useEffect(() => {
    if (!token) return;
    const socket = io({ auth: { token } });
    socket.on("system_update_started", () => { setRunning(true); setNotice("running"); });
    return () => { socket.disconnect(); };
  }, [token]);

  // The panel is away for a moment on the way, and does not go away at all if there is nothing new. So it is asked.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const state = await axios.get<{ running: boolean; last: KnownOutcome | null }>("/api/system/update-status").then((res) => res.data, () => null);
      if (!state || state.running) return;
      setRunning(false);
      setNotice(endOfUpdate(state.last));
    }, 2000);
    return () => clearInterval(timer);
  }, [running]);

  if (!notice) return null;
  const ended = notice === "running" ? null : notice;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[130] flex justify-center p-3">
      <div role="status" className={`callout callout-${ended?.tone ?? "info"} pointer-events-auto w-full max-w-[560px] flex-wrap items-center`}>
        {!ended && <Spinner className="text-busy" />}
        <span className="min-w-[180px] flex-1">
          <strong>{ended?.title ?? "The panel is being updated."}</strong> {ended?.text ?? "You can go on working. It will be away for a few seconds when the new version is ready."}
        </span>
        <button type="button" onClick={() => (ended?.reload ? window.location.reload() : setNotice(null))} className="btn btn-secondary btn-sm">
          {ended?.reload ? "Reload" : "Hide"}
        </button>
      </div>
    </div>
  );
}
