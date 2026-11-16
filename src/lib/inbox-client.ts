import { readInboxCount } from "./inbox";

let count = 0;
let version = 0;
const listeners = new Set<(count: number) => void>();

export function resetInboxClient() {
  count = 0;
  version += 1;
  listeners.clear();
}

export function subscribeInbox(listener: (count: number) => void) {
  listeners.add(listener);
  listener(count);
  return () => {
    listeners.delete(listener);
  };
}

function publish(next: number) {
  count = next;
  for (const listener of listeners) listener(count);
}

export function refreshInboxCount() {
  const started = ++version;
  return fetch("/api/inbox", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) return count;
      const next = readInboxCount(await response.json());
      if (next === null || started !== version) return count;
      publish(next);
      return count;
    })
    .catch(() => count);
}
