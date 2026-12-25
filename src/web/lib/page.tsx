import React, { lazy, useState } from "react";

/**
 * A page, or a part of one, with a script of its own. `get` fetches the script ahead of time, and a page whose
 * script is here is drawn at once. With React's own `lazy` alone it would show a waiting screen even then, and
 * React keeps one of those up for 300 ms.
 */
export function page<P extends object>(load: () => Promise<{ default: React.ComponentType<P> }>) {
  let Here: React.ComponentType<P> | undefined;
  const get = () => load().then((script) => { Here = script.default; return script; });
  const Later = lazy(get) as unknown as React.ComponentType<P>;
  function Page(props: P) {
    const [Shown] = useState<React.ComponentType<P>>(() => Here ?? Later);
    return <Shown {...props} />;
  }
  return Object.assign(Page, { get });
}
