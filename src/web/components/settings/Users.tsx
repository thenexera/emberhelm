import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import axios from "axios";
import { KeyRound, Search, SlidersHorizontal, Trash2, UserPlus } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { EmptyState, Field, Loading, Modal, NotLoaded, Spinner, confirmDialog, toast } from "../ui";
import { SectionHead } from "../ui/SectionHead";
import { type SectionProps, failed } from "./parts";

interface Limits { maxServers: number; maxRamGb: number; maxDiskGb: number }
interface Person { id: string; username: string; role: string; quota?: Partial<Limits> | null }

const NO_LIMITS: Limits = { maxServers: 0, maxRamGb: 0, maxDiskGb: 0 };
const LIMITS = [
  { key: "maxServers", label: "Servers" },
  { key: "maxRamGb", label: "Memory (GB)" },
  { key: "maxDiskGb", label: "Disk (GB)" },
] as const;
const NOBODY = { username: "", password: "", role: "user" };
const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Administrator", user: "User" };
/** From this many people on, there is a box to find one. */
const MANY = 9;

/** What a person's servers may use in total, in words. */
function limitsText(u: Person): string {
  if (u.role === "owner") return "No limits";
  const quota = u.quota;
  if (!quota) return u.role === "user" ? "Panel default" : "No limits";
  if (!quota.maxServers && !quota.maxRamGb && !quota.maxDiskGb) return "No limits";
  return [
    quota.maxServers ? `${quota.maxServers} ${quota.maxServers === 1 ? "server" : "servers"}` : "no server limit",
    quota.maxRamGb ? `${quota.maxRamGb} GB memory` : "no memory limit",
    quota.maxDiskGb ? `${quota.maxDiskGb} GB disk` : "no disk limit",
  ].join(", ");
}

/** Says so when passwords for files ended together with a password or a role. */
const tellEnded = (count: number | undefined) => {
  if (count) toast.info(`${count === 1 ? "One SFTP password" : `${count} SFTP passwords`} ended with it, because this person knew ${count === 1 ? "it" : "them"}. Make a new one on the server's SFTP page.`);
};

