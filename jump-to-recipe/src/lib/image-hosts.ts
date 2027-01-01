/**
 * Hosts whose photos Next.js may resize. Also used by next.config.ts.
 * `*.` matches one subdomain level, as it does in `images.remotePatterns`.
 */
export const OPTIMIZED_IMAGE_HOSTS = [
  'images.unsplash.com',
  // Recipe websites
  'joyfoodsunshine.com',
  'www.allrecipes.com',
  'food.fnr.sndimg.com',
  'www.foodnetwork.com',
  'www.kingarthurbaking.com',
  'www.seriouseats.com',
  'www.bbcgoodfood.com',
  'images.immediate.co.uk',
  'www.tasteofhome.com',
  'www.delish.com',
  'hips.hearstapps.com',
  'www.recipetineats.com',
  'www.simplyrecipes.com',
  'www.bonappetit.com',
  'assets.bonappetit.com',
  'raderfamilyfarms.com',
  // Common CDNs
  '*.wp.com',
  '*.amazonaws.com',
  '*.cloudfront.net',
  // Vercel Blob (uploaded photos, covers, avatars)
  '*.public.blob.vercel-storage.com',
];

function matchesHost(hostname: string, pattern: string): boolean {
  if (!pattern.startsWith('*.')) return hostname === pattern;
  const [, ...parentDomain] = hostname.split('.');
  return parentDomain.join('.') === pattern.slice(2);
}

/**
 * True when `next/image` must load the photo directly (`unoptimized`).
 * It throws for hosts missing from the list above, and imported recipes can
 * link to a photo on any site. Opening the list to every host instead would
 * let anyone resize images through our server.
 */
export function mustLoadImageDirectly(src: string): boolean {
  if (!/^https?:\/\//i.test(src)) return false; // our own /uploads and /public files
  try {
    const { protocol, hostname } = new URL(src);
    return (
      protocol !== 'https:' ||
      !OPTIMIZED_IMAGE_HOSTS.some((pattern) => matchesHost(hostname, pattern))
    );
  } catch {
    return true;
  }
}
