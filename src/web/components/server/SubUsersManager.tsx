import { useCallback, useState, useEffect } from "react";
import axios from "axios";
import { Pencil, Trash2, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";
import { useServers } from "../../hooks/usePanelData";
import { EmptyState, Field, Loading, Modal, NotLoaded, Spinner, confirmDialog, toast } from "../ui";

interface SubUsersManagerProps {
  serverId: string;
}

interface Permission {
  id: string;
  label: string;
  text: string;
  /** Another permission without which this one opens nothing. */
  needs?: string;
}

/** What each permission really lets somebody do, as the server enforces it. */
const PERMISSION_GROUPS: { name: string; text?: string; items: Permission[] }[] = [
  {
    name: "Running it",
    text: "Any of these also opens the player list and the console. Whoever can use the console can send every command there is.",
    items: [
      { id: "start", label: "Start", text: "Start the server." },
      { id: "stop", label: "Stop", text: "Stop it, or end it at once if it hangs." },
      { id: "restart", label: "Restart", text: "Stop it and start it again." },
    ],
  },
  {
    name: "What is in it",
    items: [
      { id: "plugins", label: "Plugins", text: "Add, change and remove plugins." },
      { id: "mods", label: "Mods", text: "Add, change and remove mods and modpacks." },
      { id: "files", label: "Files", text: "Read, change and delete every file, the worlds too. Includes SFTP, shaders and resource packs." },
      { id: "backup", label: "Backups", text: "Create, download, restore and delete backups." },
    ],
  },
  {
    name: "How it is set up",
    items: [
      { id: "properties", label: "Properties", text: "Change the game's settings, such as the difficulty.", needs: "files" },
      { id: "settings", label: "Settings", text: "Change the software, its version and the address." },
    ],
  },
];
const PERMISSIONS = PERMISSION_GROUPS.flatMap((group) => group.items);

/** Where whoever runs the panel makes accounts. */
const ACCOUNTS = "/admin/settings?section=users";

/** Everybody with access to the files knows the same password, so it ends when one of them loses that access. */
const SFTP_ENDED = "The SFTP password of this server no longer works, because that person knew it. Make a new one on the SFTP page.";

export default function SubUsersManager({ serverId }: SubUsersManagerProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "owner";
  const { enableRegistration } = useSettings();
  const { servers } = useServers();
  const ownerId = servers.find((s) => s.id === serverId)?.owner;
  const [subUsers, setSubUsers] = useState<any[]>([]);
  const [availableUsers, setAvailableUsers] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [failure, setFailure] = useState<unknown>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<string>("");
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // Kept the same between renders so the open dialog is not disturbed each time the server's state is refreshed.
  const closeModal = useCallback(() => setShowAddModal(false), []);

  useEffect(() => {
    fetchData();
  }, [serverId]);

  const fetchData = async () => {
    try {
      const res = await axios.get(`/api/servers/${serverId}/subusers`);
      // Older versions could save somebody without a list of rights. They may do nothing but look.
      setSubUsers((res.data.subUsers || []).map((su: any) => ({ ...su, permissions: su.permissions || [] })));
      setAvailableUsers(res.data.availableUsers || []);
      setFailure(null);
    } catch (e) {
      setFailure(e);
    } finally {
      setIsLoading(false);
    }
  };

  const getUsername = (userId: string) => {
    const u = availableUsers.find(u => u.id === userId);
    return u ? u.username : userId;
  };

  const handleSave = async () => {
    const userId = editingUser ? editingUser.userId : selectedUser;

    try {
      setIsSaving(true);
      const { data } = await axios.post(`/api/servers/${serverId}/subusers`, {
        userId,
        permissions: selectedPermissions
      });
      toast.success(editingUser ? `Permissions saved for ${getUsername(userId)}.` : `${getUsername(userId)} added.`);
      if (data?.sftpEnded) toast.info(SFTP_ENDED);
      setShowAddModal(false);
      fetchData();
    } catch (e) {
      console.error("Failed to save subuser", e);
      toast.error(e);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (userId: string) => {
    const name = getUsername(userId);
    const sure = await confirmDialog({
      title: `Remove ${name}?`,
      body: `${name} loses the access they were given to this server. Their account is not deleted.`,
      confirmLabel: "Remove person",
      danger: true,
    });
    if (!sure) return;
    try {
      const { data } = await axios.delete(`/api/servers/${serverId}/subusers/${userId}`);
      toast.success(`${name} removed.`);
      if (data?.sftpEnded) toast.info(SFTP_ENDED);
      fetchData();
    } catch (e) {
      console.error("Failed to delete subuser", e);
      toast.error(e);
    }
  };

  const togglePermission = (permId: string) => {
    setSelectedPermissions(prev =>
      prev.includes(permId)
        ? prev.filter(p => p !== permId)
        : [...prev, permId]
    );
  };

  if (isLoading) {
    return <Loading className="flex-1" />;
  }

  // Everybody who can still be added. The server's owner has every permission already.
  const unassignedUsers = availableUsers.filter(u => u.id !== ownerId && !subUsers.some(su => su.userId === u.id));
  const nobodyLeft = !editingUser && unassignedUsers.length === 0;
  const hasAll = selectedPermissions.length === PERMISSIONS.length;

  const openDialog = (person: any | null) => {
    setEditingUser(person);
    setSelectedUser("");
    setSelectedPermissions(person?.permissions ?? []);
    setShowAddModal(true);
  };

  const addPerson = (
    <button type="button" onClick={() => openDialog(null)} className="btn btn-primary">
      <UserPlus /> Add person
    </button>
  );

  return (
    <div className="page">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="section-title">Sub-users</h2>
          <p className="mt-1 max-w-[68ch] text-[13px] text-ink-muted">
            People who help with this server. A lit lamp is something they can do, and everything else stays closed to them.
          </p>
        </div>
        {subUsers.length > 0 && !failure && addPerson}
      </div>

      {failure ? (
        <div className="panel">
          <NotLoaded title="The people with access could not be loaded" error={failure} onRetry={fetchData} />
        </div>
      ) : subUsers.length === 0 ? (
        <div className="panel">
          <EmptyState
            art="gate"
            title="No one else has access yet"
            text="Add a person to let them help run this server. You choose what they can use."
            action={addPerson}
          />
        </div>
      ) : (
        <ul className="panel">
          {subUsers.map((su) => {
            const name = getUsername(su.userId);
            return (
              <li key={su.userId} className="row flex-wrap gap-x-5 gap-y-3 !py-3.5">
                <span className="monogram">{name[0]?.toUpperCase()}</span>
                <div className="min-w-0 flex-1 sm:flex-none sm:basis-[170px]">
                  <p className="truncate text-[13.5px] font-medium text-ink" title={name}>{name}</p>
                  <p className="num mt-0.5 text-[12.5px] text-ink-muted">{su.permissions.length} of {PERMISSIONS.length} permissions</p>
                </div>
                <ul className="grid min-w-0 grid-cols-3 gap-x-3 gap-y-1.5 max-xl:basis-full sm:grid-cols-5 sm:max-xl:order-last xl:flex-1">
                  {PERMISSIONS.map((perm) => {
                    const allowed = su.permissions.includes(perm.id);
                    return (
                      <li key={perm.id} className={`flex items-center gap-2 text-[13px] ${allowed ? "text-ink" : "text-ink-faint"}`}>
                        <span className={`lamp ${allowed ? "lamp-ok" : ""}`} aria-hidden="true" />
                        {perm.label}
                        {!allowed && <span className="sr-only">not allowed</span>}
                      </li>
                    );
                  })}
                </ul>
                <div className="flex gap-1.5 max-sm:basis-full max-sm:*:flex-1 sm:ml-auto">
                  <button type="button" onClick={() => openDialog(su)} className="btn btn-secondary btn-sm max-sm:h-10">
                    <Pencil /> Change
                  </button>
                  <button type="button" onClick={() => handleDelete(su.userId)} className="btn btn-ghost btn-sm hover:!text-bad max-sm:h-10">
                    <Trash2 /> Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={showAddModal}
        onClose={closeModal}
        title={editingUser ? <span className="wrap-anywhere">What {getUsername(editingUser.userId)} can do</span> : "Add person"}
        size={nobodyLeft ? "md" : "lg"}
        dismissable={!isSaving}
        footer={nobodyLeft ? (
          <button type="button" onClick={closeModal} className="btn btn-secondary">Close</button>
        ) : (
          <>
            <button type="button" onClick={closeModal} disabled={isSaving} className="btn btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || (!editingUser && !selectedUser) || selectedPermissions.length === 0}
              className="btn btn-primary"
            >
              {isSaving && <Spinner />}
              {editingUser ? "Save changes" : "Add person"}
            </button>
          </>
        )}
      >
        {nobodyLeft ? (
          <EmptyState
            art="key"
            className="py-2"
            title="There is nobody left to add"
            text={`Everyone with an account on this panel already has access to this server. Somebody new needs an account first. ${
              isAdmin ? "Create one for them, then come back here to add them."
                : enableRegistration ? "They can create one on the sign-in page."
                : "Whoever runs this panel can create one for them."
            }`}
            action={isAdmin && <Link to={ACCOUNTS} className="btn btn-primary"><UserPlus /> Create an account</Link>}
          />
        ) : (
          <>
            {!editingUser && (
              <Field
                label="Person"
                htmlFor="subuser-person"
                className="mb-5"
                hint={<>Somebody who already has an account on this panel.{isAdmin && <> Not in the list? <Link to={ACCOUNTS} className="link">Create an account</Link> for them first.</>}</>}
              >
                <select id="subuser-person" value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
                  <option value="" disabled>Choose a person</option>
                  {unassignedUsers.map(u => (
                    <option key={u.id} value={u.id}>{u.username}</option>
                  ))}
                </select>
              </Field>
            )}

            <div className="flex items-center justify-between gap-3">
              <p className="text-[13.5px] text-ink">Light a lamp for each thing they may do.</p>
              <button type="button" onClick={() => setSelectedPermissions(hasAll ? [] : PERMISSIONS.map(p => p.id))} className="btn btn-ghost btn-sm shrink-0">
                {hasAll ? "Clear all" : "Select all"}
              </button>
            </div>

            {PERMISSION_GROUPS.map((group) => (
              <div key={group.name} role="group" aria-label={group.name} className="mt-4">
                <p className="text-[13.5px] font-medium text-ink">{group.name}</p>
                {group.text && <p className="mt-0.5 text-[12.5px] text-ink-muted">{group.text}</p>}
                <div className={`mt-2.5 grid gap-2.5 ${group.items.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                  {group.items.map((perm) => {
                    const isSelected = selectedPermissions.includes(perm.id);
                    return (
                      <button key={perm.id} type="button" role="checkbox" aria-checked={isSelected} onClick={() => togglePermission(perm.id)} className="choice choice-tile">
                        <span className={`lamp mt-[5px] ${isSelected ? "lamp-ok" : ""}`} aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block text-[13.5px] font-medium text-ink">{perm.label}</span>
                          <span className="mt-0.5 block text-[12.5px] text-ink-muted">
                            {perm.text}
                            {/* The game's settings are a file, which the server only hands to people who may see files. */}
                            {perm.needs && <span className={isSelected && !selectedPermissions.includes(perm.needs) ? "text-warn" : ""}> Works only together with Files.</span>}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
      </Modal>
    </div>
  );
}
