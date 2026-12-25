const NAME = "[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*";
const DOCKER_IMAGE = new RegExp(
  "^(?:[a-zA-Z0-9][a-zA-Z0-9.-]*(?::[0-9]{1,5})?/)?" + // registry host and port
    `${NAME}(?:/${NAME})*` +
    "(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?" + // tag
    "(?:@sha256:[a-f0-9]{64})?$"
);

/** How servers run on this panel: as the settings say, or as it was chosen when the panel was installed. */
export const defaultRuntimeOf = (settings: any): string => settings?.defaultRuntime || process.env.DEFAULT_RUNTIME || "docker";

/** True for an ordinary image reference such as "ghcr.io/team/app:1.2". */
export function isValidDockerImage(image: unknown): image is string {
  return typeof image === "string" && image.length <= 255 && DOCKER_IMAGE.test(image);
}

/**
 * Check the user-supplied fields that end up in image tags and file names.
 * Returns an error message, or null when every field given is acceptable.
 */
export function findInvalidRuntimeField(fields: { version?: unknown; javaVersion?: unknown; dockerImage?: unknown }): string | null {
  const { version, javaVersion, dockerImage } = fields;
  if (version && !(["string", "number"].includes(typeof version) && /^[A-Za-z0-9][A-Za-z0-9 ._+-]{0,63}$/.test(String(version)))) {
    return "Invalid version.";
  }
  if (javaVersion && !/^[0-9]{1,2}$/.test(String(javaVersion))) {
    return "Invalid Java version.";
  }
  if (dockerImage && !isValidDockerImage(dockerImage)) {
    return "Invalid Docker image name. Use a reference such as 'ghcr.io/owner/image:tag'.";
  }
  return null;
}
