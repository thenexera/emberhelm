// The panel's pictures as components. They are decoration: the words beside them say the same thing.
// The files are photographs of small block-built scenes; their source is in tools/art.
import React, { useState } from "react";
import { pickIsland, skyOf } from "../../shared/islands";
import VISTA from "../assets/textures/vista.avif";
import { ARRIVAL_LIGHTS, fileArt, softwareArt, type ArrivalScene, type SpotName, type ThingName } from "../lib/pictures";

const byName = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([file, url]) => [file.slice(file.lastIndexOf("/") + 1, file.lastIndexOf(".")), url]));

const ISLANDS = byName(import.meta.glob<string>("../assets/islands/*.webp", { eager: true, query: "?url", import: "default" }));
const SPOTS = byName(import.meta.glob<string>("../assets/spots/*.webp", { eager: true, query: "?url", import: "default" }));
const SOFTWARE = byName(import.meta.glob<string>("../assets/software/*.webp", { eager: true, query: "?url", import: "default" }));
const THINGS = byName(import.meta.glob<string>("../assets/things/*.webp", { eager: true, query: "?url", import: "default" }));
const FILES = byName(import.meta.glob<string>("../assets/files/*.webp", { eager: true, query: "?url", import: "default" }));
const ARRIVAL = byName(import.meta.glob<string>("../assets/arrival/*.avif", { eager: true, query: "?url", import: "default" }));

interface ServerSceneProps {
  server: { id: string; type?: string; island?: string };
  /** Whether its lanterns burn: true for a running server. */
  lit: boolean;
  /** Give it a height and a width. The island is drawn as large as fits. */
  className?: string;
}

/**
 * A server's own island in its own piece of the night sky. One picture shows it by moonlight; a second
 * holds only the light of its lanterns, which is added on top while the server runs and fades away when
 * it stops.
 */
export function ServerScene({ server, lit, className = "" }: ServerSceneProps) {
  const name = server.island && ISLANDS[server.island] ? server.island : pickIsland(server, []);
  // The light of an island that is dark is fetched when its server starts.
  const [litFromTheStart] = useState(lit);
  const [wasLit, setWasLit] = useState(lit);
  if (lit && !wasLit) setWasLit(true);
  return (
    <span className={`scene ${className}`} style={{ "--look": `${skyOf(server.id)}%` } as React.CSSProperties} aria-hidden="true">
      <span className={`island ${lit ? "is-lit" : ""}`}>
        <img src={ISLANDS[name]} alt="" width={720} height={540} loading="lazy" decoding="async" draggable={false} />
        {wasLit && (
          <img src={ISLANDS[`${name}.light`]} alt="" width={720} height={540} loading="lazy" decoding="async" draggable={false} className={`island-light ${litFromTheStart ? "" : "is-new"}`} />
        )}
      </span>
    </span>
  );
}

const ARRIVAL_LAYERS = ["", ...Array.from({ length: ARRIVAL_LIGHTS }, (_, i) => `.light${i + 1}`)];

/**
 * The view behind the sign-in and sign-up pages: a village or a castle among its islands. The moonlit picture
 * has the line to itself, so there is something to see soon. When the light of every lantern has followed, they
 * come on one group after another. `animate` false lights them all at once.
 *
 * Last comes the view behind the pages, so it is there at once after signing in. On a phone it is also the
 * ground below the form.
 */
export function Arrival({ scene, animate }: { scene: ArrivalScene; animate: boolean }) {
  const [here, setHere] = useState<string[]>([]);
  const arrived = (layer: string) => setHere((all) => (all.includes(layer) ? all : [...all, layer]));
  const complete = here.length >= ARRIVAL_LAYERS.length;
  const state = [here.includes("") && "is-here", complete && "is-lit", !animate && "is-still"].filter(Boolean).join(" ");
  return (
    <>
      <div className={`arrival-view ${state}`} aria-hidden="true">
        {ARRIVAL_LAYERS.slice(0, here.length ? undefined : 1).map((layer, i) => (
          <picture key={layer}>
            <source media="(max-width: 639px)" srcSet={ARRIVAL[`${scene}-phone${layer}`]} />
            <img
              src={ARRIVAL[`${scene}-wide${layer}`]}
              alt=""
              decoding="async"
              draggable={false}
              className={layer ? "arrival-light" : ""}
              style={layer ? ({ "--turn": i - 1 } as React.CSSProperties) : undefined}
              onLoad={() => arrived(layer)}
              onError={() => arrived(layer)}
            />
          </picture>
        ))}
      </div>
      {complete && (
        <img src={VISTA} alt="" decoding="async" draggable={false} className={`arrival-ground ${here.includes("ground") ? "is-here" : ""}`} onLoad={() => arrived("ground")} />
      )}
    </>
  );
}

/** A little scene for a screen with nothing in it yet. Where the panel does not answer, the words do without it. */
export function Spot({ name, className = "" }: { name: SpotName; className?: string }) {
  return <img src={SPOTS[name]} alt="" width={400} height={300} decoding="async" draggable={false} className={`spot ${className}`} onError={(e) => { e.currentTarget.hidden = true; }} />;
}

function Small({ src, size, className }: { src: string; size: number; className: string }) {
  return <img src={src} alt="" width={size} height={size} decoding="async" draggable={false} className={`shrink-0 object-contain ${className}`} style={{ width: size, height: size }} />;
}

/** The object that stands for a server's software. */
export function SoftwareIcon({ type, size = 40, className = "" }: { type?: string | null; size?: number; className?: string }) {
  return <Small src={SOFTWARE[softwareArt(type)]} size={size} className={className} />;
}

/** What a file or a folder is, as an object. */
export function FileIcon({ name, isFolder, size = 28, className = "" }: { name: string; isFolder: boolean; size?: number; className?: string }) {
  const art = fileArt(name, isFolder);
  return <Small src={FILES[art] ?? THINGS[art]} size={size} className={className} />;
}

/** A dimension of a world, or a machine. */
export function Thing({ name, size = 48, className = "" }: { name: ThingName; size?: number; className?: string }) {
  return <Small src={THINGS[name]} size={size} className={className} />;
}
