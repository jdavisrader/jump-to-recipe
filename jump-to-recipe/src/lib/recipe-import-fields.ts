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
