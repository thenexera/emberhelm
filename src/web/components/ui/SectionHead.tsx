import React from "react";
import { Spot } from "../../art/Pictures";
import { skyOf } from "../../../shared/islands";
import type { SpotName } from "../../lib/pictures";
import { Spinner } from ".";

/** The head of a section: a niche onto the night, with the little scene that stands for it beside its name. */
export function SectionHead({ art, title, text, status, children }: { art: SpotName | React.ReactElement; title: string; text?: React.ReactNode; status?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="scene place" style={{ "--look": `${skyOf(title)}%` } as React.CSSProperties}>
      {typeof art === "string" ? <Spot name={art} /> : art}
      <div className="place-words">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5"><h2>{title}</h2>{status}</div>
        {text && <p>{text}</p>}
        {children}
      </div>
    </div>
  );
}

/** The foot of a form. It says so while something is not saved yet, and only then is there something to save. */
export function SaveFooter({ changed, saving, onUndo, children }: { changed: boolean; saving: boolean; onUndo: () => void; children?: React.ReactNode }) {
  return (
    <div className="panel-footer flex-wrap">
      {changed && (
        <p role="status" className="mr-auto flex items-center gap-2.5 text-[13px] font-medium text-ink">
          <span className="lamp lamp-accent" aria-hidden="true" /> Not saved yet
        </p>
      )}
      {children}
      {changed && <button type="button" className="btn btn-ghost" onClick={onUndo}>Undo</button>}
      <button type="submit" className="btn btn-primary" disabled={!changed || saving}>
        {saving && <Spinner />} Save changes
      </button>
    </div>
  );
}
