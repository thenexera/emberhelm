import crypto from "crypto";

const UPLOADED = /^data:(image\/(?:png|jpeg|webp|avif|gif));base64,(.+)$/;

/** A picture the owner uploaded, as saved in the settings; null for anything else. */
export function readUploaded(saved: unknown) {
  const [, type, data] = UPLOADED.exec(typeof saved === "string" ? saved : "") ?? [];
  return data ? { type, bytes: Buffer.from(data, "base64") } : null;
}

/** What the browser gets instead: an address that changes with the picture, so it may keep the file for ever. */
export function pictureAddress(kind: "logo" | "background", saved?: string) {
  if (!saved || !UPLOADED.test(saved)) return saved || "";
  return `/api/settings/picture/${kind}?v=${crypto.createHash("sha1").update(saved).digest("hex").slice(0, 12)}`;
}

/** Whether something may be saved as the logo or background: nothing, a view of the panel's own, or a picture and where it is. */
export const isPictureSetting = (value: unknown) => typeof value === "string" && /^($|view:|data:image\/|https?:\/\/|\/)/.test(value);
