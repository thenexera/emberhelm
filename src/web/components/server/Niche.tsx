import React from "react";
import { Spot } from "../../art/Pictures";
import type { SpotName } from "../../lib/pictures";

/**
 * A window in a slab onto the night, with a little scene floating in it. Give it a height and a width.
 * `look` picks the stretch of sky, 0 to 100; `asleep` puts its light out.
 */
export function Niche({ art, look, asleep = false, className = "" }: { art: SpotName; look: number; asleep?: boolean; className?: string }) {
  return (
    <span className={`scene ${className}`} style={{ "--look": `${look}%` } as React.CSSProperties} aria-hidden="true">
      <Spot name={art} className={`absolute inset-0 m-0 h-full w-full object-contain ${asleep ? "brightness-50 saturate-50" : ""}`} />
    </span>
  );
}
