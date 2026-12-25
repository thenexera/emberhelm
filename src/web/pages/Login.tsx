import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSettings } from "../context/SettingsContext";
import { displayPanelName } from "../../shared/brand";
import { AuthFrame, OrRule, Problem } from "../components/auth/AuthFrame";
import { Spinner } from "../components/ui";
import { whyNotSignedIn } from "../lib/signingIn";

const google = () => import("../lib/googleAccount");

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [pending2faToken, setPending2faToken] = useState<string | null>(null);
  const [pending2faUser, setPending2faUser] = useState<string>("");
  const [totpCode, setTotpCode] = useState("");

  const { login } = useAuth();
  const {
    panelName, enableLoginAnimation, enableRegistration,
    enableGoogleLogin, firebaseApiKey, firebaseAuthDomain, firebaseProjectId,
    firebaseStorageBucket, firebaseMessagingSenderId, firebaseAppId,
  } = useSettings();
  const navigate = useNavigate();

  // A browser only lets Google's window open right after the press, so its code has to be here by then.
  useEffect(() => { if (enableGoogleLogin) google().catch(() => {}); }, [enableGoogleLogin]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    try {
      const res = await axios.post("/api/auth/login", { username, password });
      if (res.data?.requiresTwoFactor && res.data?.pendingToken) {
        setPending2faToken(res.data.pendingToken);
        setPending2faUser(res.data?.user?.username || username);
        setTotpCode("");
        return;
      }
      login(res.data.token, res.data.user);
      navigate("/");
    } catch (err: any) {
      setError(whyNotSignedIn(err, "Could not sign in. Check the username and password, then try again."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending2faToken) return;
    setIsLoading(true);
    setError("");
    try {
      const res = await axios.post("/api/auth/2fa/verify-login", {
        pendingToken: pending2faToken,
        code: totpCode,
      });
      login(res.data.token, res.data.user);
      navigate("/");
    } catch (err: any) {
      setError(whyNotSignedIn(err, "That code was not accepted. Enter the current code from your authenticator app."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!firebaseApiKey || !firebaseProjectId) {
      setError("Google sign-in has not been set up for this panel yet. Ask its administrator.");
      return;
    }
    setIsLoading(true);
    setError("");

    try {
      const account = await (await google()).chooseGoogleAccount({
        apiKey: firebaseApiKey,
        authDomain: firebaseAuthDomain,
        projectId: firebaseProjectId,
        storageBucket: firebaseStorageBucket,
        messagingSenderId: firebaseMessagingSenderId,
        appId: firebaseAppId,
      });
      const res = await axios.post("/api/auth/google", account);

      if (res.data?.requiresTwoFactor && res.data?.pendingToken) {
        setPending2faToken(res.data.pendingToken);
        setPending2faUser(res.data?.user?.username || account.email);
        setTotpCode("");
        return;
      }

      login(res.data.token, res.data.user);
      navigate("/");
    } catch (err: any) {
      console.error("Google Auth Error:", err);
      if (err.code === "auth/popup-closed-by-user") {
        setError("The Google window was closed before sign-in finished.");
      } else if (err.code === "auth/unauthorized-domain") {
        setError("This address is not allowed in Firebase yet. Add it under Authentication, Settings, Authorized domains.");
      } else if (err.code === "auth/too-many-requests" || err.message?.includes("429")) {
        setError("Too many tries. Wait a few minutes, then try again.");
      } else if (axios.isAxiosError(err)) {
        setError(whyNotSignedIn(err, "Google sign-in failed. Try again."));
      } else {
        setError(err.message || "Google sign-in failed. Check the Firebase settings.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const name = displayPanelName(panelName);
  const problem = error && <Problem text={error} />;

  if (pending2faToken) {
    return (
      <AuthFrame title="Enter your code" intro={<>Open your authenticator app and type the code it shows for <strong className="font-medium text-ink">{pending2faUser}</strong>.</>} animate={false}>
        <form onSubmit={handleVerifyTwoFactor}>
          {problem}
          <label className="field-label" htmlFor="totp">Authenticator code</label>
          <input
            id="totp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            autoFocus
            placeholder="000000"
            className="mono !h-12 !text-[20px] tracking-[0.4em]"
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
          />
          <button type="submit" className="btn btn-primary btn-lg btn-block mt-5" disabled={isLoading || totpCode.length !== 6}>
            {isLoading && <Spinner />}
            Verify and sign in
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block mt-2"
            onClick={() => { setPending2faToken(null); setTotpCode(""); setError(""); }}
          >
            Back to sign in
          </button>
        </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title={`Sign in to ${name}`} intro="Start, stop and look after your game servers from one place." animate={enableLoginAnimation !== false}>
      <form onSubmit={handleLogin}>
        {problem}
        <label className="field-label" htmlFor="username">Username</label>
        <input id="username" name="username" type="text" autoComplete="username" required autoFocus className="!h-11" value={username} onChange={(e) => setUsername(e.target.value)} />

        <label className="field-label mt-4" htmlFor="password">Password</label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            className="!h-11 !pr-12"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            onClick={() => setShowPassword((shown) => !shown)}
            className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-ink-faint hover:text-ink"
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>

        <button type="submit" className="btn btn-primary btn-lg btn-block mt-6" disabled={isLoading}>
          {isLoading && <Spinner />}
          Sign in
        </button>
      </form>

      {enableGoogleLogin && (
        <>
          <OrRule />
          <button type="button" onClick={handleGoogleLogin} disabled={isLoading} className="btn btn-secondary btn-lg btn-block">
            <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: 17, height: 17 }}>
              <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.3 9 5 12 5z" />
              <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z" />
              <path fill="#FBBC05" d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 12.3 0 15s.7 5.3 1.9 7.7l3.7-2.9z" />
              <path fill="#34A853" d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.3-6.4-5.2L1.9 16C3.7 19.7 7.5 22.3 12 23z" />
            </svg>
            Sign in with Google
          </button>
        </>
      )}

      {enableRegistration !== false && (
        <p className="mt-6 text-[13.5px] text-ink-muted">
          New here? <Link to="/register" className="link">Create an account</Link>
        </p>
      )}
    </AuthFrame>
  );
}
