import React, { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

interface SearchableDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder: string;
  searchPlaceholder?: string;
  className?: string;
  disabled?: boolean;
  /** What is chosen here, for people who cannot see the label above it. */
  label?: string;
}

/** A select with a search box, for lists too long to scan. Arrow keys move, Enter chooses, Escape closes. */
export default function SearchableDropdown({
  value,
  onChange,
  options,
  placeholder,
  searchPlaceholder = "Search",
  className = "",
  disabled = false,
  label,
}: SearchableDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [active, setActive] = useState(0);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Near the bottom of a page or a dialog the list would open out of sight: bring it into view.
  useEffect(() => {
    if (isOpen) menuRef.current?.scrollIntoView({ block: "nearest" });
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [isOpen, active, searchQuery]);

  const selectedOption = options.find((o) => o.value === value);
  const words = searchQuery.toLowerCase();
  const shown = options.filter((o) => o.label.toLowerCase().includes(words) || o.value.toLowerCase().includes(words));

  const open = () => {
    setSearchQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setIsOpen(true);
  };

  const close = (returnFocus = false) => {
    setIsOpen(false);
    setSearchQuery("");
    if (returnFocus) triggerRef.current?.focus();
  };

  const choose = (next: string) => {
    onChange(next);
    close(true);
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[active]) choose(shown[active].value);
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
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={label && `${label}: ${selectedOption?.label ?? placeholder}`}
        onClick={() => (isOpen ? close() : open())}
        onKeyDown={(e) => {
          if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            open();
          }
        }}
        className={`picker ${className}`}
      >
        <span className={`min-w-0 truncate ${selectedOption ? "" : "text-ink-faint"}`}>{selectedOption ? selectedOption.label : placeholder}</span>
        <ChevronDown size={15} className="shrink-0 text-ink-muted" aria-hidden="true" />
      </button>

      {isOpen && (
        <div ref={menuRef} className="menu absolute left-0 right-0 top-full z-40 mt-1">
          <div className="field-icon mb-1">
            <Search />
            <input
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setActive(0); }}
              onKeyDown={onSearchKey}
              autoComplete="off"
              autoFocus
            />
          </div>
          <div ref={listRef} id={listId} role="listbox" className="max-h-60 overflow-y-auto">
            {shown.length === 0 ? (
              <p className="menu-label">{words ? "Nothing matches that search." : "There is nothing to choose from."}</p>
            ) : (
              shown.map((o, i) => {
                const isSelected = o.value === value;
                return (
                  <button
                    key={o.value}
                    id={`${listId}-${i}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    tabIndex={-1}
                    data-active={i === active}
                    onMouseMove={() => { if (i !== active) setActive(i); }}
                    onClick={() => choose(o.value)}
                    className={`menu-item justify-between ${i === active ? "is-active" : ""} ${isSelected ? "text-ink" : ""}`}
                  >
                    <span className="min-w-0 truncate">{o.label}</span>
                    {isSelected && <Check className="text-accent" />}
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
