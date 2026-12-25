import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Boxes, HardDrive, KeyRound, LayoutGrid, Plus, RotateCw, Search, Server, Settings, User, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { ServerScene } from "../../art/Pictures";
import { EmptyState, isRunning, statusLabel, useLayer } from "../ui";
import { serverAddress, shownStatus, softwareLabel } from "../../../shared/serverStatus";
import { mayGo } from "../../lib/leaving";
import { destinationsFor, matchesDestination, matchesServer, sectionsFor } from "../../lib/search";
import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";
import { useServers, type ServerRecord } from "../../hooks/usePanelData";

interface QuickLink {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  /** Left out for the one row that is not a place: trying again. */
  path?: string;
  /** Whose section it is, beside its title. */
  of?: string;
  /** Machine text shown at the end of the row: a server's address. */
  detail?: string;
}

const DESTINATION_ICONS: Record<string, React.ReactNode> = {
  "nav-overview": <LayoutGrid />,
  "nav-servers": <Server />,
  "nav-machine": <HardDrive />,
  "nav-account": <User />,
  "nav-create": <Plus />,
  "nav-all-servers": <Boxes />,
  "nav-apikeys": <KeyRound />,
  "nav-settings": <Settings />,
};

const LIST_ID = "global-search-results";
const rowId = (item: QuickLink) => `global-search-${item.id}`;

