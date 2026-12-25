import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import axios from "axios";
import { useLocation } from "react-router-dom";
import { Play, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { A_DAY, firstRun, howOften, whenItRuns } from "../../lib/schedules";
import { hasServerAccess, scheduleNeeds } from "../../../shared/serverRights";
import { dayAndTime, fromNow, onDay } from "../../lib/when";
import { EmptyState, Field, Loading, Modal, NotLoaded, Spinner, Toggle, confirmDialog, toast } from "../ui";
import { Niche } from "./Niche";

interface ScheduleItem {
  id: string;
  serverId: string;
  name: string;
  type: "backup" | "restart" | "command";
  intervalMinutes: number;
  retentionCount: number;
  warningMessage: string;
  command: string;
  enabled: boolean;
  firstRunAt?: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastStatus: "idle" | "running" | "success" | "error";
  lastError: string | null;
}

/** What a schedule can do, with the scene that stands for it, a sensible interval and time of day, and the name it gets if nobody types one. */
const KINDS = {
  backup: { label: "Create a backup", text: "Copies every file of the server.", art: "strongbox", look: 78, minutes: 360, time: "04:00", name: "World backup" },
  restart: { label: "Restart the server", text: "Clears its memory. Players are sent out for a moment.", art: "clock", look: 22, minutes: 1440, time: "04:00", name: "Regular restart" },
  command: { label: "Send a console command", text: "For example, to save the world.", art: "bell", look: 52, minutes: 60, time: "12:00", name: "Console command" },
} as const;

const INTERVAL_PRESETS = [
  { label: "Every hour", minutes: 60 },
  { label: "Every 6 hours", minutes: 360 },
  { label: "Every 12 hours", minutes: 720 },
  { label: "Every day", minutes: 1440 },
];

/** One sentence saying what a schedule does and how often. */
function describeSchedule(item: ScheduleItem): React.ReactNode {
  const every = howOften(item.intervalMinutes, item.nextRunAt ?? item.firstRunAt);
  if (item.type === "backup") {
    return `Creates a backup ${every} and keeps ${item.retentionCount === 1 ? "only the newest" : `the newest ${item.retentionCount}`}.`;
  }
  if (item.type === "restart") return `Restarts the server ${every}.`;
  if (!item.command) return `Runs a console command ${every}.`;
  return (
    <>
      Runs <code className="mono text-ink">{item.command}</code> {every}.
    </>
  );
}

export default function ServerSchedules({ serverId, server, onBackupCompleted }: { serverId: string; server: any; onBackupCompleted?: () => void }) {
  const { user } = useAuth();
  const mayUse = (type: string) => hasServerAccess(server, user, scheduleNeeds(type));
  const kinds = (Object.keys(KINDS) as (keyof typeof KINDS)[]).filter(mayUse);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<unknown>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const firstKind = kinds[0] ?? "backup";
  const [formType, setFormType] = useState<keyof typeof KINDS>(firstKind);
  const [formName, setFormName] = useState("");
  const [formMinutes, setFormMinutes] = useState<number>(KINDS[firstKind].minutes);
  const [formTime, setFormTime] = useState<string>(KINDS[firstKind].time);
  const [formRetention, setFormRetention] = useState<number>(5);
  const [formWarning, setFormWarning] = useState("The server restarts in 3 seconds.");
  const [formCommand, setFormCommand] = useState("save-all");

  const formId = useId();
  const section = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  // The server's settings link here. The schedules stand below the backups, so they are brought into view.
  useEffect(() => {
    if (hash === "#schedules" && !loading) section.current?.scrollIntoView();
  }, [hash, loading]);
  // A steady function, so the dialog does not take the cursor out of a field while someone types.
  const closeCreate = useCallback(() => setShowCreate(false), []);

  const fetchSchedules = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`/api/servers/${serverId}/schedules`);
      setSchedules(Array.isArray(res.data?.schedules) ? res.data.schedules : []);
      setFailure(null);
    } catch (e) {
      setFailure(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSchedules();
  }, [serverId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    // The dialog is drawn outside this panel, but its events still reach the page this panel sits in.
    e.stopPropagation();
    try {
      setIsSaving(true);
      await axios.post(`/api/servers/${serverId}/schedules`, {
        type: formType,
        name: formName.trim() || KINDS[formType].name,
        intervalMinutes: formMinutes,
        firstRunAt: formMinutes >= A_DAY ? firstRun(formMinutes, formTime).toISOString() : undefined,
        retentionCount: formRetention,
        warningMessage: formWarning,
        command: formCommand,
        enabled: true,
      });
      setFormName("");
      setShowCreate(false);
      await fetchSchedules();
      toast.success("Schedule created.");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "The schedule could not be created. Try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async (item: ScheduleItem) => {
    try {
      await axios.put(`/api/servers/${serverId}/schedules/${item.id}`, {
        enabled: !item.enabled,
      });
      await fetchSchedules();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "The schedule could not be changed. Try again.");
    }
  };

  const handleRunNow = async (item: ScheduleItem) => {
    try {
      setRunningId(item.id);
      const res = await axios.post(`/api/servers/${serverId}/schedules/${item.id}/run`);
      await fetchSchedules();
      if (item.type === "backup") onBackupCompleted?.();
      const updated: ScheduleItem | undefined = res.data?.schedule;
      if (updated?.lastStatus === "error") {
        toast.error(updated.lastError || `${item.name} did not finish, and the server gave no reason. Check the console.`);
      } else {
        toast.success(updated?.lastError || `${item.name} ran.`);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || "The schedule could not be run. Try again.");
    } finally {
      setRunningId(null);
    }
  };

  const handleDelete = async (item: ScheduleItem) => {
    const sure = await confirmDialog({
      title: `Delete ${item.name}?`,
      body: `It stops for good.${item.type === "backup" ? " The backups it has made stay." : ""} To stop it for a while only, switch it off instead.`,
      confirmLabel: "Delete schedule",
      danger: true,
    });
    if (!sure) return;
    try {
      await axios.delete(`/api/servers/${serverId}/schedules/${item.id}`);
      await fetchSchedules();
      toast.success("Schedule deleted.");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "The schedule could not be deleted. Try again.");
    }
  };

  const newSchedule = kinds.length > 0 && (
    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCreate((v) => !v)}>
      <Plus /> New schedule
    </button>
  );

  const minutesFit = formMinutes >= 5 && formMinutes <= 43200;

  return (
    <section ref={section} className="panel scroll-mt-5">
      <div className="panel-header">
        <div className="min-w-0 py-1">
          <h3 className="section-title">Schedules</h3>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">Back up, restart or send a console command on a timer.</p>
        </div>
        {schedules.length > 0 && newSchedule}
      </div>

      {loading && schedules.length === 0 ? (
        <Loading label="Loading schedules" />
      ) : failure ? (
        <NotLoaded className="py-9" title="The schedules could not be loaded" error={failure} onRetry={fetchSchedules} />
      ) : schedules.length === 0 ? (
        <EmptyState
          art="clock"
          className="py-9"
          title="No schedules yet"
          text={newSchedule && `Add one and the panel ${mayUse("backup") ? "backs up or restarts this server" : "does it"} for you, every few hours or at a time of day you choose.`}
          action={newSchedule}
        />
      ) : (
        <ul className={loading ? "pointer-events-none opacity-60" : undefined} aria-busy={loading}>
          {schedules.map((item) => (
            <li key={item.id} className="row flex-wrap gap-y-2.5 !py-3">
              <Niche art={KINDS[item.type].art} look={KINDS[item.type].look} asleep={!item.enabled} className="scene-tile h-[60px] w-[84px] shrink-0" />
              <div className="min-w-0 flex-1 basis-[180px]">
                <p className="truncate text-[13.5px] font-medium text-ink" title={item.name}>{item.name}</p>
                <p className="mt-0.5 break-words text-[12.5px] text-ink-muted">{describeSchedule(item)}</p>
                <p className="num mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12.5px] text-ink-muted">
                  <span className="flex items-center gap-2" title={item.enabled && item.nextRunAt ? fromNow(item.nextRunAt) : undefined}>
                    <span className={`lamp ${item.enabled ? "lamp-ok" : ""}`} aria-hidden="true" />
                    {!item.enabled ? "Switched off" : item.nextRunAt ? `Next run ${onDay(item.nextRunAt)}` : "Switched on"}
                  </span>
                  {item.lastRunAt && <span title={dayAndTime(item.lastRunAt)}>Last ran {fromNow(item.lastRunAt)}</span>}
                </p>
                {item.lastError && (
                  <p className={`mt-1 break-words text-[12.5px] ${item.lastStatus === "error" ? "text-bad" : "text-warn"}`}>
                    {item.lastError}
                  </p>
                )}
              </div>

              {mayUse(item.type) && (
                <div className="flex shrink-0 items-center gap-1.5 max-sm:w-full">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm max-sm:h-10 max-sm:flex-1"
                    onClick={() => handleRunNow(item)}
                    disabled={runningId === item.id}
                  >
                    {runningId === item.id ? <Spinner /> : <Play />} Run now
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm hover:!text-bad max-sm:h-10 max-sm:flex-1"
                    onClick={() => handleDelete(item)}
                  >
                    <Trash2 /> Delete
                  </button>
                  <span className="flex pl-2">
                    <Toggle
                      checked={item.enabled}
                      onChange={() => handleToggle(item)}
                      label={`Run ${item.name} on its timer`}
                    />
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={showCreate}
        onClose={closeCreate}
        title="New schedule"
        dismissable={!isSaving}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeCreate} disabled={isSaving}>Cancel</button>
            <button type="submit" form={formId} className="btn btn-primary" disabled={isSaving}>
              {isSaving && <Spinner />} Create schedule
            </button>
          </>
        }
      >
        <form id={formId} onSubmit={handleCreate} className="space-y-4">
          <div className="space-y-2.5" role="group" aria-label="What it does">
            {kinds.map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={formType === kind}
                onClick={() => {
                  setFormType(kind);
                  setFormMinutes(KINDS[kind].minutes);
                  setFormTime(KINDS[kind].time);
                }}
                className="choice choice-tile !items-center !py-2"
              >
                <Niche art={KINDS[kind].art} look={KINDS[kind].look} asleep={formType !== kind} className="h-[44px] w-[62px] shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-ink">{KINDS[kind].label}</span>
                  <span className="mt-0.5 block text-[12.5px] text-ink-muted">{KINDS[kind].text}</span>
                </span>
              </button>
            ))}
          </div>

          <Field
            label="How often"
            htmlFor={`${formId}-minutes`}
            error={minutesFit ? undefined : "5 minutes at the least, and 43200 minutes (30 days) at the most."}
          >
            <div className="mb-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4" role="group" aria-label="Common intervals">
              {INTERVAL_PRESETS.map((preset) => (
                <button key={preset.minutes} type="button" aria-pressed={formMinutes === preset.minutes} onClick={() => setFormMinutes(preset.minutes)} className="choice h-10 px-1 !text-center sm:h-9">
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2.5 text-[13.5px] text-ink-muted">
              Or every
              <input
                id={`${formId}-minutes`}
                type="number"
                min={5}
                max={43200}
                required
                aria-label="Minutes between runs"
                value={formMinutes || ""}
                onChange={(e) => setFormMinutes(Number(e.target.value))}
                className="num !w-[96px]"
              />
              minutes
            </div>
          </Field>

          {formMinutes >= A_DAY && (
            <Field label="At" hint="By the clock where you are. When the panel is off at that time, the run is left out." htmlFor={`${formId}-time`}>
              <input id={`${formId}-time`} type="time" required value={formTime} onChange={(e) => setFormTime(e.target.value)} className="num !w-[150px]" />
            </Field>
          )}

          {minutesFit && (formMinutes < A_DAY || formTime) && (
            <p className="num text-[13.5px] font-medium text-ink" role="status">{whenItRuns(formMinutes, formTime)}</p>
          )}

          {formType === "backup" && (
            <Field
              label="Scheduled backups to keep"
              hint="When this schedule has made more, its oldest one is deleted. Backups you create yourself are never deleted."
              htmlFor={`${formId}-keep`}
            >
              <input
                id={`${formId}-keep`}
                type="number"
                min={1}
                max={50}
                required
                value={formRetention || ""}
                onChange={(e) => setFormRetention(Number(e.target.value))}
                className="num"
              />
            </Field>
          )}

          {formType === "restart" && (
            <Field
              label="Message to players"
              hint="Sent to the game chat 3 seconds before the restart. Leave it empty to restart without a message."
              htmlFor={`${formId}-warning`}
            >
              <input
                id={`${formId}-warning`}
                type="text"
                value={formWarning}
                onChange={(e) => setFormWarning(e.target.value)}
                placeholder="The server restarts in 3 seconds."
              />
            </Field>
          )}

          {formType === "command" && (
            <Field
              label="Console command"
              hint="Type it without the leading slash. It is only sent while the server is running."
              htmlFor={`${formId}-command`}
            >
              <input
                id={`${formId}-command`}
                type="text"
                value={formCommand}
                onChange={(e) => setFormCommand(e.target.value)}
                placeholder="save-all"
                className="font-mono"
              />
            </Field>
          )}

          <Field label="Name" hint="Optional. Leave it empty and it gets the name you see here." htmlFor={`${formId}-name`}>
            <input
              id={`${formId}-name`}
              type="text"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder={KINDS[formType].name}
            />
          </Field>
        </form>
      </Modal>
    </section>
  );
}
