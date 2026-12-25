// The proof of who is signed in, as this browser keeps it.
const KEY = "emberhelm_token";

export const savedToken = (): string | null => localStorage.getItem(KEY);
export const keepToken = (token: string) => localStorage.setItem(KEY, token);
export const dropToken = () => localStorage.removeItem(KEY);

/** The same address with the proof in it, for what the browser fetches by itself: a download has no headers of ours. */
export function signedAddress(address: string): string {
  const token = savedToken();
  return token ? `${address}${address.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}` : address;
}
