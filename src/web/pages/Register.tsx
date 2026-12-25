import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useSettings } from "../context/SettingsContext";
import { displayPanelName } from "../../shared/brand";
import { AuthFrame, Problem } from "../components/auth/AuthFrame";
import { Spinner } from "../components/ui";
import { whyNotSignedIn } from "../lib/signingIn";

export default function Register() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const { panelName, enableRegistration, enableLoginAnimation } = useSettings();
  const navigate = useNavigate();
  const closed = enableRegistration === false;

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (closed) {
      setError("New accounts are turned off on this panel. Ask its administrator for one.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The two passwords do not match.");
      return;
    }
    if (password.length < 8) {
      setError("Use a password of at least 8 characters.");
      return;
    }

    setIsLoading(true);
    try {
      await axios.post("/api/auth/register", { username, password, confirmPassword });
      setSuccess("Account created. Taking you to sign in.");
      setTimeout(() => navigate("/login"), 1500);
    } catch (err: any) {
      setError(whyNotSignedIn(err, "Could not create the account. Try again."));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthFrame
      title="Create an account"
      intro={`An account lets you run your own servers on ${displayPanelName(panelName)}.`}
      scene="castle"
      animate={enableLoginAnimation !== false}
    >
      {closed ? (
        <div className="callout callout-warn">
          <AlertCircle />
          <span>New accounts are turned off on this panel. Ask its administrator to create one for you.</span>
        </div>
      ) : (
        <form onSubmit={handleRegister}>
          {error && <Problem text={error} />}
          {success && (
            <div className="callout callout-ok mb-4" role="status">
              <CheckCircle2 />
              <span>{success}</span>
            </div>
          )}

          <label className="field-label" htmlFor="username">Username</label>
          <input id="username" type="text" autoComplete="username" required autoFocus className="!h-11" value={username} onChange={(e) => setUsername(e.target.value)} />

          <label className="field-label mt-4" htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete="new-password" required minLength={8} className="!h-11" value={password} onChange={(e) => setPassword(e.target.value)} />
          <p className="field-hint">At least 8 characters.</p>

          <label className="field-label mt-4" htmlFor="confirm">Password again</label>
          <input id="confirm" type="password" autoComplete="new-password" required className="!h-11" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />

          <button type="submit" className="btn btn-primary btn-lg btn-block mt-6" disabled={isLoading || Boolean(success)}>
            {isLoading && <Spinner />}
            Create account
          </button>
        </form>
      )}

      <p className="mt-6 text-[13.5px] text-ink-muted">
        Already have an account? <Link to="/login" className="link">Sign in</Link>
      </p>
    </AuthFrame>
  );
}
