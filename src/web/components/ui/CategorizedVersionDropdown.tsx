import React, { useState, useRef, useEffect, useId, useMemo } from "react";
import { Check, ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { isBeta, versionLines, type VersionLine } from "../../lib/versionLines";

interface CategorizedVersionDropdownProps {
  value: string;
  onChange: (value: string) => void;
  versions: string[];
  software?: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  /** What is chosen here, for people who cannot see the label above it. */
  label?: string;
}

/** One line of the open list: either a release line that opens and closes, or a version to choose. */
interface Row {
  key: string;
  group?: VersionLine;
  version?: string;
  nested?: boolean;
}

/**
 * Chooses a software version. Minecraft versions are grouped by release line (1.21.x, 1.20.x, ...),
 * one group open at a time; typing in the search box lists every match instead.
 * Other software has only a few versions: they are one plain list.
 * Arrow keys move, Enter chooses or opens a group, Escape closes.
 */
export default function CategorizedVersionDropdown({
  value,
  onChange,
  versions = [],
  software = "paper",
  disabled = false,
  className = "",
  placeholder = "Choose a version",
  label
}: CategorizedVersionDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const categories = useMemo(() => versionLines(software, versions), [software, versions]);

  // Find which category contains the active value and expand it by default
  useEffect(() => {
    if (isOpen) {
      if (value) {
        const found = categories.find(c => c.versions.includes(value));
        if (found) {
          setExpandedCategory(found.label);
          return;
        }
      }
      // If none selected, default expand the first (newest) category
      if (categories.length > 0) {
        setExpandedCategory(categories[0].label);
      }
    }
  }, [isOpen, value, categories]);

  // Handle category toggle
  const toggleCategory = (label: string) => {
    setExpandedCategory(prev => (prev === label ? null : label));
  };

  // If search query is active, filter all versions
  const isSearching = searchQuery.trim().length > 0;
  const searchLower = searchQuery.toLowerCase().trim();

  // Everything the open list shows, top to bottom, so the arrow keys can walk it.
  const rows: Row[] = isSearching || categories.length === 0
    ? (categories.length ? categories.flatMap(c => c.versions) : versions)
        .filter(v => v.toLowerCase().includes(searchLower))
        .map(v => ({ key: `v:${v}`, version: v }))
    : categories.flatMap((cat): Row[] => [
        { key: `g:${cat.label}`, group: cat },
        ...(expandedCategory === cat.label ? cat.versions.map(v => ({ key: `v:${v}`, version: v, nested: true })) : []),
      ]);
  const words = (v: string) => (v === "latest" ? "Latest" : v);
  const activeIndex = Math.max(0, rows.findIndex(r => r.key === activeKey));

  // Near the bottom of a page or a dialog the list would open out of sight: bring it into view.
  useEffect(() => {
    if (isOpen) menuRef.current?.scrollIntoView({ block: "nearest" });
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [isOpen, activeKey, expandedCategory, searchQuery]);

  const open = () => {
    setSearchQuery("");
    setActiveKey(value ? `v:${value}` : null);
    setIsOpen(true);
  };

  const close = (returnFocus = false) => {
    setIsOpen(false);
    setSearchQuery("");
    if (returnFocus) triggerRef.current?.focus();
  };

  const choose = (v: string) => {
    onChange(v);
    close(true);
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const row = rows[activeIndex];
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = rows[Math.min(rows.length - 1, activeIndex + 1)];
      if (next) setActiveKey(next.key);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = rows[Math.max(0, activeIndex - 1)];
      if (next) setActiveKey(next.key);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (row?.group) {
        setActiveKey(row.key);
        toggleCategory(row.group.label);
      } else if (row?.version) {
        choose(row.version);
      }
    } else if (e.key === "ArrowRight" && row?.group && !isSearching) {
      e.preventDefault();
      setActiveKey(row.key);
      setExpandedCategory(row.group.label);
    } else if (e.key === "ArrowLeft" && row?.group && !isSearching) {
      e.preventDefault();
      setActiveKey(row.key);
      if (expandedCategory === row.group.label) setExpandedCategory(null);
    } else if (e.key === "Escape") {
      // Stops here, so a dialog around the dropdown stays open.
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") {
      close();
    }
  };

  return (
    <div ref={dropdownRef} className={`relative ${disabled ? "pointer-events-none opacity-50" : ""} ${isOpen ? "z-30" : ""}`}>
      {/* Trigger */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={label && `${label}: ${words(value) || placeholder}`}
        onClick={() => (isOpen ? close() : open())}
        onKeyDown={(e) => {
          if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            open();
          }
        }}
        className={`picker ${className}`}
      >
        {value ? <span className="mono min-w-0 truncate">{words(value)}</span> : <span className="min-w-0 truncate font-sans text-ink-faint">{placeholder}</span>}
        <ChevronDown size={15} className="shrink-0 text-ink-muted" aria-hidden="true" />
      </button>

      {/* List */}
      {isOpen && (
        <div ref={menuRef} className="menu absolute left-0 right-0 top-full z-40 mt-1">
          <div className="field-icon mb-1">
            <Search />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={rows[activeIndex] ? `${listId}-${activeIndex}` : undefined}
              aria-label="Find a version"
              placeholder="Find a version"
              className="!pr-9"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setActiveKey(null); }}
              onKeyDown={onSearchKey}
              autoComplete="off"
              autoFocus
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => { setSearchQuery(""); setActiveKey(null); searchRef.current?.focus(); }}
                className="absolute inset-y-0 right-1 my-auto flex h-7 w-7 items-center justify-center text-ink-faint hover:text-ink"
                aria-label="Clear search"
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div ref={listRef} id={listId} role="listbox" className="max-h-72 overflow-y-auto">
            {rows.length === 0 ? (
              <p className="menu-label">{searchLower ? "No version matches that search." : "No versions are listed for this software."}</p>
            ) : (
              rows.map((row, i) => {
                const isActive = i === activeIndex;
                const point = () => { if (!isActive) setActiveKey(row.key); };

                if (row.group) {
                  const cat = row.group;
                  const isExpanded = expandedCategory === cat.label;
                  const containsSelected = cat.versions.includes(value);
                  return (
                    <button
                      key={row.key}
                      id={`${listId}-${i}`}
                      type="button"
                      role="option"
                      aria-selected={false}
                      aria-label={`${cat.label}, ${cat.versions.length} ${cat.versions.length === 1 ? "version" : "versions"}, ${isExpanded ? "open" : "closed"}${containsSelected ? ", holds the chosen version" : ""}`}
                      tabIndex={-1}
                      data-active={isActive}
                      onMouseMove={point}
                      onClick={() => toggleCategory(cat.label)}
                      className={`menu-item ${isActive ? "is-active" : ""}`}
                    >
                      {isExpanded ? <ChevronDown /> : <ChevronRight />}
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="mono shrink-0 font-medium text-ink">{cat.label}</span>
                        <span className="num truncate text-[11.5px] text-ink-faint">
                          {cat.versions.length} {cat.versions.length === 1 ? "version" : "versions"}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11.5px] text-ink-faint">{cat.java}</span>
                      {containsSelected && <Check className="text-accent" aria-hidden="true" />}
                    </button>
                  );
                }

                const v = row.version as string;
                const isSel = value === v;
                return (
                  <button
                    key={row.key}
                    id={`${listId}-${i}`}
                    type="button"
                    role="option"
                    aria-selected={isSel}
                    tabIndex={-1}
                    data-active={isActive}
                    onMouseMove={point}
                    onClick={() => choose(v)}
                    className={`menu-item justify-between ${row.nested ? "pl-[33px]" : ""} ${isActive ? "is-active" : ""} ${isSel ? "text-ink" : ""}`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="mono truncate">{words(v)}</span>
                      {categories.length > 0 && v === versions[0] && <span className="tag -my-1 shrink-0">Latest</span>}
                      {categories.length > 0 && isBeta(versions, v) && <span className="tag -my-1 shrink-0">Beta</span>}
                    </span>
                    {isSel && <Check className="text-accent" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
