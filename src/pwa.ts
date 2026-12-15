/** Installable app support. Only when TravelTab runs as its own website: not inside another page, and not in the Android app. */
import { Capacitor } from "@capacitor/core";

const standaloneSite = () => {
  try {
    if (Capacitor.isNativePlatform()) return false;
    return window.self === window.top && "serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost");
  } catch {
    return false;
  }
};

export function registerServiceWorker() {
  if (!standaloneSite()) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("Offline support unavailable", error));
  });
}

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPrompt;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener("appinstalled", () => { deferred = null; listeners.forEach((fn) => fn()); });
}

export const installInfo = () => ({
  canPrompt: Boolean(deferred),
  installed: typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true),
  isIOS: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
  ownSite: standaloneSite(),
});
export const onInstallChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export async function promptInstall() {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  listeners.forEach((fn) => fn());
  return outcome === "accepted";
}
