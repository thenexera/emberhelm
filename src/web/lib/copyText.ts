/**
 * Puts text on the clipboard and says whether that worked.
 *
 * Browsers only offer navigator.clipboard on https and on localhost, and many panels are opened at
 * http://<address>:6767. There the text goes into a box nobody sees, which is selected and copied the old way.
 */
export async function copyText(text: string, page: Pick<Window, "navigator" | "document"> = window): Promise<boolean> {
  try {
    await page.navigator.clipboard.writeText(text);
    return true;
  } catch {
    // None here, or not allowed.
  }
  const { document } = page;
  const had = document.activeElement as HTMLElement | null;
  const box = document.createElement("textarea");
  box.value = text;
  box.readOnly = true;
  box.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  document.body.append(box);
  box.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    // Refused as well.
  }
  box.remove();
  had?.focus({ preventScroll: true });
  return copied;
}
