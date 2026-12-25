import React, { useEffect, useRef } from "react";
import { AlertCircle } from "lucide-react";
import { Arrival } from "../../art/Pictures";
import { MAKER } from "../../../shared/brand";
import { useSettings } from "../../context/SettingsContext";
import type { ArrivalScene } from "../../lib/pictures";
import { Wordmark } from "../brand/Logo";

interface AuthFrameProps {
  title: string;
  intro: React.ReactNode;
  scene?: ArrivalScene;
  animate?: boolean;
  children: React.ReactNode;
}

/**
 * The frame shared by the sign-in and sign-up pages: the form on a slab of cut stone, in front of a village
 * or a castle among its islands. On a phone the view is a band across the top. An owner's own background
 * picture takes its place.
 */
export function AuthFrame({ title, intro, scene = "village", animate = true, children }: AuthFrameProps) {
  const { panelBackgroundImage, panelBackgroundBlur } = useSettings();
  return (
    <div className="arrival">
      {panelBackgroundImage ? (
        // Brighter than behind the other pages, where words stand on it. Scaled, so that no blurred edge shows.
        <div
          className="arrival-view"
          style={{ background: `url("${panelBackgroundImage}") center / cover`, filter: `blur(${panelBackgroundBlur || 0}px)`, scale: "1.08" }}
          aria-hidden="true"
        />
      ) : (
        <Arrival scene={scene} animate={animate} />
      )}

      <main className="arrival-slab panel panel-float">
        <Wordmark size={34} />
        <h1 className="mt-6 text-[29px] font-semibold leading-[1.15] tracking-[-0.025em]">{title}</h1>
        <p className="mt-2 text-[14px] text-ink-muted">{intro}</p>
        <div className="mt-6">{children}</div>
        <p className="arrival-credit">Made by {MAKER}</p>
      </main>

      {!panelBackgroundImage && (
        <p className="arrival-note">
          Every server here gets an island of its own. Its lantern burns while the server is running, and goes dark when it stops.
        </p>
      )}
    </div>
  );
}

/** Why it did not work. On a phone with its keyboard open the form is scrolled, so this brings itself into sight. */
export function Problem({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest" }); }, [text]);
  return (
    <div ref={box} className="callout callout-bad mb-4 scroll-my-4" role="alert">
      <AlertCircle />
      <span>{text}</span>
    </div>
  );
}

/** "or" between two ways of signing in. */
export function OrRule() {
  return (
    <div className="my-5 flex items-center gap-3 text-[12px] text-ink-faint">
      <span className="divider flex-1" />
      or
      <span className="divider flex-1" />
    </div>
  );
}
