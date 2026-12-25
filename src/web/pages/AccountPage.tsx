import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../context/AuthContext";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { SectionHead } from "../components/ui/SectionHead";
import { CopyButton, Field, PageHeader, Spinner, toast } from "../components/ui";

const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Administrator", user: "User" };
const STEP_MARK = "step-mark num font-semibold text-ink";

type Message = { text: string; type: "success" | "error" } | null;

/** The answer to the last thing a form did, shown above it. */
function Notice({ message }: { message: Message }) {
  if (!message) return null;
  const ok = message.type === "success";
  return (
    <div className={`callout ${ok ? "callout-ok" : "callout-bad"}`} role={ok ? "status" : "alert"}>
      {ok ? <CheckCircle2 /> : <AlertCircle />}
      <span>{message.text}</span>
    </div>
  );
}

export default function AccountPage(): React.ReactElement {
  const { user, logout, updateUser } = useAuth();

  // Changing the username
  const [newCustomUsername, setNewCustomUsername] = useState(user?.username || "");
  const [isChangingUsername, setIsChangingUsername] = useState(false);
  const [usernameMsg, setUsernameMsg] = useState<Message>(null);

  useEffect(() => {
    if (user?.username) {
      setNewCustomUsername(user.username);
    }
  }, [user?.username]);

  const handleChangeUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomUsername || newCustomUsername.trim().length < 3) {
      setUsernameMsg({ text: "Use at least 3 characters for your username.", type: "error" });
      return;
    }
    setIsChangingUsername(true);
    setUsernameMsg(null);
    try {
      const res = await axios.put("/api/auth/username", { newUsername: newCustomUsername.trim() });
      if (updateUser) {
        updateUser({ username: res.data.username });
      }
      setUsernameMsg({ text: "Username saved.", type: "success" });
    } catch (err: any) {
      setUsernameMsg({ text: err.response?.data?.error || "The username could not be saved. Try again.", type: "error" });
    } finally {
      setIsChangingUsername(false);
    }
  };

  // Changing the password
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Two-step sign-in
  const [tfaEnabled, setTfaEnabled] = useState<boolean>(Boolean(user?.twoFactorEnabled));
  const [tfaRecommended, setTfaRecommended] = useState<boolean>(user?.role === "owner" || user?.role === "admin");
  const [tfaSetup, setTfaSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [tfaCodeInput, setTfaCodeInput] = useState("");
  const [tfaDisableCode, setTfaDisableCode] = useState("");
  const [tfaBusy, setTfaBusy] = useState(false);
  const [tfaMsg, setTfaMsg] = useState<Message>(null);

  useEffect(() => {
    axios.get("/api/auth/2fa/status").then((res) => {
      if (res.data) {
        setTfaEnabled(Boolean(res.data.enabled));
        setTfaRecommended(Boolean(res.data.recommended));
      }
    }).catch(() => {});
  }, [user]);

  const handleStart2faSetup = async () => {
    setTfaMsg(null);
    try {
      setTfaBusy(true);
      const res = await axios.post("/api/auth/2fa/setup");
      setTfaSetup({ secret: res.data.secret, qrDataUrl: res.data.qrDataUrl });
      setTfaCodeInput("");
    } catch (err: any) {
      setTfaMsg({ text: err.response?.data?.error || "The setup code could not be created. Try again.", type: "error" });
    } finally {
      setTfaBusy(false);
    }
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTfaMsg(null);
    try {
      setTfaBusy(true);
      await axios.post("/api/auth/2fa/enable", { code: tfaCodeInput });
      setTfaEnabled(true);
      setTfaSetup(null);
      setTfaCodeInput("");
      if (updateUser) updateUser({ twoFactorEnabled: true });
      setTfaMsg({ text: "Two-step sign-in is on. The panel asks for a code the next time you sign in.", type: "success" });
    } catch (err: any) {
      setTfaMsg({ text: err.response?.data?.error || "That code could not be checked. Try the newest code from your app.", type: "error" });
    } finally {
      setTfaBusy(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTfaMsg(null);
    try {
      setTfaBusy(true);
      await axios.post("/api/auth/2fa/disable", { code: tfaDisableCode });
      setTfaEnabled(false);
      setTfaDisableCode("");
      if (updateUser) updateUser({ twoFactorEnabled: false });
      setTfaMsg({ text: "Two-step sign-in is off.", type: "success" });
    } catch (err: any) {
      setTfaMsg({ text: err.response?.data?.error || "That code was not accepted. Try the newest code from your app.", type: "error" });
    } finally {
      setTfaBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error("Use at least 8 characters for the new password.");
      return;
    }
    setIsChangingPassword(true);
    try {
      const { data } = await axios.put("/api/auth/password", { oldPassword, newPassword });
      setOldPassword("");
      setNewPassword("");
      toast.success(`Password changed. Sign in again with the new one.${data?.sftpEnded ? " The SFTP passwords you had made have ended too." : ""}`);
      logout();
    } catch (err) {
      toast.error(err);
    } finally {
      setIsChangingPassword(false);
    }
  };

  const signsInWithGoogle = Boolean(user?.isGoogleUser || user?.googleId);
  const isDefaultAdmin = user?.id === "temp-admin";

  return (
    <div className="page page-narrow">
      <PageHeader
        title="Your account"
        description="Your name on this panel, how you sign in, and the extra code that keeps your account safe."
      />

      <div className="space-y-5">
        <section className="panel">
          <SectionHead
            art="home"
            title={user?.username ?? ""}
            status={<span className="tag">{ROLE_LABEL[user?.role ?? ""] ?? user?.role}</span>}
            text={signsInWithGoogle ? "You sign in with your Google account." : "You sign in with this username and your password."}
          />
        </section>

        {signsInWithGoogle && (
          <form onSubmit={handleChangeUsername} className="panel">
            <div className="panel-header">
              <h2 className="section-title">Username</h2>
            </div>
            <div className="panel-body space-y-4">
              <Notice message={usernameMsg} />
              <Field
                label="Username"
                hint="The name this panel shows for you. Changing it does not change your Google account or how you sign in."
                htmlFor="account-username"
                className="max-w-[560px]"
              >
                <input
                  id="account-username"
                  required
                  minLength={3}
                  value={newCustomUsername}
                  onChange={(e) => setNewCustomUsername(e.target.value)}
                  type="text"
                  autoComplete="username"
                />
              </Field>
            </div>
            <div className="panel-footer">
              <button
                type="submit"
                disabled={isChangingUsername || isDefaultAdmin || newCustomUsername.trim() === user?.username}
                className="btn btn-primary"
              >
                {isChangingUsername && <Spinner />} Save username
              </button>
            </div>
          </form>
        )}

        {!signsInWithGoogle && (
          <form onSubmit={handleChangePassword} className="panel">
            <div className="panel-header">
              <h2 className="section-title">Password</h2>
            </div>
            <div className="panel-body grid gap-4 sm:grid-cols-2">
              {isDefaultAdmin && (
                <div className="callout callout-info sm:col-span-2">
                  <Info />
                  <span>The default admin account's password cannot be changed.</span>
                </div>
              )}
              <Field label="Current password" htmlFor="account-current-password">
                <input
                  id="account-current-password"
                  required
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  type="password"
                  autoComplete="current-password"
                />
              </Field>
              <Field
                label="New password"
                hint="At least 8 characters. You are signed out afterwards and sign in again with the new password."
                htmlFor="account-new-password"
              >
                <input
                  id="account-new-password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  type="password"
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <div className="panel-footer">
              <button type="submit" disabled={isChangingPassword || isDefaultAdmin || !oldPassword || !newPassword} className="btn btn-primary">
                {isChangingPassword && <Spinner />} Change password
              </button>
            </div>
          </form>
        )}

        <section className="panel">
          <SectionHead
            art="strongbox"
            title="Two-step sign-in"
            status={tfaEnabled ? <span className="tag tag-ok">On</span> : <span className={tfaRecommended ? "tag tag-warn" : "tag"}>Off</span>}
            text={<>
              After your password, the panel asks for a 6-digit code from an authenticator app such as Google Authenticator, Authy or 1Password.
              {!tfaEnabled && tfaRecommended && " It is recommended for owner and administrator accounts like yours."}
            </>}
          />
          <div className="panel-body space-y-4">
            <Notice message={tfaMsg} />

            {!tfaEnabled && !tfaSetup && (
              <div>
                <button
                  type="button"
                  onClick={handleStart2faSetup}
                  disabled={tfaBusy || isDefaultAdmin}
                  className="btn btn-primary"
                >
                  {tfaBusy && <Spinner />} Set up two-step sign-in
                </button>
                {isDefaultAdmin && <p className="field-hint">Not available for the default admin account.</p>}
              </div>
            )}

            {!tfaEnabled && tfaSetup && (
              <ol className="space-y-6">
                <li className="flex gap-3">
                  <span className={STEP_MARK} aria-hidden="true">1</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium text-ink">Scan this code with your authenticator app</p>
                    <img
                      src={tfaSetup.qrDataUrl}
                      alt="QR code that adds this account to an authenticator app"
                      className="thumb mt-3 h-[180px] w-[180px]"
                    />
                    <p className="mt-3 text-[12.5px] text-ink-muted">If you cannot scan it, type this setup key into the app instead.</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <code className="mono well min-w-0 select-all break-all px-3 py-2 text-ink">{tfaSetup.secret}</code>
                      <CopyButton value={tfaSetup.secret} label="Copy key" className="btn btn-secondary btn-sm" />
                    </div>
                  </div>
                </li>
                <li className="flex gap-3">
                  <span className={STEP_MARK} aria-hidden="true">2</span>
                  <form onSubmit={handleEnable2fa} className="min-w-0 flex-1">
                    <label htmlFor="tfa-setup-code" className="block text-[13.5px] font-medium text-ink">Enter the 6-digit code the app shows</label>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        id="tfa-setup-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        value={tfaCodeInput}
                        onChange={(e) => setTfaCodeInput(e.target.value.replace(/\D/g, ""))}
                        placeholder="000000"
                        className="mono w-32"
                      />
                      <button type="submit" disabled={tfaBusy || tfaCodeInput.length !== 6} className="btn btn-primary">
                        {tfaBusy && <Spinner />} Turn on two-step sign-in
                      </button>
                      <button type="button" onClick={() => setTfaSetup(null)} className="btn btn-ghost">
                        Cancel setup
                      </button>
                    </div>
                  </form>
                </li>
              </ol>
            )}

            {tfaEnabled && (
              <form onSubmit={handleDisable2fa}>
                <label htmlFor="tfa-disable-code" className="field-label">To turn it off, enter the current code from your app</label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="tfa-disable-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={tfaDisableCode}
                    onChange={(e) => setTfaDisableCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                    className="mono w-32"
                  />
                  <button type="submit" disabled={tfaBusy || tfaDisableCode.length !== 6} className="btn btn-danger">
                    {tfaBusy && <Spinner />} Turn off two-step sign-in
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
