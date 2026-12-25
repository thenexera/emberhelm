import { NotLoaded } from "../ui";

/** In place of the servers while the panel has never managed to load them. */
export function ServersNotLoaded({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="panel">
      <NotLoaded
        title="Your servers could not be loaded"
        text="The panel keeps trying every few seconds. If this stays, check that the panel is still running on its machine."
        onRetry={onRetry}
      />
    </div>
  );
}
