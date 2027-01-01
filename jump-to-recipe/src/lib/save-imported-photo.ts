import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { USE_BLOB, deleteFromBlob, isBlobUrl, uploadToBlob } from './blob-storage';
import { readCappedBytes, safeFetch } from './safe-fetch';

const DOWNLOAD_TIMEOUT_MS = 8_000;
const MAX_DIMENSION_PX = 1600;
const MAX_INPUT_PIXELS = 50_000_000;
const JPEG_QUALITY = 85;
// As sharp names them; "heif" covers AVIF. SVG is left out on purpose.
const PHOTO_FORMATS = ['jpeg', 'png', 'webp', 'gif', 'heif'];

async function downloadPhoto(url: string): Promise<Buffer> {
  // Covers redirects and the whole download, not just the first response
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new Error('Download timed out')),
    DOWNLOAD_TIMEOUT_MS
  );

  try {
    const response = await safeFetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; JumpToRecipe/1.0; +https://jumptorecipe.com)',
        Accept: 'image/*',
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await readCappedBytes(response);
  } finally {
    clearTimeout(timeout);
  }
}

/** JPEG because link-preview cards can't draw WebP */
async function toStoredJpeg(original: Buffer): Promise<Buffer> {
  const image = sharp(original, { limitInputPixels: MAX_INPUT_PIXELS });
  const { format } = await image.metadata();
  if (!PHOTO_FORMATS.includes(format ?? '')) throw new Error(`Unsupported format: ${format}`);

  return image
    .rotate() // apply the camera's orientation before its metadata is dropped
    .resize(MAX_DIMENSION_PX, MAX_DIMENSION_PX, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: JPEG_QUALITY })
    .toBuffer();
}

/**
 * Stores our own copy of a photo that lives on another site and returns its
 * address. Returns the URL unchanged when there is nothing to copy, when Blob
 * isn't configured (local dev), or when any step fails, so a photo problem
 * never stops a recipe from saving.
 */
export async function saveImportedPhoto(imageUrl: string): Promise<string> {
  if (!USE_BLOB || !/^https?:\/\//i.test(imageUrl) || isBlobUrl(imageUrl)) return imageUrl;

  try {
    const photo = await toStoredJpeg(await downloadPhoto(imageUrl));
    return await uploadToBlob(photo, `import_${randomUUID()}.jpg`, 'recipes', 'image/jpeg');
  } catch (error) {
    // Host only: the full URL can carry access tokens
    const host = URL.canParse(imageUrl) ? new URL(imageUrl).hostname : 'invalid URL';
    console.warn(`Kept the photo link for ${host}:`, error instanceof Error ? error.message : error);
    return imageUrl;
  }
}

/** Removes a copy made by saveImportedPhoto when its recipe couldn't be saved */
export async function discardImportedPhoto(savedUrl: string): Promise<void> {
  try {
    await deleteFromBlob(savedUrl);
  } catch (error) {
    console.warn('Could not remove an unused photo copy:', error);
  }
}
