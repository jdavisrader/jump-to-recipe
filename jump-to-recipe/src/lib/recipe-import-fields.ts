/**
 * Servings from schema.org `recipeYield`, which sites send as text
 * ("4 servings"), a number, or a list (["8", "8 servings"]).
 */
export function parseServings(recipeYield: unknown): number | null {
  const values = Array.isArray(recipeYield) ? recipeYield : [recipeYield];

  for (const value of values) {
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const servings = parseInt(String(value).match(/\d+/)?.[0] ?? '', 10);
    if (servings > 0) return servings;
  }

  return null;
}

/** Pixel area from a WordPress-style thumbnail name ("pie-225x225.jpg"), or Infinity for an original */
function getImageArea(url: string): number {
  const size = url.match(/-(\d+)x(\d+)\.\w+(?:[?#]|$)/);
  return size ? Number(size[1]) * Number(size[2]) : Infinity;
}

/**
 * Best photo from schema.org `image`: a URL, an ImageObject, or a list of
 * either. Many sites list small thumbnails before the original, so this takes
 * the first original, or the largest thumbnail when there isn't one.
 */
export function pickRecipeImage(image: unknown): string {
  const urls = (Array.isArray(image) ? image : [image])
    .map((item) => (typeof item === 'string' ? item : item?.url))
    .filter((url): url is string => typeof url === 'string' && url.trim() !== '');

  return urls.reduce(
    (best, url) => (!best || getImageArea(url) > getImageArea(best) ? url : best),
    ''
  );
}

/**
 * Absolute https URL for an imported photo, or '' if there isn't a usable one.
 * Relative paths are resolved against the recipe page.
 */
export function resolveImportedImageUrl(imageUrl: string, pageUrl: string): string {
  if (!imageUrl.trim()) return '';

  try {
    const url = new URL(imageUrl.trim(), pageUrl);
    // Our site is https, so browsers would block or upgrade http photos anyway
    if (url.protocol === 'http:') url.protocol = 'https:';
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}
