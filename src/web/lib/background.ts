import { ARRIVAL_SCENES, type ArrivalScene } from "./pictures";

/**
 * What lies behind every page, read from how it is saved: nothing for the sea of cloud a panel starts with,
 * "view:castle" for another of the panel's own views, or the address of a picture the owner brought.
 */
export function backgroundOf(saved?: string | null): { view: ArrivalScene | ""; picture: string } {
  const view = ARRIVAL_SCENES.find((name) => saved === `view:${name}`) ?? "";
  return { view, picture: !saved || saved.startsWith("view:") ? "" : saved };
}
