import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import axios from "axios";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { CopyButton, EmptyState, Field, Loading, Modal, NotLoaded, PageHeader, Spinner, confirmDialog, toast } from "../components/ui";
import { SectionHead } from "../components/ui/SectionHead";

interface ApiKey { id: string; label: string; created_at: string; last_used_at: string | null }

/** A new key, shown once straight after it is made. */
function NewKeyNotice({ value }: { value: string }) {
  return (
    <div className="callout callout-warn" role="status">
      <TriangleAlert />
      <div className="min-w-0 flex-1">
        <p>
          <strong>Copy this key now.</strong> It will not be shown again. If you lose it, delete the key and create a new one.
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <code className="mono well min-w-0 flex-1 basis-[200px] select-all break-all px-3 py-2 text-ink">{value}</code>
          <CopyButton value={value} label="Copy key" className="btn btn-secondary btn-sm" />
        </div>
      </div>
    </div>
  );
}

function Keys() {
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [failure, setFailure] = useState<unknown>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [newKeyString, setNewKeyString] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    fetchApiKeys();
  }, []);

  const fetchApiKeys = async () => {
    try {
      const res = await axios.get("/api/system/api-keys");
      setApiKeys(res.data);
      setFailure(null);
    } catch (e) {
      setFailure(e);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateKey = async (e: FormEvent) => {
    e.preventDefault();
    setIsProcessing(true);
    try {
      const res = await axios.post("/api/system/api-keys", { label: newKeyLabel });
      setNewKeyString(res.data.key);
      fetchApiKeys();
      setNewKeyLabel("");
    } catch (e) {
      toast.error(e);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeleteKey = async ({ id, label }: ApiKey) => {
    const sure = await confirmDialog({
      title: "Delete this key?",
      body: `Anything that uses ${label} stops working straight away. This cannot be undone.`,
      confirmLabel: "Delete key",
      danger: true,
    });
    if (!sure) return;
    try {
      await axios.delete(`/api/system/api-keys/${id}`);
      fetchApiKeys();
    } catch (e) {
      toast.error(e);
    }
  };

  if (isLoading) {
    return (
      <div className="panel">
        <Loading label="Loading keys" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {newKeyString && !showAddModal && <NewKeyNotice value={newKeyString} />}

      <section className="panel">
        <SectionHead
          art="key"
          title={apiKeys.length > 0 || failure ? "Keys" : "No API keys yet"}
          text="Every key opens the whole panel. Give each script or program its own, so you can take one away without stopping the others."
        >
          <button
            type="button"
            className="btn btn-primary mt-4"
            onClick={() => {
              setNewKeyString(null);
              setShowAddModal(true);
            }}
          >
            <Plus /> Create key
          </button>
        </SectionHead>

        {failure ? (
          <NotLoaded title="The API keys could not be loaded" error={failure} onRetry={fetchApiKeys} />
        ) : apiKeys.length > 0 && (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Created</th>
                  <th className="hidden sm:table-cell">Last used</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {apiKeys.map((key) => (
                  <tr key={key.id}>
                    <td className="font-medium text-ink [overflow-wrap:anywhere]">{key.label}</td>
                    <td className="num whitespace-nowrap">{new Date(key.created_at).toLocaleDateString()}</td>
                    <td className="num hidden whitespace-nowrap sm:table-cell">
                      {key.last_used_at ? new Date(key.last_used_at).toLocaleDateString() : "Never"}
                    </td>
                    <td>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm hover:!text-bad"
                          onClick={() => handleDeleteKey(key)}
                          aria-label={`Delete ${key.label}`}
                          title="Delete key"
                        >
                          <Trash2 />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title={newKeyString ? "Key created" : "Create an API key"}
        footer={
          newKeyString ? (
            <button type="button" className="btn btn-primary" onClick={() => setShowAddModal(false)}>Done</button>
          ) : (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>Cancel</button>
              <button type="submit" form="api-key-form" className="btn btn-primary" disabled={isProcessing}>
                {isProcessing && <Spinner />} Create key
              </button>
            </>
          )
        }
      >
        {newKeyString ? (
          <NewKeyNotice value={newKeyString} />
        ) : (
          <form id="api-key-form" onSubmit={handleCreateKey}>
            <Field label="Name" hint="Optional. Say what will use the key, so you know which one to delete later." htmlFor="api-key-name">
              <input
                id="api-key-name"
                type="text"
                value={newKeyLabel}
                onChange={(e) => setNewKeyLabel(e.target.value)}
                placeholder="Backup script"
              />
            </Field>
          </form>
        )}
      </Modal>
    </div>
  );
}

export default function ApiKeysPage() {
  const { user } = useAuth();

  if (user?.role !== "admin" && user?.role !== "owner") {
    return (
      <div className="page page-narrow">
        <PageHeader title="API keys" />
        <div className="panel">
          <EmptyState
            art="gate"
            title="Only administrators can manage API keys"
            text="Ask an administrator if a script or another program of yours needs a key."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="page page-narrow">
      <PageHeader
        title="API keys"
        description="A key lets a script or another program work with this panel without signing in. Keep each one as safe as a password."
      />
      <Keys />
    </div>
  );
}
