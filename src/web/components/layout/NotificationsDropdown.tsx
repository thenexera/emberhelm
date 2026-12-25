import React, { useState, useEffect, useRef } from "react";
import { Bell, Trash2, X } from "lucide-react";
import { mayGo } from "../../lib/leaving";
import { useNavigate } from "react-router-dom";
import { Spot } from "../../art/Pictures";
import { Lamp } from "../ui";
import type { StatusTone } from "../../../shared/serverStatus";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: "info" | "success" | "warning" | "error";
  timestamp: string;
  read: boolean;
  link?: string;
}

// What a new person finds here. Neither note reports an event, so neither carries a time.
const DEFAULT_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "notif-3",
    title: "Welcome",
    message: "Your servers are on the Servers page. Open one to reach its console, files and settings.",
    type: "info",
    timestamp: "",
    read: false,
    link: "/servers"
  },
  {
    id: "notif-2",
    title: "Keep your account safe",
    message: "Use a password you use nowhere else, and add a second step to signing in on your account page.",
    type: "info",
    timestamp: "",
    read: false,
    link: "/account"
  }
];

// Earlier versions saved three sample notices with made-up times and a status nothing had checked.
// Any still in storage are swapped for the notes above (or dropped), keeping whether they were read.
const SAMPLE_IDS = new Set(["notif-1", "notif-2", "notif-3"]);

function withoutSamples(saved: NotificationItem[]): NotificationItem[] {
  return saved.flatMap((item) => {
    if (!SAMPLE_IDS.has(item.id)) return [item];
    const current = DEFAULT_NOTIFICATIONS.find((note) => note.id === item.id);
    return current ? [{ ...current, read: item.read }] : [];
  });
}

const TONE: Record<NotificationItem["type"], StatusTone> = { success: "ok", warning: "warn", error: "bad", info: "off" };

export default function NotificationsDropdown() {
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    try {
      const saved = localStorage.getItem("emberhelm_notifications");
      return saved ? withoutSamples(JSON.parse(saved)) : DEFAULT_NOTIFICATIONS;
    } catch {
      return DEFAULT_NOTIFICATIONS;
    }
  });

  const dropdownRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    localStorage.setItem("emberhelm_notifications", JSON.stringify(notifications));
  }, [notifications]);

  // Close dropdown on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  // A button that was pressed may be gone, together with its notice. The keyboard then stays in the menu.
  useEffect(() => {
    if (isOpen && !dropdownRef.current?.contains(document.activeElement)) menuRef.current?.focus();
  }, [isOpen, notifications]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const clearAll = () => {
    setNotifications([]);
  };

  const markAsRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  };

  const deleteNotification = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  const handleNotificationClick = async (notif: NotificationItem) => {
    markAsRead(notif.id);
    if (!notif.link) return;
    setIsOpen(false);
    if (await mayGo(notif.link)) navigate(notif.link);
  };

  const filteredNotifications = notifications.filter((n) => {
    if (filter === "unread") return !n.read;
    return true;
  });

  return (
    <div
      className="relative"
      ref={dropdownRef}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !isOpen) return;
        setIsOpen(false);
        bellRef.current?.focus();
      }}
    >
      <button
        ref={bellRef}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        title="Notifications"
        className={`btn btn-ghost btn-icon relative ${isOpen ? "bg-black/30 text-ink" : ""}`}
      >
        <Bell />
        {unreadCount > 0 && (
          <span className="lamp lamp-accent absolute right-[8px] top-[8px]" aria-hidden="true" />
        )}
      </button>

      {isOpen && (
        <div ref={menuRef} tabIndex={-1} role="dialog" aria-label="Notifications" className="menu absolute outline-none right-0 top-full z-50 mt-4 w-[340px] max-w-[calc(100vw-24px)] p-[var(--t)]">
          <div className="flex min-h-[42px] items-center justify-between gap-2 border-b border-line py-1.5 pl-3 pr-1.5">
            <h2 className="text-[13px] font-semibold text-ink">Notifications</h2>
            <div className="flex items-center gap-0.5">
              {unreadCount > 0 && (
                <button type="button" onClick={markAllRead} className="btn btn-ghost btn-sm">
                  Mark all as read
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="btn btn-ghost btn-icon btn-sm hover:!text-bad"
                  aria-label="Clear all notifications"
                  title="Clear all notifications"
                >
                  <Trash2 />
                </button>
              )}
            </div>
          </div>

          {notifications.length > 0 && (
            <div className="border-b border-line px-3 py-2">
              <div className="segmented" role="group" aria-label="Show">
                <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
                  All <span className="num text-ink-faint">{notifications.length}</span>
                </button>
                <button type="button" aria-pressed={filter === "unread"} onClick={() => setFilter("unread")}>
                  Unread <span className="num text-ink-faint">{unreadCount}</span>
                </button>
              </div>
            </div>
          )}

          <div className="max-h-[min(360px,60dvh)] overflow-y-auto p-1">
            {filteredNotifications.length === 0 ? (
              <div className="flex flex-col items-center px-3 pb-6 pt-4 text-center text-[13px] text-ink-muted">
                <Spot name="bell" className="!m-0 !w-40" />
                {notifications.length > 0 ? "Nothing unread." : "No notifications."}
              </div>
            ) : (
              filteredNotifications.map((notif) => (
                <div key={notif.id} className="flex items-start gap-0.5">
                  <button type="button" onClick={() => handleNotificationClick(notif)} className="menu-item min-w-0 flex-1 items-start py-2">
                    <span className="flex h-[19px] w-4 shrink-0 items-center justify-center">
                      <Lamp tone={TONE[notif.type]} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block ${notif.read ? "text-ink-muted" : "font-semibold text-ink"}`}>
                        {notif.title}
                        {!notif.read && <span className="sr-only"> (unread)</span>}
                      </span>
                      <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-muted">{notif.message}</span>
                      {notif.timestamp && <span className="mt-1 block text-[12px] text-ink-faint">{notif.timestamp}</span>}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => deleteNotification(notif.id, e)}
                    className="btn btn-ghost btn-icon btn-sm mt-1 shrink-0"
                    aria-label={`Dismiss ${notif.title}`}
                    title="Dismiss"
                  >
                    <X />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