export default function GlobalSearchModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const openServerId = useLocation().pathname.match(/^\/servers\/([^/]+)/)?.[1];
  const { user } = useAuth();
  const { enablePlayit } = useSettings();
  const { servers, state, refresh } = useServers();
  useLayer(isOpen, boxRef, () => setIsOpen(false), () => inputRef.current);

  // Listen for Cmd+K / Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (isOpen) return;
    setQuery("");
    setSelectedIndex(0);
  }, [isOpen]);

  const island = (server: ServerRecord) => <ServerScene server={server} lit={isRunning(server.status, server.suspended)} className="scene-tile h-9 w-12" />;
  const retry: QuickLink = { id: "retry", title: "Try again", subtitle: "Your servers could not be loaded", icon: <RotateCw /> };
  const filteredServers: QuickLink[] = state === "error" && servers.length === 0 ? [retry] : servers
    .filter((s) => matchesServer(s, query))
    .map((s) => ({
      id: `server-${s.id}`,
      title: s.name,
      subtitle: [statusLabel(shownStatus(s), s.suspended), softwareLabel(s.type, s.version)].filter(Boolean).join(", "),
      icon: island(s),
      path: `/servers/${s.id}`,
      detail: serverAddress(s, window.location.hostname)
    }));

  // The sections of the server that is open or, on any other page, of all of them.
  const openServer = servers.find((s) => s.id === openServerId);
  const filteredSections: QuickLink[] = sectionsFor(openServer ? [openServer] : servers, query, Boolean(enablePlayit))
    .map(({ server, title, what, path }) => ({
      id: `section-${path}`,
      title,
      subtitle: what[0].toUpperCase() + what.slice(1),
      icon: island(server),
      path,
      of: server.name
    }));

  const filteredNavLinks: QuickLink[] = destinationsFor(user?.role)
    .filter((destination) => matchesDestination(destination, query))
    .map((destination) => ({
      id: destination.id,
      title: destination.title,
      subtitle: destination.subtitle,
      icon: DESTINATION_ICONS[destination.id] ?? <Settings />,
      of: destination.path.includes("?") ? "Settings" : undefined,
      path: destination.path
    }));

  const allResults = [...filteredServers, ...filteredSections, ...filteredNavLinks];

  // Arrow key navigation
  useEffect(() => {
    const handleNavigationKeys = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % Math.max(1, allResults.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + allResults.length) % Math.max(1, allResults.length));
      } else if (e.key === "Enter" && allResults[selectedIndex]) {
        e.preventDefault();
        handleSelect(allResults[selectedIndex]);
      }
    };

    window.addEventListener("keydown", handleNavigationKeys);
    return () => window.removeEventListener("keydown", handleNavigationKeys);
  }, [isOpen, allResults, selectedIndex]);

  // Keep the chosen row in view while the arrow keys move through a long list.
  useEffect(() => {
    const list = listRef.current;
    if (!isOpen || !list) return;
    if (selectedIndex === 0) list.scrollTop = 0;
    else list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [isOpen, selectedIndex]);

  const handleSelect = async (item: QuickLink) => {
    if (!item.path) return void refresh();
    setIsOpen(false);
    if (await mayGo(item.path)) navigate(item.path);
  };

  const waitingForServers = state === "loading";
  const chosen = allResults[selectedIndex];

  const row = (item: QuickLink, idx: number) => (
    <button
      key={item.id}
      id={rowId(item)}
      type="button"
      role="option"
      aria-selected={idx === selectedIndex}
      tabIndex={-1}
      onClick={() => handleSelect(item)}
      onMouseMove={() => { if (idx !== selectedIndex) setSelectedIndex(idx); }}
      className={`menu-item ${idx === selectedIndex ? "is-active" : ""}`}
    >
      <span className="flex w-12 shrink-0 justify-center">{item.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ink">
          {item.title}
          {item.of && <span className="ml-2 text-[12.5px] text-ink-muted">{item.of}</span>}
        </span>
        <span className="block truncate text-[12px] text-ink-faint">{item.subtitle}</span>
      </span>
      {item.detail && <span className="mono hidden max-w-[45%] shrink-0 truncate text-[12px] text-ink-faint sm:block">{item.detail}</span>}
    </button>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="btn btn-ghost btn-icon"
        aria-label="Search"
        aria-haspopup="dialog"
        title="Search (Ctrl+K)"
      >
        <Search />
      </button>

      {isOpen && createPortal(
        <div
          className="modal-backdrop items-start pt-[10vh] sm:pt-[14vh]"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setIsOpen(false); }}
        >
          <div
            ref={boxRef}
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            // The text box keeps the focus; the arrow keys move through the results.
            onKeyDown={(e) => { if (e.key === "Tab") e.preventDefault(); }}
            className="modal !max-w-[560px] overflow-hidden"
          >
            <div className="flex items-center gap-2.5 border-b border-line pl-3.5 pr-2">
              <Search size={16} className="shrink-0 text-ink-faint" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-label="Search servers and pages"
                aria-expanded="true"
                aria-controls={LIST_ID}
                aria-activedescendant={chosen ? rowId(chosen) : undefined}
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedIndex(0);
                }}
                placeholder="Search servers and pages"
                className="h-12 min-h-0 flex-1 border-0 bg-transparent p-0 text-[16px] text-ink shadow-none outline-none sm:text-[14px]"
              />
              {query && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => { setQuery(""); inputRef.current?.focus(); }}
                  className="btn btn-ghost btn-sm"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setIsOpen(false)}
                className="btn btn-ghost btn-icon btn-sm"
                aria-label="Close search"
                title="Close"
              >
                <X />
              </button>
            </div>

            <div ref={listRef} id={LIST_ID} role="listbox" aria-label="Results" className="max-h-[min(420px,60dvh)] overflow-y-auto p-1">
              {allResults.length === 0 && !waitingForServers ? (
                <EmptyState
                  art="signpost"
                  className="py-8"
                  title="Nothing by that name"
                  text="Try part of a server's name, or what you want to do, such as backup or ban."
                />
              ) : (
                <>
                  {(filteredServers.length > 0 || waitingForServers) && (
                    <div role="group" aria-label="Servers">
                      <div className="menu-label" aria-hidden="true">Servers</div>
                      {filteredServers.map((item, idx) => row(item, idx))}
                      {waitingForServers && <p className="px-[9px] py-1.5 text-[12.5px] text-ink-faint">Loading servers</p>}
                    </div>
                  )}
                  {filteredSections.length > 0 && (
                    <div role="group" aria-label={openServer ? "In this server" : "In your servers"}>
                      <div className="menu-label" aria-hidden="true">{openServer ? "In this server" : "In your servers"}</div>
                      {filteredSections.map((item, idx) => row(item, filteredServers.length + idx))}
                    </div>
                  )}
                  {filteredNavLinks.length > 0 && (
                    <div role="group" aria-label="Go to">
                      <div className="menu-label" aria-hidden="true">Go to</div>
                      {filteredNavLinks.map((item, idx) => row(item, filteredServers.length + filteredSections.length + idx))}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="hidden items-center gap-4 border-t border-line px-3 py-2 text-[12px] text-ink-faint sm:flex">
              {allResults.length > 0 && (
                <>
                  <span className="flex items-center gap-1.5">
                    <kbd className="kbd">↑</kbd>
                    <kbd className="kbd">↓</kbd>
                    Move
                  </span>
                  <span className="flex items-center gap-1.5">
                    <kbd className="kbd">Enter</kbd>
                    Open
                  </span>
                </>
              )}
              <span className="ml-auto flex items-center gap-1.5">
                <kbd className="kbd">Esc</kbd>
                Close
              </span>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
