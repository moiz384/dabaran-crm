/**
 * Turns a photo the user picked into a small square JPEG before upload:
 * centre-cropped to a square, scaled to 256×256, ~20–40 KB. Keeps uploads fast and well
 * under the API limit (AVATAR_MAX_BYTES), and strips camera metadata such as GPS location.
 */
const OUTPUT_SIZE = 256;
const MAX_INPUT_BYTES = 20 * 1024 * 1024; // refuse to decode absurdly large files

export async function prepareAvatar(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file (JPG, PNG or WebP)');
  if (file.size > MAX_INPUT_BYTES) throw new Error('That image is too large (max 20 MB)');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file); // applies the photo's EXIF rotation
  } catch {
    throw new Error("That image couldn't be read. Try a JPG or PNG.");
  }

  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_SIZE;
  canvas.height = OUTPUT_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser cannot process images');
  ctx.fillStyle = '#fff'; // transparent PNGs get a white background in JPEG
  ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    OUTPUT_SIZE,
    OUTPUT_SIZE,
  );
  bitmap.close();

  const blob = await new Promise<Blob | null>(resolve =>
    canvas.toBlob(resolve, 'image/jpeg', 0.86),
  );
  if (!blob) throw new Error('Could not prepare the image');
  return blob;
}
