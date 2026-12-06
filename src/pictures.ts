import type { Picture } from "./backend";

/** The most that one image may weigh. The same as in the backend, which checks again. */
export const MAX_BYTES = 5 * 1024 * 1024;
/** The most images that one message may have. */
export const MAX_IMAGES = 8;
/** The kinds of image that agents take. */
export const KINDS = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Why `files` cannot join the `attached` images of a message, as the code of an error. `null` if they can. */
export function refusal(files: { type: string; size: number }[], attached: number) {
  if (files.some(({ type }) => !KINDS.includes(type))) return "imageType";
  if (files.some(({ size }) => size > MAX_BYTES)) return "imageTooLarge";
  if (attached + files.length > MAX_IMAGES) return "tooManyImages";
  return null;
}

/** An image file as it goes to Touge. */
export async function toPicture(file: Blob): Promise<Picture> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  // In pieces: a call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { mime: file.type, data: btoa(text) };
}

/** An image that came from Touge, as something that the page can show. */
export function toBlob({ mime, data }: Picture): Blob {
  const text = atob(data);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
