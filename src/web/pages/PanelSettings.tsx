import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useSettings } from "../context/SettingsContext";
import { ActivityLog } from "../components/settings/ActivityLog";
import { Appearance } from "../components/settings/Appearance";
import { DefaultLimits } from "../components/settings/DefaultLimits";
import { DiscordAlerts } from "../components/settings/DiscordAlerts";
import { Features } from "../components/settings/Features";
import { GoogleSignIn } from "../components/settings/GoogleSignIn";
import { HowServersRun } from "../components/settings/HowServersRun";
import { NameAndLogo } from "../components/settings/NameAndLogo";
import { Tunnels } from "../components/settings/Tunnels";
import { Updates } from "../components/settings/Updates";
import { Users } from "../components/settings/Users";
import type { SectionProps } from "../components/settings/parts";
import { EmptyState, Loading, NotLoaded, PageHeader, confirmDialog } from "../components/ui";
import { askBeforeLeaving, leavesPage, mayGo } from "../lib/leaving";

interface Section {
  id: string;
  label: string;
  /** As wide as the page allows. The others are narrower, so their lines stay easy to read. */
  wide?: boolean;
  show: (more: SectionProps & { open: (id: string) => void }) => ReactNode;
}

const SECTIONS: Section[] = [
  { id: "branding", label: "Name and logo", show: ({ onUnsaved }) => <NameAndLogo onUnsaved={onUnsaved} /> },
  { id: "appearance", label: "Appearance", show: () => <Appearance /> },
  { id: "features", label: "Features", show: ({ open }) => <Features openTunnels={() => open("playit")} /> },
  { id: "auth", label: "Google sign-in", show: ({ onUnsaved }) => <GoogleSignIn onUnsaved={onUnsaved} /> },
  { id: "users", label: "Users", wide: true, show: ({ onUnsaved }) => <Users onUnsaved={onUnsaved} /> },
  { id: "quotas", label: "Default limits", show: ({ onUnsaved }) => <DefaultLimits onUnsaved={onUnsaved} /> },
  { id: "runtime", label: "How servers run", show: () => <HowServersRun /> },
  { id: "playit", label: "Playit.gg tunnels", show: () => <Tunnels /> },
  { id: "alerts", label: "Discord alerts", show: ({ onUnsaved }) => <DiscordAlerts onUnsaved={onUnsaved} /> },
  { id: "audit", label: "Audit log", wide: true, show: () => <ActivityLog /> },
  { id: "system", label: "Updates", show: () => <Updates /> },
];

/** Asks before anything that leaves the page takes away what was typed and not saved in the named sections. */
function useQuestionBeforeLeaving(unsaved: string) {
  const navigate = useNavigate();
  const { key } = useLocation();
  useEffect(() => {
    if (!unsaved) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = async (e: MouseEvent) => {
      const link = (e.target as Element).closest?.<HTMLAnchorElement>("a[href]");
      if (!link || !leavesPage(link, e, window.location)) return;
      e.preventDefault();
      e.stopPropagation();
      if (await mayGo(link.pathname)) navigate(link.pathname + link.search + link.hash);
    };
    askBeforeLeaving(() => confirmDialog({
      title: "Leave without saving?",
      body: `What you changed is not saved yet. You will find it under ${unsaved}.`,
      confirmLabel: "Leave without saving",
      cancelLabel: "Stay here",
      danger: true,
    }));
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      askBeforeLeaving(null);
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [unsaved, navigate, key]);
}

export default function PanelSettings() {
  const { user } = useAuth();
  const { settingsKnown, settingsFailure, fetchSettings } = useSettings();
  if (user?.role !== "admin" && user?.role !== "owner") {
    return (
      <div className="page">
        <PageHeader title="Settings" />
        <div className="panel">
          <EmptyState art="gate" title="Only administrators can change settings" text="Ask the panel's owner if something here needs to change." />
        </div>
      </div>
    );
  }
  // Without an answer every setting is only a default, which must not look saved.
  if (settingsFailure || !settingsKnown) {
    return (
      <div className="page">
        <PageHeader title="Settings" />
        <div className="panel">
          {settingsFailure
            ? <NotLoaded title="The settings could not be loaded" error={settingsFailure} onRetry={fetchSettings} />
            : <Loading label="Loading the settings" />}
        </div>
      </div>
    );
  }
  return <Sections />;
}

function Sections() {
  // The open section is part of the address, so it survives a reload and the browser's back button works.
  const [address, setAddress] = useSearchParams();
  const active = SECTIONS.find((section) => section.id === address.get("section")) ?? SECTIONS[0];
  const top = useRef<HTMLDivElement>(null);

  const [unsaved, setUnsaved] = useState<Record<string, boolean>>({});
  const hearFrom = useCallback((id: string) => (is: boolean) => setUnsaved((now) => (Boolean(now[id]) === is ? now : { ...now, [id]: is })), []);
  const hears = useMemo(() => Object.fromEntries(SECTIONS.map(({ id }) => [id, hearFrom(id)])), [hearFrom]);
  const namesOf = (sections: Section[]) => sections.filter(({ id }) => unsaved[id]).map(({ label }) => label).join(" and ");
  const unsavedElsewhere = namesOf(SECTIONS.filter((section) => section !== active));
  useQuestionBeforeLeaving(namesOf(SECTIONS));

  const open = (id: string) => {
    setAddress({ section: id });
    top.current?.closest("main")?.scrollTo({ top: 0 });
  };

  return (
    <div className="page">
      <PageHeader
        title="Settings"
        description="What applies to the whole panel: its name and look, who can sign in, and how servers run."
      />

      <div className="mb-5 lg:hidden">
        <label className="field-label" htmlFor="settings-section">Section</label>
        <select id="settings-section" value={active.id} onChange={(e) => open(e.target.value)}>
          {SECTIONS.map(({ id, label }) => <option key={id} value={id}>{label}{unsaved[id] ? " (not saved)" : ""}</option>)}
        </select>
        {unsavedElsewhere && (
          <p className="mt-2.5 flex items-center gap-2.5 text-[12.5px] text-ink"><span className="lamp lamp-accent" aria-hidden="true" /> Not saved yet: {unsavedElsewhere}</p>
        )}
      </div>

      <div ref={top} className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="panel !sticky top-6 hidden py-1.5 lg:block">
          <ul>
            {SECTIONS.map(({ id, label }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => open(id)}
                  aria-current={active.id === id ? "true" : undefined}
                  className="side-item flex items-center justify-between gap-2"
                >
                  {label}
                  {unsaved[id] && <span className="lamp lamp-accent" role="img" aria-label="Not saved yet" title="Not saved yet" />}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0">
          {/* A section stays while something in it is not saved, so another one can be looked at in between. */}
          {SECTIONS.map((section) => (section === active || unsaved[section.id]) && (
            <div key={section.id} hidden={section !== active} className={section.wide ? "space-y-5" : "max-w-[760px] space-y-5"}>
              {section.show({ onUnsaved: hears[section.id], open })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
