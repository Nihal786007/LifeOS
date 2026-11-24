import { MAX_PHOTO_BYTES } from "./appearancePreferences.ts";

export const MAX_WALLPAPER_INPUT = 12 * 1024 * 1024;
export const MAX_WALLPAPER_PIXELS = 24_000_000;
const MAX_PREVIEW_SIDE = 2560;
const invalidImage = () => Error("Choose a supported JPEG, PNG or WebP image within the size limits.");

function jpegSize(view: DataView) {
  for (let offset = 2; offset + 4 < view.byteLength;) {
    if (view.getUint8(offset++) !== 0xff) break;
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset + 2 >= view.byteLength) break;
    const marker = view.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9) break;
    const length = view.getUint16(offset);
    if (length < 2 || length > view.byteLength - offset) break;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) {
      return { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
    }
    offset += length;
  }
}

export function wallpaperDimensions(bytes: ArrayBuffer, mime: string) {
  const view = new DataView(bytes);
  if (view.byteLength < 30 || view.byteLength > MAX_WALLPAPER_INPUT) throw invalidImage();
  let size: { width: number; height: number } | undefined;
  if (mime === "image/png" && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a &&
      view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452) {
    size = { width: view.getUint32(16), height: view.getUint32(20) };
  } else if (mime === "image/jpeg" && view.getUint16(0) === 0xffd8) {
    size = jpegSize(view);
  } else if (mime === "image/webp" && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250 &&
      view.getUint32(4, true) + 8 === view.byteLength) {
    const chunk = view.getUint32(12);
    if (chunk === 0x56503858 && !(view.getUint8(20) & 2)) {
      const integer = (start: number) => view.getUint8(start) + (view.getUint8(start + 1) << 8) + (view.getUint8(start + 2) << 16);
      size = { width: integer(24) + 1, height: integer(27) + 1 };
    } else if (chunk === 0x5650384c && view.getUint8(20) === 0x2f) {
      const packed = view.getUint32(21, true);
      size = { width: (packed & 0x3fff) + 1, height: ((packed >> 14) & 0x3fff) + 1 };
    } else if (chunk === 0x56503820 && view.getUint8(23) === 0x9d && view.getUint16(24) === 0x012a) {
      size = { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    }
  }
  if (!size || size.width < 1 || size.height < 1 || Math.max(size.width, size.height) > 8000 ||
      size.width * size.height > MAX_WALLPAPER_PIXELS) throw invalidImage();
  return size;
}

export async function optimizeWallpaper(file: Blob): Promise<Blob> {
  if (file.size > MAX_WALLPAPER_INPUT || file.size === 0) throw invalidImage();
  wallpaperDimensions(await file.arrayBuffer(), file.type);
  const image = await createImageBitmap(file);
  try {
    if (!image.width || !image.height || image.width * image.height > MAX_WALLPAPER_PIXELS) throw invalidImage();
    const ratio = Math.min(1, MAX_PREVIEW_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const context = canvas.getContext("2d");
    if (!context) throw invalidImage();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encode = (type: string, quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
    let result = await encode("image/webp", .88);
    if (!result || result.size > MAX_PHOTO_BYTES) {
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#101722";
      context.fillRect(0, 0, canvas.width, canvas.height);
      result = await encode("image/jpeg", .8);
    }
    if (!result || result.size === 0 || result.size > MAX_PHOTO_BYTES) throw invalidImage();
    return result;
  } finally { image.close(); }
}
