import { Camera, ImagePlus } from "lucide-react";
import { useRef, useState } from "react";
import { compressImage } from "../utils/image";

/** Two hidden file inputs: one asks the phone for its rear camera, the other opens the gallery. */
export function useReceiptInputs(onPick: (dataUrl: string) => void, onError: (message: string) => void) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function handle(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return onError("Please choose a photo of the bill.");
    setBusy(true);
    try {
      onPick(await compressImage(file));
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not read that photo.");
    } finally {
      setBusy(false);
    }
  }

  const inputs = (
    <>
      <input ref={cameraRef} className="sr-only" type="file" accept="image/*" capture="environment" onChange={handle} />
      <input ref={galleryRef} className="sr-only" type="file" accept="image/*" onChange={handle} />
    </>
  );
  return { inputs, busy, openCamera: () => cameraRef.current?.click(), openGallery: () => galleryRef.current?.click() };
}

export function ReceiptButtons({ onPick, onError, compact }: { onPick: (dataUrl: string) => void; onError: (message: string) => void; compact?: boolean }) {
  const { inputs, busy, openCamera, openGallery } = useReceiptInputs(onPick, onError);
  return (
    <div className={`receipt-buttons ${compact ? "compact" : ""}`}>
      <button type="button" className="button secondary small" onClick={openCamera} disabled={busy}><Camera size={15} /> Camera</button>
      <button type="button" className="button secondary small" onClick={openGallery} disabled={busy}><ImagePlus size={15} /> Gallery</button>
      {inputs}
    </div>
  );
}