export function Users({ onUnsaved }: SectionProps) {
  const { user, logout } = useAuth();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [typed, setTyped] = useState(NOBODY);
  const [creating, setCreating] = useState(false);
  const [wanted, setWanted] = useState("");
  /** The window that is open, and whom it is about. */
  const [open, setOpen] = useState<{ what: "limits" | "password"; person: Person } | null>(null);
  const [limits, setLimits] = useState(NO_LIMITS);
  const [newPassword, setNewPassword] = useState("");

  const load = () => axios.get<Person[]>("/api/system/users").then(({ data }) => { setPeople(data); setFailure(null); }, setFailure);
  useEffect(() => { void load(); }, []);
  const unsaved = Boolean(typed.username || typed.password);
  useEffect(() => onUnsaved(unsaved), [unsaved]);

  const close = () => setOpen(null);
  const listed = (people ?? []).filter((u) => u.username.toLowerCase().includes(wanted.trim().toLowerCase()));

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await axios.post("/api/system/users", typed);
      setTyped(NOBODY);
      toast.success("User created.");
      await load();
    } catch (error) {
      failed(error, "The user could not be created. Try again.");
    }
    setCreating(false);
  };

  const changeRole = async ({ id }: Person, newRole: string) => {
    try {
      const { data } = await axios.put(`/api/system/users/${id}/role`, { newRole });
      tellEnded(data?.sftpEnded);
      await load();
    } catch (error) {
      failed(error, "The role could not be changed. Try again.");
    }
  };

  const saveLimits = async () => {
    try {
      await axios.put(`/api/system/users/${open!.person.id}/quota`, limits);
      close();
      await load();
    } catch (error) {
      failed(error, "The limits could not be saved. Try again.");
    }
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    const { id } = open!.person;
    try {
      const { data } = await axios.put(`/api/system/users/${id}/password`, { newPassword });
      toast.success("Password changed.");
      tellEnded(data?.sftpEnded);
      close();
      if (id === user.id) logout();
    } catch (error) {
      failed(error, "The password could not be changed. Try again.");
    }
  };

  const remove = async ({ id, username }: Person) => {
    const sure = await confirmDialog({
      title: "Delete this user?",
      body: `${username} will no longer be able to sign in. Servers they own stay on the panel. This cannot be undone.`,
      confirmLabel: "Delete user",
      danger: true,
    });
    if (!sure) return;
    try {
      await axios.delete(`/api/system/users/${id}`);
      await load();
    } catch (error) {
      failed(error, "The user could not be deleted. Try again.");
    }
  };

  return (
    <div className="space-y-5">
      <section className="panel">
        <SectionHead art="gate" title="Users" text="Everybody who can sign in to this panel. A user looks after their own servers. An administrator also sees everybody else's, and these settings." />
        <form
          onSubmit={create}
          className="panel-body grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px_auto]"
        >
          <h3 className="section-title sm:col-span-2 xl:col-span-4">Add a user</h3>
          <Field label="Username" htmlFor="new-user-name">
            <input
              id="new-user-name"
              required
              value={typed.username}
              onChange={(e) => setTyped((now) => ({ ...now, username: e.target.value }))}
              type="text"
              autoComplete="off"
            />
          </Field>
          <Field label="Password (at least 8 characters)" htmlFor="new-user-password">
            <input
              id="new-user-password"
              required
              minLength={8}
              value={typed.password}
              onChange={(e) => setTyped((now) => ({ ...now, password: e.target.value }))}
              type="password"
              autoComplete="new-password"
            />
          </Field>
          <Field label="Role" htmlFor="new-user-role">
            <select id="new-user-role" value={typed.role} onChange={(e) => setTyped((now) => ({ ...now, role: e.target.value }))}>
              <option value="user">User</option>
              {user?.role === 'owner' && <option value="admin">Administrator</option>}
            </select>
          </Field>
          <button disabled={creating} type="submit" className="btn btn-primary">
            {creating ? <Spinner /> : <UserPlus />} Create user
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-header flex-wrap">
          <h2 className="section-title">{people && people.length > 1 ? `${people.length} people` : "People"}</h2>
          {people && people.length >= MANY && (
            <div className="field-icon w-full sm:w-60">
              <Search />
              <input type="search" placeholder="Find by name" aria-label="Find a user by name" value={wanted} onChange={(e) => setWanted(e.target.value)} />
            </div>
          )}
        </div>

        {failure ? (
          <NotLoaded title="The users could not be loaded" error={failure} onRetry={load} />
        ) : !people ? (
          <Loading label="Loading users" />
        ) : listed.length === 0 ? (
          <EmptyState
            art="signpost"
            title="Nobody by that name"
            action={<button type="button" className="btn btn-secondary" onClick={() => setWanted("")}>Show everybody</button>}
          />
        ) : (
          <ul>
            {listed.map((u) => {
              const canChangeRole = user?.role === 'owner' && u.role !== 'owner';
              const mayChange = u.role !== 'owner' && (user?.role === 'owner' || u.role !== 'admin');
              return (
                <li key={u.id} className="row row-hover flex-wrap gap-y-2">
                  <span className="monogram" aria-hidden="true">{(u.username[0] || "?").toUpperCase()}</span>
                  <div className="min-w-0 flex-1 basis-[130px]">
                    <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
                      <span className="[overflow-wrap:anywhere]">{u.username}</span>
                      {u.id === user?.id && <span className="tag">You</span>}
                    </p>
                    <p className="text-[12.5px] text-ink-muted">{limitsText(u)}</p>
                  </div>
                  <div className={`flex items-center gap-1 ${mayChange ? "max-sm:w-full" : ""}`}>
                    {canChangeRole ? (
                      <select
                        value={u.role}
                        onChange={(e) => changeRole(u, e.target.value)}
                        aria-label={`Role of ${u.username}`}
                        className="mr-1 sm:!w-[150px] max-sm:min-w-0 max-sm:flex-1"
                      >
                        <option value="user">User</option>
                        <option value="admin">Administrator</option>
                      </select>
                    ) : (
                      <span className="mr-2 text-[13px] text-ink max-sm:flex-1">{ROLE_LABEL[u.role] ?? u.role}</span>
                    )}
                    {mayChange && (
                      <button
                        type="button"
                        onClick={() => { setLimits({ ...NO_LIMITS, ...u.quota }); setOpen({ what: "limits", person: u }); }}
                        className="btn btn-ghost btn-icon"
                        aria-label={`Change limits for ${u.username}`}
                        title="Change limits"
                      >
                        <SlidersHorizontal />
                      </button>
                    )}
                    {mayChange && (
                      <button
                        type="button"
                        onClick={() => { setNewPassword(""); setOpen({ what: "password", person: u }); }}
                        className="btn btn-ghost btn-icon"
                        aria-label={`Change password for ${u.username}`}
                        title="Change password"
                      >
                        <KeyRound />
                      </button>
                    )}
                    {mayChange && (
                      <button
                        type="button"
                        onClick={() => remove(u)}
                        className="btn btn-ghost btn-icon hover:!text-bad"
                        aria-label={`Delete ${u.username}`}
                        title="Delete user"
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Modal
        open={open?.what === "limits"}
        onClose={close}
        title={`Limits for ${open?.person.username ?? "this user"}`}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={saveLimits}>Save limits</button>
          </>
        }
      >
        <p className="mb-4 text-[13px] text-ink-muted">
          The most this person's servers may use in total. The panel checks it when a server is created for them. Enter 0 for no limit.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          {LIMITS.map(({ key, label }) => (
            <Field key={key} label={label} htmlFor={`person-${key}`}>
              <input id={`person-${key}`} type="number" min={0} value={limits[key]} onChange={(e) => setLimits((now) => ({ ...now, [key]: Number(e.target.value) }))} />
            </Field>
          ))}
        </div>
      </Modal>

      <Modal
        open={open?.what === "password"}
        onClose={close}
        title={`Change password for ${open?.person.username ?? "this user"}`}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" form="user-password-form" className="btn btn-primary">Save password</button>
          </>
        }
      >
        <form id="user-password-form" onSubmit={savePassword}>
          <Field label="New password" hint="At least 8 characters. They use it the next time they sign in." htmlFor="user-new-password">
            <input
              id="user-new-password"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
