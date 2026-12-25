/**
 * Whether the panel has been updated since this tab was opened. Its scripts have new names then, and a page that
 * was not opened before the update can no longer be fetched. `script` is the main script this tab runs.
 */
export async function updatedSince(script: string, ask = () => fetch("/", { cache: "no-store" })): Promise<boolean> {
  try {
    const answer = await ask();
    return answer.ok && !(await answer.text()).includes(script);
  } catch {
    return false; // no connection: starting afresh would only lose the page
  }
}
