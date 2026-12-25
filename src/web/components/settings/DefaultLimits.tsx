import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useSettings } from "../../context/SettingsContext";
import { Field, toast } from "../ui";
import { SaveFooter, SectionHead } from "../ui/SectionHead";
import { type SectionProps, failed } from "./parts";

const LIMITS = [
  { key: "maxServers", id: "quota-servers", label: "Servers", unit: "" },
  { key: "maxRamGb", id: "quota-memory", label: "Memory (GB)", unit: "GB" },
  { key: "maxDiskGb", id: "quota-disk", label: "Disk space (GB)", unit: "GB" },
] as const;

export function DefaultLimits({ onUnsaved }: SectionProps) {
  const { defaultUserQuota, saveSettings } = useSettings();
  const [typed, setTyped] = useState(defaultUserQuota);
  const [saving, setSaving] = useState(false);

  const undo = () => setTyped(defaultUserQuota);
  useEffect(undo, [defaultUserQuota.maxServers, defaultUserQuota.maxRamGb, defaultUserQuota.maxDiskGb]);
  const unsaved = LIMITS.some(({ key }) => typed[key] !== defaultUserQuota[key]);
  useEffect(() => onUnsaved(unsaved), [unsaved]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await saveSettings({ defaultUserQuota: typed }).then(() => toast.success("Default limits saved."), (error) => failed(error, "The default limits could not be saved. Try again."));
    setSaving(false);
  };

  return (
    <form className="panel" onSubmit={save}>
      <SectionHead art="crate" title="Default limits" text="How much each person may use, all their servers taken together. You can give one person different limits under Users." />
      <div className="panel-body space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          {LIMITS.map(({ key, id, label, unit }) => {
            const value = typed[key];
            return (
              <Field key={key} label={label} htmlFor={id} hint={value > 0 ? `${value} ${unit || (value === 1 ? "server" : "servers")} for each person` : "No limit"}>
                <input id={id} type="number" min={0} className="num !h-14 text-center !text-[22px] font-semibold" value={value} onChange={(e) => setTyped((now) => ({ ...now, [key]: Math.max(0, Number(e.target.value)) }))} />
              </Field>
            );
          })}
        </div>
        <p className="text-[12.5px] text-ink-muted">0 means no limit.</p>
      </div>
      <SaveFooter changed={unsaved} saving={saving} onUndo={undo} />
    </form>
  );
}
