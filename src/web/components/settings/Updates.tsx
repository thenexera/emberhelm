import { useEffect, useState } from "react";
import axios from "axios";
import { RefreshCw } from "lucide-react";
import { updateFacts, type UpdateOutcome } from "../../../shared/updateOutcome";
import { Lamp, Spinner, toast } from "../ui";
import { SectionHead } from "../ui/SectionHead";
import { LogoMark } from "../brand/Logo";
import { MAKER, PRODUCT_NAME } from "../../../shared/brand";

/** Starts an update of the panel, keeps saying how the last one ended, and says which version this is. */
export function Updates() {
  const [running, setRunning] = useState(false);
  const [last, setLast] = useState<UpdateOutcome | null>(null);
  const [starting, setStarting] = useState(false);
  const [version, setVersion] = useState("");

  // Asked again while an update runs. The panel is away for a moment on the way; that is no reason to stop asking.
  useEffect(() => {
    let left = false;
    const ask = () => axios.get("/api/system/update-status").then(({ data }) => {
      if (left) return;
      setRunning(data.running);
      setLast(data.last);
      setVersion(data.version);
    }, () => {});
    void ask();
    const timer = running ? setInterval(ask, 2000) : undefined;
    return () => { left = true; clearInterval(timer); };
  }, [running]);

  const start = async () => {
    setStarting(true);
    try {
      await axios.post("/api/system/update");
      setRunning(true);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "The update could not be started. Check that the panel can be reached, then try again.");
    }
    setStarting(false);
  };

  const facts = last && updateFacts(last);
  return (
    <>
      <section className="panel">
        <SectionHead
          art="clock"
          title="Updates"
          text="Fetches the newest version and builds it while the panel keeps running. Only the change itself takes the panel away, for a few seconds. If the new version does not start, the old one comes back."
        />
        {(running || facts) && (
          <div className="panel-body">
            <div className="well p-4" role="status">
              <p className="flex items-center gap-2.5 text-[14px] font-semibold text-ink">
                <Lamp tone={running ? "busy" : facts!.tone} />
                {running ? "An update is running" : facts!.title}
              </p>
              <p className="mt-1 text-ink-muted">
                {running ? "The new version is fetched and built. That takes a minute or two." : facts!.text}
              </p>
              {!running && last!.details && (
                <pre className="terminal mt-3 max-h-56 overflow-auto whitespace-pre-wrap break-words p-3">{last!.details}</pre>
              )}
              {!running && last!.aside.length > 0 && (
                <p className="mt-3 text-ink-muted">
                  Changes that were made to {last!.aside.length === 1 ? "this file" : "these files"} on this machine are not in the new version:{" "}
                  <span className="mono text-ink">{last!.aside.join(", ")}</span>. They are kept. The command <span className="mono text-ink">git stash pop</span> in the panel's folder brings them back.
                </p>
              )}
            </div>
          </div>
        )}
        <div className="panel-footer">
          <button type="button" className="btn btn-primary" onClick={start} disabled={starting || running}>
            {starting || running ? <Spinner /> : <RefreshCw />} Update panel
          </button>
        </div>
      </section>

      <div className="@container">
        <section className="panel plaque" aria-label="About this panel">
          <span className="plaque-niche"><LogoMark size={96} /></span>
          <div className="plaque-name">
            <h2>{PRODUCT_NAME}</h2>
            {version && <p className="num">Version {version}</p>}
          </div>
          <p className="plaque-maker">Made by <strong>{MAKER}</strong></p>
        </section>
      </div>
    </>
  );
}
