import React, { useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Boxes, HardDrive, KeyRound, LayoutGrid, LogOut, PanelLeftClose, PanelLeftOpen, Server, Settings, X } from "lucide-react";
import { mayGo } from "../../lib/leaving";
import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";
import { useServers } from "../../hooks/usePanelData";
import { MAKER, displayPanelName } from "../../../shared/brand";
import { Logo } from "../brand/Logo";
import { Lamp, statusLabel, statusTone } from "../ui";
import { emptyListNote, shownStatus } from "../../../shared/serverStatus";

interface SidebarProps {
  /** Closes the menu after a choice. Set only when the menu is a drawer on a small screen. */
  onClose?: () => void;
  isCollapsed?: boolean;
  toggleCollapse?: () => void;
}

const SHOWN_SERVERS = 7;
const SHOWN_KEY = "emberhelm_menu_servers";

function Item({ to, icon, label, end, narrow, onNavigate }: { to: string; icon: React.ReactNode; label: string; end?: boolean; narrow?: boolean; onNavigate?: () => void }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      data-tour={to}
      title={narrow ? label : undefined}
      className={({ isActive }) =>
        `nav-item ${narrow ? "justify-center !px-0" : ""} ${isActive ? "is-active" : ""}`
      }
    >
      <span className="flex w-4 shrink-0 justify-center [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      {!narrow && <span className="truncate">{label}</span>}
    </NavLink>
  );
}

