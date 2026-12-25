import { useId } from "react";
import { MAKER, displayPanelName } from "../../../shared/brand";
import { useSettings } from "../../context/SettingsContext";

/**
 * The Emberhelm mark: a block of stone seen from its corner that wears a helmet's visor, with an ember's light inside.
 * The light takes the panel's accent colour. The same drawing is in public/emberhelm-mark.svg.
 */
export function LogoMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  const id = useId(), accent = "var(--accent, #ffb43a)";
  const paint = (name: string) => `url(#${id}${name})`;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}left`} x1="4" y1="9" x2="13" y2="29" gradientUnits="userSpaceOnUse"><stop stopColor="#aab2c1"/><stop offset="1" stopColor="#4d5668"/></linearGradient>
        <linearGradient id={`${id}right`} x1="28" y1="9" x2="18" y2="29" gradientUnits="userSpaceOnUse"><stop stopColor="#5a6477"/><stop offset="1" stopColor="#232a37"/></linearGradient>
        <linearGradient id={`${id}top`} x1="16" y1="2" x2="16" y2="15.8" gradientUnits="userSpaceOnUse"><stop stopColor="#c6ccd7"/><stop offset="1" stopColor="#eef0f4"/></linearGradient>
        <radialGradient id={`${id}fire`} cx="16" cy="21.6" r="10.4" gradientTransform="matrix(1 0 0 .8 0 4.3)" gradientUnits="userSpaceOnUse"><stop stopColor="#fffdf2"/><stop offset=".22" stopColor="#fff3cf"/><stop offset=".66" stopColor={accent}/></radialGradient>
        <radialGradient id={`${id}shine`} cx="16" cy="21" r="12" gradientUnits="userSpaceOnUse"><stop offset=".3" stopColor={accent} stopOpacity=".6"/><stop offset="1" stopColor={accent} stopOpacity="0"/></radialGradient>
        <clipPath id={`${id}helm`}><path d="M16 2 28 8.9v14.2L19.4 28.05V23.45L16 25.4 12.6 23.45v4.6L4 23.1V8.9z"/></clipPath>
      </defs>
      <g clipPath={paint("helm")}>
        <path d="M4 8.9 16 15.8V30L4 23.1z" fill={paint("left")}/>
        <path d="M28 8.9 16 15.8V30l12-6.9z" fill={paint("right")}/>
        <path d="M4 8.9 16 15.8 28 8.9v14.2L16 30 4 23.1z" fill={paint("shine")}/>
        <path d="M16 2 28 8.9 16 15.8 4 8.9z" fill={paint("top")}/>
        <path d="M16 4.9 23 8.9 16 12.9 9 8.9z" fill="#8d96a7"/>
        <path d="M16 4.9 23 8.9l-1.6.9L16 6.7l-5.4 3.1L9 8.9z" fill="#5d6678"/>
        <path d="M6.1 14.01L16 19.7 25.9 14.01V17.61L18.6 22.61V23.91L16 25.4 13.4 23.91V22.61L6.1 17.61z" fill="#0a0d13" stroke="#0a0d13" strokeWidth="1.6"/>
        <path className="ember" d="M6.1 14.01L16 19.7 25.9 14.01V17.61L18.6 22.61V23.91L16 25.4 13.4 23.91V22.61L6.1 17.61z" fill={paint("fire")}/>
      </g>
    </svg>
  );
}

/** The panel's logo: the owner's own picture when one is set in Settings, otherwise the mark. */
export function Logo({ size = 28, className = "" }: { size?: number; className?: string }) {
  const { panelLogo, panelName } = useSettings();
  if (panelLogo) {
    return <img src={panelLogo} alt={`${displayPanelName(panelName)} logo`} width={size} height={size} className={`object-contain ${className}`} style={{ width: size, height: size }} />;
  }
  return <LogoMark size={size} className={className} />;
}

/** Mark and name together. `credit` adds the maker's line under the name. */
export function Wordmark({ size = 28, credit = false, className = "" }: { size?: number; credit?: boolean; className?: string }) {
  const { panelName } = useSettings();
  return (
    <span className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
      <Logo size={size} className="shrink-0" />
      <span className="min-w-0 leading-none">
        <span className="block truncate font-semibold tracking-[-0.02em] text-ink" style={{ fontSize: Math.round(size * 0.6), fontVariationSettings: '"SHRP" 100' }}>
          {displayPanelName(panelName)}
        </span>
        {credit && <span className="mt-1 block text-[11px] text-ink-faint">by {MAKER}</span>}
      </span>
    </span>
  );
}
