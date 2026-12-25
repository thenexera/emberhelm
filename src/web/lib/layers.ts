/** Something the browser can switch off: the page, or a dialog on top of it. */
interface Layer { inert: boolean }

/**
 * What lies on top of what. Only the top layer can be clicked, reached with Tab or read aloud, so nobody
 * wanders out of an open dialog into the page behind it. Escape is for the top layer alone, too: the ones
 * below stay open, whatever it does with the key.
 */
export function createLayers(page: () => Layer | null) {
  const above: { layer: Layer; onEscape?: () => void }[] = [];
  const settle = () => {
    const all = [page(), ...above.map((entry) => entry.layer)];
    all.forEach((layer, i) => { if (layer) layer.inert = i < all.length - 1; });
  };
  return {
    /** Answers with how to close the layer again. */
    open(layer: Layer, onEscape?: () => void) {
      const entry = { layer, onEscape };
      above.push(entry);
      settle();
      return () => {
        const at = above.indexOf(entry);
        if (at < 0) return;
        above.splice(at, 1);
        layer.inert = false;
        settle();
      };
    },
    escape() {
      above[above.length - 1]?.onEscape?.();
    },
  };
}

const layers = createLayers(() => document.getElementById("root"));
const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") layers.escape(); };

export function openLayer(layer: Layer, onEscape?: () => void) {
  // The same listener for every layer, so it is there only once. If each had its own, a layer that closes
  // would pass the key press on to the next.
  document.addEventListener("keydown", onKey);
  return layers.open(layer, onEscape);
}