export function Sidebar({ onClose, isCollapsed = false, toggleCollapse }: SidebarProps) {
  const location = useLocation();
  const { user, logout } = useAuth();
  const { panelName, isDevPanel } = useSettings();
  const { servers, state } = useServers();
  const narrow = isCollapsed && !onClose;
  const isAdmin = user?.role === "admin" || user?.role === "owner";
  const signOut = async () => { if (await mayGo("/login")) logout(); };
  const name = displayPanelName(panelName);

  // Running servers first, then by name, so the ones you are most likely to open are at the top.
  const listed = [...servers].sort((a, b) => Number(b.status === "online") - Number(a.status === "online") || a.name.localeCompare(b.name));
  const openServerId = location.pathname.match(/^\/servers\/([^/]+)/)?.[1];

  // How many there were last time. While they load, their places are kept, so that nothing below them jumps.
  const rows = Math.min(listed.length, SHOWN_SERVERS);
  useEffect(() => { if (state === "ready") localStorage.setItem(SHOWN_KEY, String(rows)); }, [state, rows]);
  const expected = state === "loading" ? Number(localStorage.getItem(SHOWN_KEY)) || 0 : 0;

  return (
    <aside className={`frame-menu ${narrow ? "is-narrow" : ""}`}>
      <div className={`frame-menu-head flex h-14 shrink-0 items-center ${narrow ? "justify-center" : "justify-between pl-4 pr-2"}`}>
        <Link to="/" onClick={onClose} className="flex min-w-0 items-center gap-2.5" title={name}>
          <Logo size={26} className="shrink-0" />
          {!narrow && (
            <span className="truncate text-[17px] font-semibold tracking-[-0.02em] text-ink" style={{ fontVariationSettings: '"SHRP" 100' }}>
              {name}
            </span>
          )}
        </Link>
        {onClose ? (
          <button type="button" onClick={onClose} className="btn btn-ghost btn-icon btn-sm" aria-label="Close menu"><X /></button>
        ) : (
          !narrow && toggleCollapse && (
            <button type="button" onClick={toggleCollapse} className="btn btn-ghost btn-icon btn-sm" aria-label="Collapse menu" title="Collapse menu"><PanelLeftClose /></button>
          )
        )}
      </div>

      <nav className="frame-nav" aria-label="Main">
        <div className="frame-group space-y-0.5">
          <Item to="/" end icon={<LayoutGrid />} label="Overview" narrow={narrow} onNavigate={onClose} />
          <Item to="/servers" end icon={<Server />} label="Servers" narrow={narrow} onNavigate={onClose} />
          <Item to="/machine" icon={<HardDrive />} label="Machine" narrow={narrow} onNavigate={onClose} />
        </div>

        {!narrow && (
          <div className="frame-group">
            <p className="mb-1.5 px-2.5 text-[12px] text-ink-faint">Your servers</p>
            {listed.length === 0 && expected > 0 ? (
              <div className="space-y-0.5" role="status" aria-label="Loading your servers">
                {Array.from({ length: expected }, (_, i) => (
                  <div key={i} className="nav-item nav-item-sm pointer-events-none">
                    <span className="flex w-4 shrink-0 justify-center"><Lamp /></span>
                    <span className="skeleton h-2.5" style={{ width: 96 - (i % 3) * 18 }} />
                  </div>
                ))}
              </div>
            ) : listed.length === 0 ? (
              <p className="px-2.5 text-[12.5px] text-ink-faint">{emptyListNote(state)}</p>
            ) : (
              <div className="space-y-0.5">
                {listed.slice(0, SHOWN_SERVERS).map((server) => (
                  <Link
                    key={server.id}
                    to={`/servers/${server.id}`}
                    onClick={onClose}
                    aria-current={openServerId === server.id ? "page" : undefined}
                    className={`nav-item nav-item-sm ${openServerId === server.id ? "is-active" : ""}`}
                  >
                    <span className="flex w-4 shrink-0 justify-center"><Lamp tone={statusTone(shownStatus(server), server.suspended)} /></span>
                    <span className="relative truncate">{server.name}<span className="sr-only">, {statusLabel(shownStatus(server), server.suspended)}</span></span>
                  </Link>
                ))}
                {listed.length > SHOWN_SERVERS && (
                  <Link to="/servers" onClick={onClose} className="block px-2.5 pt-1 text-[12.5px] text-ink-faint hover:text-ink">
                    All {listed.length} servers
                  </Link>
                )}
              </div>
            )}
          </div>
        )}

        {isAdmin && (
          <div className="frame-group">
            {!narrow && <p className="mb-1.5 px-2.5 text-[12px] text-ink-faint">Administration</p>}
            <div className="space-y-0.5">
              <Item to="/admin/servers" icon={<Boxes />} label="All servers" narrow={narrow} onNavigate={onClose} />
              <Item to="/api-keys" icon={<KeyRound />} label="API keys" narrow={narrow} onNavigate={onClose} />
              <Item to="/admin/settings" icon={<Settings />} label="Settings" narrow={narrow} onNavigate={onClose} />
            </div>
          </div>
        )}
        <div className="frame-wall" aria-hidden="true" />
      </nav>

      <div className="frame-menu-foot shrink-0 p-3">
        {narrow ? (
          <div className="flex flex-col items-center gap-1">
            <NavLink
              to="/account"
              data-tour="/account"
              title="Your account"
              aria-label="Your account"
              className={({ isActive }) => `monogram mb-1 ${isActive ? "is-active" : ""}`}
            >
              {(user?.username?.[0] || "?").toUpperCase()}
            </NavLink>
            {toggleCollapse && (
              <button type="button" onClick={toggleCollapse} className="btn btn-ghost btn-icon btn-sm" aria-label="Expand menu" title="Expand menu"><PanelLeftOpen /></button>
            )}
            <button type="button" onClick={signOut} className="btn btn-ghost btn-icon btn-sm" aria-label="Sign out" title="Sign out"><LogOut /></button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1">
              <NavLink
                to="/account"
                onClick={onClose}
                data-tour="/account"
                className={({ isActive }) => `nav-item min-w-0 flex-1 !h-auto !p-1.5 ${isActive ? "is-active" : ""}`}
                title="Your account"
              >
                <span className="monogram">
                  {(user?.username?.[0] || "?").toUpperCase()}
                </span>
                <span className="min-w-0 leading-tight">
                  <span className="block truncate text-[13px] font-medium text-ink">{user?.username || "Account"}</span>
                  <span className="block truncate text-[11.5px] capitalize text-ink-muted">{user?.role || "user"}</span>
                </span>
              </NavLink>
              <button type="button" onClick={signOut} className="btn btn-ghost btn-icon btn-sm shrink-0" aria-label="Sign out" title="Sign out"><LogOut /></button>
            </div>
            <p className="mt-2.5 px-1.5 text-[11.5px] text-ink-faint">
              Made by {MAKER}{isDevPanel ? ", developer build" : ""}
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
