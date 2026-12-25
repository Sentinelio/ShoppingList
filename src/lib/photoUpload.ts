import { pb, IS_DEMO, toError } from "./pocketbase";
import { t } from "../data/i18n";

// Item photos live in the `item_photos` collection (replaces the
// `item-photos` storage bucket); items.photo keeps the public file URL.
export async function uploadItemPhoto(file: File): Promise<string | null> {
  if (IS_DEMO) return null;

  const form = new FormData();
  form.append("file", await shrinkPhoto(file));
  form.append("uploaded_by", pb.authStore.record?.id ?? "");

  try {
    const rec = await pb.collection("item_photos").create(form);
    return pb.files.getURL(rec, rec.file as string);
  } catch (error) {
    console.error("[uploadItemPhoto]", error);
    throw error;
  }
}

interface Picture { source: CanvasImageSource; width: number; height: number; close: () => void }

// createImageBitmap is missing in older browsers and refuses some files an
// <img> can show (SVG; HEIC on iPhone): that's the second try.
async function openPicture(file: File): Promise<Picture> {
  try {
    const bmp = await createImageBitmap(file);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file);
    const close = () => URL.revokeObjectURL(url);
    try {
      const img = new Image();
      await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
      // An SVG without a size of its own.
      return { source: img, width: img.naturalWidth || 1000, height: img.naturalHeight || 1000, close };
    } catch {
      close();
      throw new Error("photo_unreadable");
    }
  }
}

// A phone photo is 3–15 MB; a product picture needs far less. Every photo is
// redrawn at most `maxSide` px on its long side and saved as WebP (JPEG where
// the browser can't write WebP), which also drops its metadata (the place
// where it was taken). Over `maxBytes`, quality goes down first and then the
// size, so the result always fits. Measured on real photos: 47 KB on average,
// with no visible loss.
const QUALITIES = [0.75, 0.68, 0.6, 0.52];
const SCALES = [1, 0.875, 0.75, 0.625, 0.5, 0.35];
export async function shrinkPhoto(file: File, maxSide = 1280, maxBytes = 100 * 1024): Promise<File> {
  const bmp = await openPicture(file);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("photo_unreadable");
    const toBlob = (type: string, q: number) => new Promise<Blob | null>(ok => canvas.toBlob(ok, type, q));
    const base = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    let type = "image/webp";
    for (const s of SCALES) {
      canvas.width = Math.max(1, Math.round(bmp.width * base * s));
      canvas.height = Math.max(1, Math.round(bmp.height * base * s));
      // JPEG has no transparency: white behind cut-out product pictures.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bmp.source, 0, 0, canvas.width, canvas.height);
      for (const q of QUALITIES) {
        let blob = await toBlob(type, q);
        if (blob?.type !== type) { type = "image/jpeg"; blob = await toBlob(type, q); }
        if (!blob) throw new Error("photo_unreadable");
        if (blob.size <= maxBytes) {
          return new File([blob], `${file.name.replace(/\.[^.]*$/, "") || "photo"}.${type === "image/webp" ? "webp" : "jpg"}`, { type });
        }
      }
    }
    throw new Error("photo_too_big");
  } finally {
    bmp.close();
  }
}

/** A photo given as a link: the server fetches it (a web page may not read
 *  another site's pictures) and it's uploaded like any other, so it doesn't
 *  change or disappear with that site. */
export async function uploadPhotoLink(url: string): Promise<string | null> {
  if (IS_DEMO) return url;
  const res = await fetch(pb.buildURL("/api/babelcart/photo-link"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? `HTTP ${res.status}`);
  return uploadItemPhoto(new File([await res.blob()], "link"));
}

/** Small version of a photo of ours, for lists (links stay as they are). */
export const photoThumb = (url: string) => (url.includes("/api/files/") ? `${url}?thumb=100x100` : url);

const ERRORS: Record<string, Parameters<typeof t>[1]> = {
  photo_not_allowed: "photoNotAllowed", photo_last_warning: "photoLastWarning", photo_too_big: "photoTooBig", photo_unreadable: "photoUnreadable",
  photo_uploads_off: "photoUploadsOff", photo_daily_limit: "photoDailyLimit", photo_link_unchecked: "photoLinkUnchecked",
};
/** Why a photo wasn't added, in the user's language. */
export function photoErrorText(err: unknown, lang: string): string {
  const code = toError(err).message.toLowerCase().match(/photo_[a-z_]+/)?.[0] ?? "";
  return t(lang, ERRORS[code] ?? "photoFailed");
}
