import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Lock } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { type PanelSettings, useSettings } from "../../context/SettingsContext";
import { Field, ToggleRow } from "../ui";
import { SaveFooter, SectionHead } from "../ui/SectionHead";
import { type Message, Notice, type SectionProps, Steps, saidBy } from "./parts";

const DETAILS = [
  { key: "firebaseApiKey", id: "firebase-api-key", label: "API key", example: "AIzaSy..." },
  { key: "firebaseAuthDomain", id: "firebase-auth-domain", label: "Auth domain", example: "your-project.firebaseapp.com" },
  { key: "firebaseProjectId", id: "firebase-project-id", label: "Project ID", example: "your-project-id" },
  { key: "firebaseStorageBucket", id: "firebase-storage-bucket", label: "Storage bucket (optional)", example: "your-project.appspot.com", optional: true },
  { key: "firebaseMessagingSenderId", id: "firebase-sender-id", label: "Messaging sender ID (optional)", example: "1234567890", optional: true },
  { key: "firebaseAppId", id: "firebase-app-id", label: "App ID (optional)", example: "1:1234567890:web:abcdef", optional: true },
] as const;
const KEYS = ["enableGoogleLogin", ...DETAILS.map(({ key }) => key)] as const;
type Google = Pick<PanelSettings, (typeof KEYS)[number]>;
const googleOf = (from: Google) => Object.fromEntries(KEYS.map((key) => [key, from[key]])) as Google;

const Name = ({ children }: { children: ReactNode }) => <strong className="font-medium text-ink">{children}</strong>;
const STEPS = [
  <>Open the <a href="https://console.firebase.google.com" target="_blank" rel="noreferrer" className="link">Firebase console</a> and create a free project.</>,
  <>Go to <Name>Authentication</Name>, open <Name>Sign-in method</Name> and turn on <Name>Google</Name>.</>,
  <>Still in Authentication, open <Name>Settings</Name>, then <Name>Authorized domains</Name>, and add the domain or IP address of this panel.</>,
  <>Go to <Name>Project settings</Name>, then <Name>General</Name>, then <Name>Your apps</Name>. Create a web app and copy its configuration into the fields below.</>,
];

export function GoogleSignIn({ onUnsaved }: SectionProps) {
  const isOwner = useAuth().user?.role === "owner";
  const settings = useSettings();
  const { saveSettings } = settings;
  const saved = JSON.stringify(googleOf(settings));
  const [typed, setTyped] = useState<Google>(() => googleOf(settings));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const undo = () => setTyped(JSON.parse(saved));
  useEffect(undo, [saved]);
  const unsaved = JSON.stringify(typed) !== saved;
  useEffect(() => onUnsaved(unsaved), [unsaved]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await saveSettings(typed);
      setMessage({
        type: "success",
        text: `Google sign-in settings saved.${typed.enableGoogleLogin ? " Try it once in a private window, because only a real sign-in shows whether the details are right." : ""}`,
      });
    } catch (error) {
      setMessage({ type: "error", text: saidBy(error, "The Google sign-in settings could not be saved. Try again.") });
    }
    setSaving(false);
  };

  return (
    <form className="panel" onSubmit={save}>
      <SectionHead art="key" title="Google sign-in" text="People can sign in with their Google account instead of a password. This works through Firebase, a Google service, so the panel needs the details of a Firebase project." />
      <div className="panel-body space-y-6">
        <Steps steps={STEPS} />
        {!isOwner && (
          <div className="callout callout-info">
            <Lock />
            <span>Only the owner of this panel can change this, because the project decides who somebody is.</span>
          </div>
        )}
        <fieldset disabled={!isOwner} className="min-w-0 space-y-6">
          <div className="grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
            {DETAILS.map(({ key, id, label, example, ...more }) => (
              <Field key={key} label={label} htmlFor={id}>
                <input
                  id={id}
                  type="text"
                  className="mono"
                  required={typed.enableGoogleLogin && !("optional" in more)}
                  placeholder={example}
                  value={typed[key]}
                  onChange={(e) => setTyped((now) => ({ ...now, [key]: e.target.value }))}
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
            ))}
          </div>
          <div className="border-t border-line">
            <ToggleRow
              title="Let people sign in with Google"
              text="Adds a Google button to the sign-in screen. Saved together with the details above."
              checked={typed.enableGoogleLogin}
              onChange={(enableGoogleLogin) => setTyped((now) => ({ ...now, enableGoogleLogin }))}
            />
          </div>
        </fieldset>
        <Notice message={message} />
      </div>
      <SaveFooter changed={unsaved} saving={saving} onUndo={undo} />
    </form>
  );
}
