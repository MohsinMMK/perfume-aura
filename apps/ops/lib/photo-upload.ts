/** Upload limits shared by the browser and the server. Safe to import in client components. */

/** Under Next.js's 1 MB limit for one server action, with room for the other fields. */
export const MAX_UPLOAD_BYTES = 900 * 1024;
export const MAX_UPLOAD_SIDE = 1600;
export const UPLOADED_PHOTO_PREFIX = "/images/uploads/";

const QUALITIES = [0.86, 0.74, 0.6];
const SIDES = [MAX_UPLOAD_SIDE, 1200, 900];

/**
 * Redraws a photo from this device small enough to upload, as WebP, or as JPEG
 * in a browser that cannot write WebP. Redrawing also drops the location and
 * camera details phones store in a photo. Null when the browser cannot open it.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) return null;
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return null;
    for (const side of SIDES) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      // JPEG has no transparency; without this a cut-out photo turns black.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of QUALITIES) {
        const photo = await toBlob(canvas, "image/webp", quality) ?? await toBlob(canvas, "image/jpeg", quality);
        if (photo && photo.size <= MAX_UPLOAD_BYTES) return photo;
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}

/** Browsers answer with PNG when they cannot write the asked type. */
function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob?.type === type ? blob : null), type, quality));
}
