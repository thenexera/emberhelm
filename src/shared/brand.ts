// The product's name and who made it, in one place. A panel's owner can choose another name in the settings.
export const PRODUCT_NAME = "Emberhelm";
export const MAKER = "Nexera";
export const REPOSITORY = "https://github.com/thenexera/emberhelm";
export const DEFAULT_ACCENT = "lantern";

/** The name to show for this panel: the one its owner chose, or the product's own. */
export const displayPanelName = (chosen?: string | null): string => chosen?.trim() || PRODUCT_NAME;
