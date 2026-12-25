import React, { useState, useEffect } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { PauseCircle, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { EmptyState, Field, Loading, Modal, NotLoaded, PageHeader, StatusTag, ToggleRow, isRunning, toast } from "../components/ui";
import { shownStatus, softwareLabel } from "../../shared/serverStatus";
import { onDay } from "../lib/when";
import { ServerScene } from "../art/Pictures";

const SUSPEND_CHOICES = [
  { value: "null", label: "Not suspended" },
  { value: "24_hours", label: "24 hours" },
  { value: "1_week", label: "1 week" },
  { value: "1_month", label: "1 month" },
  { value: "2_months", label: "2 months" },
  { value: "permanent", label: "Until an administrator lifts it" },
];

/** A limit with its unit, or nothing when the server has none recorded. */
const amount = (value: any, unit: string) => (value === undefined || value === null || value === "" ? "" : `${value}${unit}`);

export default function AdminServers() {
  const { user } = useAuth();
  const [servers, setServers] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<unknown>(null);
  const [searchTerm, setSearchTerm] = useState("");

  const [editingServer, setEditingServer] = useState<any>(null);
  const [ram, setRam] = useState("");
  const [cpu, setCpu] = useState("");
  const [disk, setDisk] = useState("");
  const [autoRestart, setAutoRestart] = useState(false);

  const [suspendingServer, setSuspendingServer] = useState<any>(null);
  const [suspendDuration, setSuspendDuration] = useState("null");

  const [deletingServer, setDeletingServer] = useState<any>(null);

  const fetchData = async () => {
    try {
      const [serversRes, usersRes] = await Promise.all([
        axios.get("/api/servers"),
        axios.get("/api/system/users")
      ]);
      setServers(serversRes.data);
      setUsers(usersRes.data);
      setFailure(null);
    } catch (e) {
      setFailure(e);
    }
    setLoading(false);
  };

  const isAdmin = user?.role === "admin" || user?.role === "owner";
  useEffect(() => {
    if (isAdmin) fetchData();
  }, [isAdmin]);

  const getUsername = (id: string) => {
    const u = users.find(u => u.id === id);
    return u ? u.username : "Unknown";
  };

  const handleUpdateResources = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await axios.put(`/api/servers/${editingServer.id}/resources`, {
        ram: Number(ram),
        cpu: Number(cpu),
        disk: Number(disk),
        autoRestart: Boolean(autoRestart)
      });
      setEditingServer(null);
      fetchData();
    } catch (e) {
      toast.error(e);
    }
  };

  const handleUpdateSuspend = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const duration = suspendDuration === "null" ? null : suspendDuration;
      await axios.put(`/api/servers/${suspendingServer.id}/suspend`, {
        suspendDuration: duration
      });
      setSuspendingServer(null);
      fetchData();
    } catch (e) {
      toast.error(e);
    }
  };

  const handleDelete = async () => {
    try {
      await axios.delete(`/api/servers/${deletingServer.id}`);
      setDeletingServer(null);
      fetchData();
    } catch (e) {
      toast.error(e);
    }
  };

  const filteredServers = servers.filter(s =>
    s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.id.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (!isAdmin) {
    return (
      <div className="page">
        <PageHeader title="All servers" />
        <div className="panel">
          <EmptyState art="gate" title="Only administrators can see all servers" text="The servers you have access to are on the Servers page." action={<Link to="/servers" className="btn btn-secondary">Open Servers</Link>} />
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="All servers"
        description="Every server on this panel, whoever owns it. Change what a server may use, suspend it, or delete it."
      />

      <div className="mb-4">
        <div className="field-icon w-full sm:w-80">
          <Search />
          <input
            type="search"
            placeholder="Find by name or ID"
            aria-label="Find a server by name or ID"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <div className="panel">
          <Loading label="Loading servers" />
        </div>
      ) : failure ? (
        <div className="panel">
          <NotLoaded title="The servers could not be loaded" error={failure} onRetry={fetchData} />
        </div>
      ) : filteredServers.length === 0 ? (
        <div className="panel">
          {servers.length === 0 ? (
            <EmptyState
              art="plot"
              title="No servers to show"
              text="When someone creates a server on this panel, it is listed here."
            />
          ) : (
            <EmptyState
              art="signpost"
              title="No server matches"
              text="Try a different name or ID, or show every server."
              action={<button type="button" className="btn btn-secondary" onClick={() => setSearchTerm("")}>Show all servers</button>}
            />
          )}
        </div>
      ) : (
        <div className="panel @container">
          <table className="table">
            <thead>
              <tr>
                <th>Server</th>
                <th className="hidden @4xl:table-cell">Owner</th>
                <th className="hidden @xl:table-cell">Status</th>
                <th className="hidden text-right @4xl:table-cell">Memory</th>
                <th className="hidden text-right @4xl:table-cell">CPU</th>
                <th className="hidden text-right @4xl:table-cell">Disk</th>
                <th className="hidden @xl:table-cell"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filteredServers.map(server => {
                const running = isRunning(server.status, server.suspended);
                const status = <StatusTag status={shownStatus(server)} suspended={server.suspended} />;
                const actions = (
                  <RowActions
                    server={server}
                    setEditingServer={setEditingServer}
                    setRam={setRam}
                    setCpu={setCpu}
                    setDisk={setDisk}
                    setSuspendingServer={setSuspendingServer}
                    setSuspendDuration={setSuspendDuration}
                    setDeletingServer={setDeletingServer}
                    setAutoRestart={setAutoRestart}
                  />
                );
                return (
                  <tr key={server.id} className={running ? "lamplit-row" : ""}>
                    <td>
                      <div className="flex items-center gap-3.5 py-1">
                        <ServerScene server={server} lit={running} className="scene-tile h-[72px] w-24" />
                        <div className="min-w-0 [overflow-wrap:anywhere]">
                          <Link to={`/servers/${server.id}`} className="text-[14px] font-semibold text-ink hover:text-accent">{server.name}</Link>
                          <p className="text-[12.5px]">{softwareLabel(server.type, server.version) || "Unknown software"}</p>
                          <p className="text-[12.5px] @4xl:hidden">Owner: {getUsername(server.owner)}</p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between py-1 @xl:hidden">{status}{actions}</div>
                    </td>
                    <td className="hidden @4xl:table-cell">{getUsername(server.owner)}</td>
                    <td className="hidden @xl:table-cell">{status}</td>
                    <td className="num hidden whitespace-nowrap text-right @4xl:table-cell">{amount(server.ram, " GB")}</td>
                    <td className="num hidden whitespace-nowrap text-right @4xl:table-cell">{amount(server.cpu, "%")}</td>
                    <td className="num hidden whitespace-nowrap text-right @4xl:table-cell">{amount(server.disk, " GB")}</td>
                    <td className="hidden @xl:table-cell">{actions}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(editingServer)}
        onClose={() => setEditingServer(null)}
        title={`Limits for ${editingServer?.name ?? "this server"}`}
        footer={
          <>
            <button type="button" onClick={() => setEditingServer(null)} className="btn btn-secondary">Cancel</button>
            <button type="submit" form="server-limits-form" className="btn btn-primary">Save limits</button>
          </>
        }
      >
        <form id="server-limits-form" onSubmit={handleUpdateResources} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Memory (GB)" htmlFor="server-limit-ram">
              <input id="server-limit-ram" type="number" value={ram} onChange={e => setRam(e.target.value)} required min="1" />
            </Field>
            <Field label="CPU (%)" htmlFor="server-limit-cpu">
              <input id="server-limit-cpu" type="number" value={cpu} onChange={e => setCpu(e.target.value)} required min="25" />
            </Field>
            <Field label="Disk (GB)" htmlFor="server-limit-disk">
              <input id="server-limit-disk" type="number" value={disk} onChange={e => setDisk(e.target.value)} required min="1" />
            </Field>
          </div>
          <div className="border-t border-line">
            <ToggleRow
              title="Start again after a crash"
              text="The panel starts the server again if it stops on its own."
              checked={autoRestart}
              onChange={setAutoRestart}
            />
          </div>
          <p className="text-[12.5px] text-ink-muted">A running server may be stopped so the new limits can apply. Start it again afterwards.</p>
        </form>
      </Modal>

      <Modal
        open={Boolean(suspendingServer)}
        onClose={() => setSuspendingServer(null)}
        title={`Suspension for ${suspendingServer?.name ?? "this server"}`}
        footer={
          <>
            <button type="button" onClick={() => setSuspendingServer(null)} className="btn btn-secondary">Cancel</button>
            <button type="submit" form="server-suspend-form" className="btn btn-primary">Save suspension</button>
          </>
        }
      >
        <form id="server-suspend-form" onSubmit={handleUpdateSuspend}>
          <Field
            label="Suspension"
            hint={`A suspended server is stopped, and nobody can start it until the suspension is over.${suspendingServer?.suspendedUntil ? ` This one ends ${onDay(suspendingServer.suspendedUntil)}.` : ""}`}
            htmlFor="server-suspend-duration"
          >
            <select id="server-suspend-duration" value={suspendDuration} onChange={e => setSuspendDuration(e.target.value)}>
              {SUSPEND_CHOICES.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </select>
          </Field>
        </form>
      </Modal>

      <Modal
        open={Boolean(deletingServer)}
        onClose={() => setDeletingServer(null)}
        title="Delete this server?"
        footer={
          <>
            <button type="button" onClick={() => setDeletingServer(null)} className="btn btn-secondary">Cancel</button>
            <button type="button" onClick={handleDelete} className="btn btn-danger">Delete server</button>
          </>
        }
      >
        <p className="text-[13.5px] leading-relaxed text-ink-muted">
          <strong className="font-medium text-ink">{deletingServer?.name}</strong> and all of its files are removed from the panel. This cannot be undone. Backups already made stay in the panel's data folder.
        </p>
      </Modal>
    </div>
  );
}


function RowActions({ server, setEditingServer, setRam, setCpu, setDisk, setSuspendingServer, setSuspendDuration, setDeletingServer, setAutoRestart }: any) {
  return (
    <div className="flex justify-end gap-0.5">
      <button
        type="button"
        onClick={() => {
          setEditingServer(server);
          setRam(server.ram.toString());
          setCpu(server.cpu.toString());
          setDisk(server.disk.toString());
          setAutoRestart(Boolean(server.autoRestart));
        }}
        className="btn btn-ghost btn-icon btn-sm"
        aria-label={`Change limits for ${server.name}`}
        title="Change limits"
      >
        <SlidersHorizontal />
      </button>
      <button
        type="button"
        onClick={() => {
          setSuspendingServer(server);
          setSuspendDuration(server.suspendDuration || "null");
        }}
        className="btn btn-ghost btn-icon btn-sm"
        aria-label={server.suspended ? `Change the suspension of ${server.name}` : `Suspend ${server.name}`}
        title={server.suspended ? "Change suspension" : "Suspend server"}
      >
        <PauseCircle />
      </button>
      <button
        type="button"
        onClick={() => {
          setDeletingServer(server);
        }}
        className="btn btn-ghost btn-icon btn-sm hover:!text-bad"
        aria-label={`Delete ${server.name}`}
        title="Delete server"
      >
        <Trash2 />
      </button>
    </div>
  );
}
