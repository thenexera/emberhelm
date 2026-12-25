// One shared, repeating request that any number of parts of the page can listen to. It runs only
// while someone is listening and the page is visible, so two components never ask for the same thing twice.
type PollState = "loading" | "ready" | "error";
interface PollSnapshot<T> { data: T; state: PollState }

interface PollerOptions<T> {
  /** Milliseconds between requests. */
  every: number;
  initial: T;
  /** Defaults to "the browser tab is showing". */
  isVisible?: () => boolean;
}

export function createPoller<T>(load: () => Promise<T>, options: PollerOptions<T>) {
  const isVisible = options.isVisible ?? (() => typeof document === "undefined" || document.visibilityState === "visible");
  const listeners = new Set<() => void>();
  let snapshot: PollSnapshot<T> = { data: options.initial, state: "loading" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let loaded = false;
  let round = 0;
  let run = 0; // goes up when listening starts or ends, so a request from before does not keep a second round going

  const set = (next: PollSnapshot<T>) => {
    if (next.state === snapshot.state && JSON.stringify(next.data) === JSON.stringify(snapshot.data)) return;
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  const refresh = async () => {
    const mine = ++round;
    try {
      const data = await load();
      if (mine !== round) return; // a newer request has already answered
      loaded = true;
      set({ data, state: "ready" });
    } catch {
      if (mine === round) set({ data: snapshot.data, state: "error" });
    }
  };

  const tick = async (mine: number) => {
    if (!loaded || isVisible()) await refresh();
    if (mine === run) timer = setTimeout(tick, options.every, mine);
  };

  return {
    get: () => snapshot,
    refresh,
    /** Forget what was loaded, for example when someone else signs in. */
    reset: () => { loaded = false; round++; snapshot = { data: options.initial, state: "loading" }; },
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) void tick(++run);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) { run++; clearTimeout(timer); }
      };
    },
  };
}
