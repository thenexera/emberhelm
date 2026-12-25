import React, { useEffect, useState } from "react";
import axios from "axios";
import { Send } from "lucide-react";
import { Field, Loading, NotLoaded, Spinner, ToggleRow } from "../ui";
import { SaveFooter, SectionHead } from "../ui/SectionHead";
import { type Message, Notice, type SectionProps } from "./parts";

const ALERT_KINDS = [
  {
    key: "crash" as const,
    title: "A server crashes",
    text: "A running server stops on its own or runs out of memory.",
  },
  {
    key: "security" as const,
    title: "Sign-in problems",
    text: "Failed sign-ins, wrong two-step codes, and addresses blocked after too many attempts.",
  },
  {
    key: "backups" as const,
    title: "Backups and restores",
    text: "A scheduled backup finishes, or a backup is restored.",
  },
  {
    key: "serverLifecycle" as const,
    title: "Servers started and stopped",
    text: "An administrator starts or stops a server.",
  },
];

const NO_CHOICES_YET = { webhookUrl: "", crash: true, security: true, backups: true, serverLifecycle: false };

export function DiscordAlerts({ onUnsaved }: SectionProps) {
  const [saved, setSaved] = useState(NO_CHOICES_YET);
  const [shown, setShown] = useState(NO_CHOICES_YET);
  const [failure, setFailure] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<Message | null>(null);

  const load = () => {
    setLoading(true);
    axios
      .get("/api/system/settings/notifications")
      .then(({ data }) => {
        const now = {
          webhookUrl: data?.discordWebhookUrl || "",
          crash: data?.discordAlerts?.crash !== false,
          security: data?.discordAlerts?.security !== false,
          backups: data?.discordAlerts?.backups !== false,
          serverLifecycle: Boolean(data?.discordAlerts?.serverLifecycle),
        };
        setSaved(now);
        setShown(now);
        setFailure(null);
      })
      .catch(setFailure)
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const unsaved = (Object.keys(saved) as (keyof typeof saved)[]).some((key) => shown[key] !== saved[key]);
  useEffect(() => onUnsaved(unsaved), [unsaved]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      setSaving(true);
      const { webhookUrl, ...alerts } = shown;
      await axios.put("/api/system/settings", {
        discordWebhookUrl: webhookUrl.trim(),
        discordAlerts: alerts,
      });
      const now = { ...shown, webhookUrl: webhookUrl.trim() };
      setSaved(now);
      setShown(now);
      setMsg({ text: "Alert settings saved.", type: "success" });
    } catch (err: any) {
      setMsg({
        text: err.response?.data?.error || "The alert settings could not be saved. Check the webhook address and try again.",
        type: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setMsg(null);
    try {
      setTesting(true);
      await axios.post("/api/system/settings/notifications/test", {
        webhookUrl: shown.webhookUrl.trim(),
      });
      setMsg({ text: "Test message sent. Look for it in your Discord channel.", type: "success" });
    } catch (err: any) {
      setMsg({
        text: err.response?.data?.error || "The test message could not be sent. Check the webhook address and try again.",
        type: "error",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="panel">
      <SectionHead art="bell" title="Discord alerts" text="The panel posts a message to a Discord channel when something here needs your attention." />

      {loading ? (
        <Loading label="Loading alert settings" />
      ) : failure ? (
        <NotLoaded title="The alert settings could not be loaded" error={failure} onRetry={load} />
      ) : (
        <form onSubmit={handleSave}>
          <div className="panel-body space-y-5">
            <Notice message={msg} />

            <Field
              label="Webhook address"
              hint="In Discord, open the channel's settings, choose Integrations, create a webhook and copy its URL."
              htmlFor="discord-webhook-url"
              className="max-w-[560px]"
            >
              <input
                id="discord-webhook-url"
                type="url"
                value={shown.webhookUrl}
                onChange={(e) => setShown((was) => ({ ...was, webhookUrl: e.target.value }))}
                placeholder="https://discord.com/api/webhooks/..."
                className="mono"
              />
            </Field>

            <div>
              <p className="field-label">Send a message when</p>
              <div className="divide-y divide-line border-t border-line">
                {ALERT_KINDS.map((item) => (
                  <ToggleRow
                    key={item.key}
                    title={item.title}
                    text={item.text}
                    checked={shown[item.key]}
                    onChange={(next) => setShown((was) => ({ ...was, [item.key]: next }))}
                  />
                ))}
              </div>
            </div>
          </div>

          <SaveFooter changed={unsaved} saving={saving} onUndo={() => setShown(saved)}>
            <button type="button" onClick={handleTest} disabled={testing || !shown.webhookUrl.trim()} className="btn btn-secondary">
              {testing ? <Spinner /> : <Send />} Send test message
            </button>
          </SaveFooter>
        </form>
      )}
    </section>
  );
}
