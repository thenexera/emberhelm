// What a failed request means for somebody who is signing in, or who is signed in already.

/**
 * Whether the panel no longer accepts who this is. Only its own answer to that question counts: a lost
 * connection, a panel that is restarting or a mistyped old password leaves a person signed in.
 */
export function sessionEnded(error: any): boolean {
  return error?.response?.status === 401 && error.config?.url === "/api/auth/me";
}

/** Why signing in or creating an account did not work, and what to do about it. */
export function whyNotSignedIn(error: any, otherwise: string): string {
  const { status, data, headers } = error?.response ?? {};
  // 502 and up come from whatever stands in front of a panel that is restarting.
  if (!status || status >= 502) return "The panel did not answer. Check your connection, then try again.";
  if (status === 429) {
    const minutes = Math.ceil(Number(headers?.["retry-after"]) / 60);
    return `Too many tries. Wait ${minutes > 1 ? `${minutes} minutes` : minutes === 1 ? "a minute" : "a few minutes"}, then try again.`;
  }
  return typeof data?.error === "string" && data.error ? data.error : otherwise;
}
