let question: (() => Promise<boolean>) | null = null;
let isAsking = false;
/** The page that the question belongs to. The router counts the pages in the order in which they were opened. */
let here = { pathname: "", idx: NaN };

/** What has to be asked before the panel goes to another page, as long as something there is not saved. Null when nothing is. */
export const askBeforeLeaving = (ask: typeof question) => {
  question = ask;
  here = { pathname: window.location.pathname, idx: window.history.state?.idx };
};

/** One question at a time: while it is open, whatever else wants to leave stays. */
const ask = async (): Promise<boolean> => {
  if (isAsking || !question) return !question;
  isAsking = true;
  try {
    return await question();
  } finally {
    isAsking = false;
  }
};

/** Whether the panel may go to this page now, for whatever goes there without the browser's buttons: a link, the search, signing out. */
export const mayGo = async (path: string) => path.split("?")[0] === window.location.pathname || ask();

/**
 * Has the browser's Back and Forward buttons ask as well. They change the address first and tell the page afterwards, so
 * this goes back to where the person was, asks, and only then does what they wanted. Until then the panel's router must
 * not hear of it. The listener that came first hears first, so this has to be called before the router is drawn.
 */
export function guardHistory(): void {
  window.addEventListener("popstate", async (e) => {
    const steps = e.state?.idx - here.idx;
    if (!question || !steps || window.location.pathname === here.pathname) return;
    e.stopImmediatePropagation();
    window.history.go(-steps);
    if (!(await ask())) return;
    question = null;
    window.history.go(steps);
  });
}

/** Whether following a link takes this tab to another page. A new tab, or a link within the page, leaves it as it is. */
export function leavesPage(
  link: { origin: string; pathname: string; target: string; download?: string },
  click: { button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  here: { origin: string; pathname: string },
): boolean {
  if (click.button !== 0 || click.ctrlKey || click.metaKey || click.shiftKey) return false;
  if ((link.target && link.target !== "_self") || link.download) return false;
  return link.origin !== here.origin || link.pathname !== here.pathname;
}
