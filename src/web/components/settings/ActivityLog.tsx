import { useEffect, useState } from "react";
import type { Key } from "react";
import axios from "axios";
import { RefreshCw, Trash2 } from "lucide-react";
import { EmptyState, Field, Loading, NotLoaded, Spinner, confirmDialog, toast } from "../ui";
import { SectionHead } from "../ui/SectionHead";
import { Thing } from "../../art/Pictures";
import { byDay, byPanel, inWords, type AuditEvent } from "../../lib/auditLog";

/** What the kinds of event are called in the filter. */
const KINDS: Record<string, string> = {
  security: "Security", auth: "Sign-ins", server: "Servers", backup: "Backups", schedule: "Schedules", system: "The panel",
};
const FIRST_SHOWN = 60;
const whoDid = (event: AuditEvent) => (byPanel(event) ? "The panel" : event.actorName);

/** One thing somebody did, or the panel did by itself. */
function AuditRow({ event }: { event: AuditEvent; key?: Key }) {
  const when = new Date(event.timestamp);
  return (
    <li className="row items-start">
      {byPanel(event) ? <Thing name="machine" size={32} /> : <span className="monogram" aria-hidden="true">{(event.actorName[0] || "?").toUpperCase()}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-4 pt-1.5">
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-[13.5px] text-ink-muted">
            <strong className="font-semibold text-ink [overflow-wrap:anywhere]">{whoDid(event)}</strong>
            <span>{inWords(event.action)}</span>
            {event.severity !== "info" && <span className={`tag ${event.severity === "critical" ? "tag-bad" : "tag-warn"}`}>{event.severity === "critical" ? "Critical" : "Warning"}</span>}
          </p>
          <p className="flex shrink-0 items-baseline gap-4 text-[12.5px]">
            {event.ip && <span className="mono hidden text-ink-faint sm:inline" title="The address it was done from">{event.ip}</span>}
            <time className="num text-ink" dateTime={event.timestamp} title={when.toLocaleString()}>{when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
          </p>
        </div>
        {event.action !== "auth_login" && <p className="mt-1 text-[12.5px] text-ink-muted [overflow-wrap:anywhere]">{event.details}</p>}
        {event.ip && <p className="mono text-ink-faint sm:hidden">{event.ip}</p>}
      </div>
    </li>
  );
}

export function ActivityLog() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [kind, setKind] = useState("");
  const [person, setPerson] = useState("");
  const [shown, setShown] = useState(FIRST_SHOWN);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);

  const load = async () => {
    try {
      setLoading(true);
      const res = await axios.get("/api/system/activity", { params: { limit: 500 } });
      setEvents(Array.isArray(res.data?.events) ? res.data.events : []);
      setFailure(null);
    } catch (e) {
      setFailure(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleClear = async () => {
    if (!(await confirmDialog({
      title: "Clear the audit log?",
      body: "Every recorded event is removed, and a new entry notes that you cleared the log. This cannot be undone.",
      confirmLabel: "Clear log",
      danger: true,
    }))) return;
    try {
      setClearing(true);
      await axios.delete("/api/system/activity");
      await load();
      toast.success("Audit log cleared.");
    } catch (err) {
      toast.error(err);
    } finally {
      setClearing(false);
    }
  };

  const people = [...new Set(events.map(whoDid))].sort((a, b) => a.localeCompare(b));
  const kinds = [...new Set(events.map((event) => event.category))].map((value) => ({ value, label: KINDS[value] ?? value })).sort((a, b) => a.label.localeCompare(b.label));
  const matching = events.filter((event) => (!kind || event.category === kind) && (!person || whoDid(event) === person));

  return (
    <section className="panel">
      <SectionHead art="ledger" title="Audit log" text="Who did what, and when: sign-ins, accounts and their rights, servers, backups, schedules and settings. The panel keeps the last 500." />

      <div className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3">
        <Field label="Who" htmlFor="audit-person" className="min-w-0 flex-1 basis-[110px] sm:max-w-[200px]">
          <select id="audit-person" value={person} onChange={(e) => { setPerson(e.target.value); setShown(FIRST_SHOWN); }}>
            <option value="">Everyone</option>
            {people.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </Field>
        <Field label="What" htmlFor="audit-kind" className="min-w-0 flex-1 basis-[110px] sm:max-w-[200px]">
          <select id="audit-kind" value={kind} onChange={(e) => { setKind(e.target.value); setShown(FIRST_SHOWN); }}>
            <option value="">Everything</option>
            {kinds.map((one) => <option key={one.value} value={one.value}>{one.label}</option>)}
          </select>
        </Field>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={load} disabled={loading} className="btn btn-secondary">
            {loading ? <Spinner /> : <RefreshCw />} Refresh
          </button>
          <button type="button" onClick={handleClear} disabled={clearing || events.length === 0} className="btn btn-ghost hover:!text-bad">
            {clearing ? <Spinner /> : <Trash2 />} Clear log
          </button>
        </div>
      </div>

      {failure ? (
        <NotLoaded title="The audit log could not be loaded" error={failure} onRetry={load} />
      ) : loading && events.length === 0 ? (
        <Loading label="Loading the log" />
      ) : events.length === 0 ? (
        <EmptyState art="ledger" title="Nothing recorded yet" text="Sign-ins, and changes to servers, accounts and settings, are listed here as they happen." />
      ) : matching.length === 0 ? (
        <EmptyState
          art="ledger"
          title="Nothing like this was recorded"
          text="Choose somebody else or another kind of event, or look at everything."
          action={<button type="button" className="btn btn-secondary" onClick={() => { setPerson(""); setKind(""); }}>Show everything</button>}
        />
      ) : (
        <>
          {byDay(matching.slice(0, shown), new Date()).map(({ day, events: thatDay }) => (
            <section key={day}>
              <h3 className="border-b border-line bg-[rgb(4_5_10/0.3)] px-4 py-2 text-[12.5px] font-medium text-ink-muted">{day}</h3>
              <ul>{thatDay.map((event) => <AuditRow key={event.id} event={event} />)}</ul>
            </section>
          ))}
          {matching.length > shown && (
            <div className="panel-footer !justify-center">
              <button type="button" className="btn btn-secondary" onClick={() => setShown(shown + FIRST_SHOWN)}>Show older events</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
