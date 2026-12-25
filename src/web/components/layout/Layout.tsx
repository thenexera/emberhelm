import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { Menu } from "lucide-react";
import { Sidebar } from "./Sidebar";
import GlobalSearchModal from "./GlobalSearchModal";
import NotificationsDropdown from "./NotificationsDropdown";
import { useSettings } from "../../context/SettingsContext";
import { useHostStats, useServers } from "../../hooks/usePanelData";
import { displayPanelName } from "../../../shared/brand";
import { BUSY_READINGS, hostStatus, type HostLevel } from "../../lib/telemetry";
import { sectionOf } from "../../lib/section";
import { Logo } from "../brand/Logo";
import { Lamp, useLayer } from "../ui";
import type { StatusTone } from "../../../shared/serverStatus";

const MENU_WIDTH_KEY = "emberhelm_menu_narrow";
const HOST_TONE: Record<HostLevel, StatusTone> = { ok: "ok", warn: "warn", down: "bad", unknown: "off" };
const HOST_TAG: Record<HostLevel, string> = { ok: "tag", warn: "tag tag-warn", down: "tag tag-bad", unknown: "tag" };

/** The frame around every signed-in page: the menu on the left, a slim bar on top, the page inside. */
export default function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  useLayer(drawerOpen, drawer, () => setDrawerOpen(false));
  const [narrow, setNarrow] = useState(() => localStorage.getItem(MENU_WIDTH_KEY) === "1");
  const { stats, state } = useHostStats();
  const [cpu, setCpu] = useState<number[]>([]);
  useEffect(() => { if (stats) setCpu((was) => [...was, stats.cpuUsage].slice(-BUSY_READINGS)); }, [stats]);
  const host = hostStatus(stats, state !== "error", cpu);
  const { servers } = useServers();
  const section = sectionOf(location.pathname, servers);
  const name = displayPanelName(useSettings().panelName);

  useEffect(() => setDrawerOpen(false), [location.pathname]);
  useEffect(() => {
    if (!drawerOpen) return;
    const close = () => setDrawerOpen(false);
    // A wider window shows the menu beside the page and has no drawer.
    const wide = window.matchMedia("(min-width: 768px)");
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, [drawerOpen]);

  // Another page starts at its top, and the keyboard goes there with it: the link that led to it may be gone.
  // A server's tabs count as one page, and what a page or the tour has taken the keyboard for keeps it.
  const place = location.pathname.split("/", 3).join("/");
  const shown = useRef(place);
  useEffect(() => {
    if (shown.current === place) return;
    shown.current = place;
    page.current?.scrollTo(0, 0);
    const held = document.activeElement;
    if (!page.current?.contains(held) && !held?.closest(".tour")) page.current?.focus({ preventScroll: true });
  }, [place]);

  // The browser's tab says which page this is. The settings write the bare name of the panel there when they
  // arrive, a moment after this, so this waits for them.
  useEffect(() => {
    const timer = window.setTimeout(() => { document.title = section.label ? `${section.label} – ${name}` : name; });
    return () => {
      window.clearTimeout(timer);
      document.title = name;
    };
  }, [section.label, name]);

  const toggleNarrow = () => setNarrow((was) => {
    localStorage.setItem(MENU_WIDTH_KEY, was ? "0" : "1");
    return !was;
  });

  return (
    <div className="relative z-10 flex h-[100dvh] w-full overflow-hidden text-ink">
      <button type="button" className="btn btn-primary skip" onClick={() => page.current?.focus()}>Skip the menu</button>
      <div className="hidden shrink-0 md:block">
        <Sidebar isCollapsed={narrow} toggleCollapse={toggleNarrow} />
      </div>

      {drawerOpen && createPortal(
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-[rgb(5_6_9/0.74)] animate-fade" onClick={() => setDrawerOpen(false)} />
          <div ref={drawer} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Menu" className="absolute inset-y-0 left-0 animate-fade outline-none">
            <Sidebar onClose={() => setDrawerOpen(false)} />
          </div>
        </div>,
        document.body
      )}

      <div className="window flex min-w-0 flex-1 flex-col">
        <header className="frame-bar flex h-14 shrink-0 items-center gap-3 px-3 sm:px-5">
          <button type="button" onClick={() => setDrawerOpen(true)} className="btn btn-ghost btn-icon md:hidden" aria-label="Open menu" data-tour="menu">
            <Menu />
          </button>
          <Link to="/" className="-mx-2 flex h-10 items-center px-2 md:hidden" aria-label="Overview"><Logo size={24} /></Link>

          <div className="flex min-w-0 items-center gap-2 text-[13.5px]">
            {section.to && (
              <>
                <Link to={section.to} className="hidden text-ink-muted hover:text-ink sm:inline">Servers</Link>
                <span className="hidden text-ink-faint sm:inline" aria-hidden="true">/</span>
              </>
            )}
            <span className="truncate font-medium text-ink">{section.label}</span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <span className={`${HOST_TAG[host.level]} hidden sm:inline-flex`} title={host.detail}>
              <Lamp tone={HOST_TONE[host.level]} />
              {host.label}
            </span>
            <GlobalSearchModal />
            <NotificationsDropdown />
          </div>
        </header>

        <main ref={page} tabIndex={-1} aria-label={section.label || undefined} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden outline-none">{children}</main>
      </div>
    </div>
  );
}
