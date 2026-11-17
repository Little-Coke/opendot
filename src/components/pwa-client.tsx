"use client";

import { useEffect, useState } from "react";
import { INSTALL_LABEL, OFFLINE_MESSAGE, OFFLINE_RETRY } from "@/lib/pwa";

type InstallPrompt = Event & { prompt: () => Promise<void> };

export function PwaClient() {
  const [offline, setOffline] = useState(false);
  const [install, setInstall] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    if (navigator.onLine === false) setOffline(true);
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstall(event as InstallPrompt);
    };
    const onInstalled = () => setInstall(null);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function retry() {
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok || !body?.ok) throw new Error("offline");
      window.location.reload();
    } catch {
      setOffline(true);
    }
  }

  return (
    <>
      {offline ? (
        <div className="offline-banner" role="alert">
          <span>{OFFLINE_MESSAGE}</span>
          <button className="secondary-button" type="button" onClick={() => void retry()}>
            {OFFLINE_RETRY}
          </button>
        </div>
      ) : null}
      {install ? (
        <button
          className="secondary-button install-prompt"
          type="button"
          onClick={() => {
            void install.prompt().finally(() => setInstall(null));
          }}
        >
          {INSTALL_LABEL}
        </button>
      ) : null}
    </>
  );
}
