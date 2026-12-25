/** Longer than this, nobody sees the difference behind a page. */
const LONGEST_SIDE = 2560;
/** Everybody who opens the panel loads its background, so it may weigh about this much. */
const HEAVIEST_BYTES = 400_000;

/** The size at which a picture fits, in its own shape. It is never made larger. */
export function sizeWithin(width: number, height: number, longestSide: number): { width: number; height: number } {
  const scale = Math.min(1, longestSide / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Tries one quality after another, best first, until the picture is light enough. */
export function firstUnder(heaviest: number, draw: (quality: number) => string): string {
  let picture = "";
  for (const quality of [0.86, 0.74, 0.62, 0.48, 0.34]) {
    picture = draw(quality);
    if (picture.length <= heaviest) break;
  }
  return picture;
}

const asAddress = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

/** A picture from a file as a data address, made small enough to lie behind every page. */
export async function lightPicture(file: File): Promise<string> {
  const image = new Image();
  image.src = await asAddress(file);
  await image.decode();
  if (file.size <= HEAVIEST_BYTES) return image.src;
  const canvas = document.createElement("canvas");
  Object.assign(canvas, sizeWithin(image.naturalWidth, image.naturalHeight, LONGEST_SIDE));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  // A browser that cannot write WebP answers with a heavy PNG instead.
  const type = canvas.toDataURL("image/webp").startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
  return firstUnder(HEAVIEST_BYTES * 4 / 3, (quality) => canvas.toDataURL(type, quality));
}
