/** Largest bill photo we keep, as a data URL. Shared trip documents are capped at 256 KiB. */
export const MAX_RECEIPT_CHARS = 200_000;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read that image."));
    image.src = src;
  });
}

function encode(img: HTMLImageElement, maxSide: number, quality: number) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process that image.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

/** Re-encode until the bill photo is small enough to share, while staying readable. */
async function fit(img: HTMLImageElement, maxChars: number) {
  const attempts: [number, number][] = [[1600, 0.8], [1400, 0.72], [1280, 0.65], [1100, 0.6], [960, 0.55], [800, 0.5], [640, 0.45]];
  let result = "";
  for (const [side, quality] of attempts) {
    result = encode(img, side, quality);
    if (result.length <= maxChars) return result;
  }
  return result;
}

/** Shrinks a photo so a bill stays readable but small enough to store and share. */
export async function compressImage(file: File, maxChars = MAX_RECEIPT_CHARS): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    return await fit(await loadImage(url), maxChars);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** For photos saved before the size limit existed. */
export async function shrinkDataUrl(dataUrl: string, maxChars = MAX_RECEIPT_CHARS) {
  if (dataUrl.length <= maxChars) return dataUrl;
  return fit(await loadImage(dataUrl), maxChars);
}
