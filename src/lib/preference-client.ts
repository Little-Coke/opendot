import { persistAppearance } from "./appearance";
import { isPreferences, type Preferences } from "./preference-profile";

let snapshot: Preferences | null = null;
let version = 0;
let pending: Promise<Preferences | null> | null = null;
const listeners = new Set<(prefs: Preferences) => void>();

export function resetPreferenceClient() {
  snapshot = null;
  version += 1;
  pending = null;
  listeners.clear();
}

export function subscribePreferences(listener: (prefs: Preferences) => void) {
  listeners.add(listener);
  if (snapshot) listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
}

function emit(prefs: Preferences) {
  snapshot = prefs;
  for (const listener of listeners) listener(prefs);
}

export function applySavedPreferences(prefs: Preferences) {
  version += 1;
  persistAppearance(prefs);
  emit(prefs);
}

export function loadPreferences() {
  if (snapshot) return Promise.resolve(snapshot);
  if (pending) return pending;
  const started = version;
  const request = fetch("/api/preferences", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) return null;
      const body: unknown = await response.json();
      if (!isPreferences(body)) return null;
      if (started !== version) return snapshot;
      persistAppearance(body);
      emit(body);
      return body;
    })
    .catch(() => null);
  pending = request.finally(() => {
    pending = null;
  });
  return pending;
}
