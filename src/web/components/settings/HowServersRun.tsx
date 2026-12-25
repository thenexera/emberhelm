import { useState } from "react";
import type { ReactElement } from "react";
import { Lock } from "lucide-react";
import { useSettings } from "../../context/SettingsContext";
import { FileIcon, Thing } from "../../art/Pictures";
import { Spinner } from "../ui";
import { SectionHead } from "../ui/SectionHead";
import { type Message, Notice, saidBy } from "./parts";

type Runtime = "docker" | "local";
const RUNTIMES: { id: Runtime; label: string; text: string; art: ReactElement }[] = [
  { id: "docker", label: "Docker", text: "Each server runs in its own Docker container, kept apart from this machine and from the other servers.", art: <FileIcon name="container.zip" isFolder={false} size={44} /> },
  { id: "local", label: "Local process", text: "Each server runs directly on this machine. Use this where Docker is not installed.", art: <Thing name="machine" size={44} /> },
];

export function HowServersRun() {
  const { defaultRuntime, isDevPanel, saveSettings } = useSettings();
  const [saving, setSaving] = useState<Runtime | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  const choose = async (runtime: Runtime) => {
    setSaving(runtime);
    setMessage(null);
    try {
      await saveSettings({ defaultRuntime: runtime });
      setMessage({ type: "success", text: runtime === "docker" ? "New servers will now run in Docker." : "New servers will now run as local processes." });
    } catch (error) {
      setMessage({ type: "error", text: saidBy(error, "How servers run could not be changed. Try again.") });
    }
    setSaving(null);
  };

  return (
    <section className="panel">
      <SectionHead
        art="plot"
        title="How new servers run"
        text="This decides how servers created from now on are run. Servers you already have stay as they are."
        status={isDevPanel ? <span className="tag tag-ok">Developer panel</span> : <span className="tag tag-warn"><Lock size={12} /> Locked on the main panel</span>}
      />
      <div className="panel-body space-y-4">
        {!isDevPanel && (
          <div className="callout callout-warn">
            <Lock />
            <span>
              <strong>This was chosen when the panel was installed.</strong> New servers run {defaultRuntime === "local" ? "as local processes" : "in Docker containers"}. To change that, run the installer again (<code className="mono text-ink">bash install.sh</code>) or use the developer panel on port 3000.
            </span>
          </div>
        )}

        <Notice message={message} />

        <div role="group" aria-label="How new servers run" className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-3">
          {RUNTIMES.map((option) => {
            const selected = (saving ?? defaultRuntime) === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                disabled={!isDevPanel || saving !== null}
                onClick={() => choose(option.id)}
                className="choice choice-tile"
              >
                {option.art}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-ink">{option.label}</span>
                    {selected && (
                      <span className="tag tag-accent">
                        {saving ? <Spinner /> : !isDevPanel && <Lock size={12} />}
                        {!isDevPanel ? "Chosen at install" : "In use"}
                      </span>
                    )}
                    {!isDevPanel && !selected && <span className="tag">Not available here</span>}
                  </span>
                  <span className="mt-1.5 block text-[12.5px] leading-relaxed text-ink-muted">{option.text}</span>
                </span>
              </button>
            );
          })}
        </div>

        {isDevPanel && (
          <p className="max-w-[62ch] text-[12.5px] leading-relaxed text-ink-muted">
            Only this developer panel can change it. On the main panel it stays what was chosen when the panel was installed or reinstalled.
          </p>
        )}
      </div>
    </section>
  );
}
