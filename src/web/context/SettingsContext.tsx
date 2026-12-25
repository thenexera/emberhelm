import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import { DEFAULT_ACCENT, PRODUCT_NAME } from "../../shared/brand";
import { backgroundOf } from "../lib/background";
import { savedToken } from "../lib/session";

/** What the panel's owner has chosen for everybody, as GET /api/settings gives it. */
const DEFAULTS = {
  panelName: PRODUCT_NAME,
  panelLogo: "",
  panelBackgroundImage: "",
  panelBackgroundBlur: 10,
  theme: DEFAULT_ACCENT,
  enablePlayit: false,
  enableTutorial: true,
  enableLoginAnimation: true,
  enableRegistration: true,
  enableGoogleLogin: false,
  firebaseApiKey: "",
  firebaseAuthDomain: "",
  firebaseProjectId: "",
  firebaseStorageBucket: "",
  firebaseMessagingSenderId: "",
  firebaseAppId: "",
  defaultRuntime: "docker" as "docker" | "local",
  defaultUserQuota: { maxServers: 0, maxRamGb: 0, maxDiskGb: 0 },
  /** Whether this is the developer panel, where servers can be moved out of Docker or into it. */
  isDevPanel: false,
};
export type PanelSettings = typeof DEFAULTS;

interface Shared extends PanelSettings {
  /** Which of the panel's own views lies behind the pages. Empty for the sea of cloud, and when there is a picture. */
  panelView: string;
  /** False until the first answer about the settings, so nothing is shown that the owner has replaced. */
  settingsKnown: boolean;
  /** Why nothing is known about the settings yet. While this is set, everything else is only a default. */
  settingsFailure: unknown;
  fetchSettings: () => Promise<void>;
  /** Saves only what is handed over, then asks the panel for all of it again. */
  saveSettings: (change: Record<string, unknown>) => Promise<void>;
}

const SettingsContext = createContext<Shared | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(DEFAULTS);
  const [settingsKnown, setSettingsKnown] = useState(false);
  const [settingsFailure, setSettingsFailure] = useState<unknown>(null);
  const everLoaded = useRef(false);

  const fetchSettings = useCallback(async () => {
    try {
      const { data } = await axios.get<Partial<PanelSettings>>("/api/settings");
      setSettings({ ...DEFAULTS, ...data, panelName: data.panelName || PRODUCT_NAME, theme: data.theme || DEFAULT_ACCENT });
      everLoaded.current = true;
      setSettingsFailure(null);
    } catch (error) {
      // What was loaded before stays true enough to go on with.
      if (!everLoaded.current) setSettingsFailure(error);
    } finally {
      setSettingsKnown(true);
    }
  }, []);

  const saveSettings = useCallback(async (change: Record<string, unknown>) => {
    await axios.put("/api/system/settings", change);
    await fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    void fetchSettings();
    const token = savedToken();
    if (!token) return;
    const socket = io({ auth: { token } });
    socket.on("settings_updated", fetchSettings);
    return () => { socket.disconnect(); };
  }, [fetchSettings]);

  const { panelName, panelLogo, theme } = settings;
  const { view, picture } = backgroundOf(settings.panelBackgroundImage);

  useEffect(() => { document.title = panelName; }, [panelName]);
  useEffect(() => { document.documentElement.setAttribute("data-theme", theme); }, [theme]);
  // The stylesheet holds the pictures of each view.
  useEffect(() => {
    if (view) document.documentElement.setAttribute("data-view", view);
    else document.documentElement.removeAttribute("data-view");
  }, [view]);
  useEffect(() => { document.querySelector("link[rel~='icon']")?.setAttribute("href", panelLogo || "/emberhelm-mark.svg"); }, [panelLogo]);

  const shared = useMemo<Shared>(
    () => ({ ...settings, panelBackgroundImage: picture, panelView: view, settingsKnown, settingsFailure, fetchSettings, saveSettings }),
    [settings, picture, view, settingsKnown, settingsFailure, fetchSettings, saveSettings],
  );
  return <SettingsContext.Provider value={shared}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Shared {
  const shared = useContext(SettingsContext);
  if (!shared) throw new Error("useSettings is only for what is inside SettingsProvider.");
  return shared;
}
