/** Android app glue (Capacitor). Everything here is a no-op in the browser. */
import { Capacitor } from "@capacitor/core";

export const isNativeApp = () => Capacitor.isNativePlatform();

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Writes the file to the app's cache and opens Android's share sheet (Gmail, WhatsApp, Drive, Files…). */
export async function shareFileNative(filename: string, data: string | Blob, text?: { title?: string; body?: string }) {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
  const blob = typeof data === "string" ? new Blob([data], { type: "text/plain" }) : data;
  const written = await Filesystem.writeFile({ path: filename, data: await toBase64(blob), directory: Directory.Cache });
  try {
    await Share.share({ title: text?.title ?? filename, text: text?.body, files: [written.uri], dialogTitle: `Share ${filename}` });
    return { ok: true, message: "Shared." };
  } catch (error) {
    const message = String((error as { message?: string })?.message ?? error);
    if (/cancel/i.test(message)) return { ok: false, message: "Sharing cancelled." };
    throw error;
  }
}

/** Android back button: close a lock step or dialog, then go back to Entries, then leave the app. */
export async function setupNativeShell(options: { onBack: () => boolean }) {
  if (!isNativeApp()) return;
  const [{ App }, { StatusBar, Style }] = await Promise.all([import("@capacitor/app"), import("@capacitor/status-bar")]);
  App.addListener("backButton", () => {
    const event = new Event("traveltab:back", { cancelable: true });
    window.dispatchEvent(event);
    if (event.defaultPrevented) return;
    if (options.onBack()) return;
    void App.minimizeApp();
  });
  const applyTheme = () => {
    const dark = document.documentElement.dataset.theme === "dark";
    void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
    void StatusBar.setBackgroundColor({ color: dark ? "#17161b" : "#f4f3f8" }).catch(() => {});
  };
  applyTheme();
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}

/** Close the Android app completely (used by Log out). Returns false outside the app. */
export async function exitNativeApp() {
  if (!isNativeApp()) return false;
  const { App } = await import("@capacitor/app");
  await App.exitApp();
  return true;
}

/** A light vibration on key actions in the Android app (no-op elsewhere). */
export async function haptic(kind: "light" | "medium" | "success" = "light") {
  if (!isNativeApp()) return;
  try {
    const { Haptics, ImpactStyle, NotificationType } = await import("@capacitor/haptics");
    if (kind === "success") await Haptics.notification({ type: NotificationType.Success });
    else await Haptics.impact({ style: kind === "medium" ? ImpactStyle.Medium : ImpactStyle.Light });
  } catch { /* not available */ }
}
