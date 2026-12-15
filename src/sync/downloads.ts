import { claudeUse, type Downloads } from "./claude";
import { isNativeApp, shareFileNative } from "../native";

let cached: Promise<Downloads | null> | undefined;
export const getDownloads = () => (cached ??= claudeUse<Downloads>("downloads"));

/** Saves a generated file. Inside Claude it goes through the downloads permission; elsewhere a normal browser download. */
export async function saveFile(filename: string, data: string | Blob, text?: { title?: string; body?: string }): Promise<{ ok: boolean; message: string }> {
  if (isNativeApp()) {
    try { return await shareFileNative(filename, data, text); } catch (error) { console.error(error); return { ok: false, message: "That file couldn't be shared." }; }
  }
  const downloads = await getDownloads();
  if (downloads) {
    try {
      await downloads.save({ filename, data });
      return { ok: true, message: `Saved ${filename}.` };
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === "declined") return { ok: false, message: "Download cancelled." };
      if (code === "rate_limited") return { ok: false, message: "A download is already waiting for you to confirm." };
      if (code === "host_unavailable") return { ok: false, message: "This app can't save files here. Open it in a browser or on a computer." };
      return { ok: false, message: "That file couldn't be saved here." };
    }
  }
  if ((window as unknown as { claude?: unknown }).claude) return { ok: false, message: "Downloads aren't available in this view." };
  const url = URL.createObjectURL(typeof data === "string" ? new Blob([data]) : data);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return { ok: true, message: `Saved ${filename}.` };
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
    return ok;
  }
}
