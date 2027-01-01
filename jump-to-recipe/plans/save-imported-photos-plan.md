# Save a copy of imported photos

## Context
Imported recipes link to the photo on the original site (#102). If that site moves, deletes or blocks the photo, the recipe loses it. Linked photos also load at full size, which slows recipe cards.

**Goal:** when someone imports a recipe, keep our own resized copy in Vercel Blob.

## How it will work
1. Preview doesn't change. It shows the original site's photo, and nothing is saved, so abandoned previews leave no files behind.
2. On **Import Recipe**, `POST /api/recipes` validates the recipe, then downloads, resizes and stores the photo.
3. `recipes.image_url` holds the Blob address instead of the original link.
4. If any photo step fails, the recipe still saves with the original link, as it does today.

No migration, no new column, no new dependency.

## Decisions

| Decision | Choice | Why |
|---|---|---|
| Where | `POST /api/recipes`, for any photo URL that isn't already ours | Runs only on a real save. Uploaded photos are already in Blob, so they are skipped. |
| Size | Fit within 1600×1600, never enlarged | The upload limit of 1200×800 would shrink the 1024×1536 casserole photo to 533×800, which is blurry at the top of a recipe. |
| Format | JPEG, quality 85 | Link-preview cards can't draw WebP. |
| Storage | Blob only. Without Blob configured, keep the link. | Local disk storage is being removed (cleanup plan 2e), and a local file path saved to a shared database would be broken for everyone else. |
| Time limit | 8 seconds for the download, then fall back to the link | An import should never hang on a photo. |

Measured on four real photos: download 157–251 ms, resize 9–22 ms, stored size 55–305 KB. The French silk pie photo drops from 757 KB to 95 KB. Blob upload time is not measured yet.

## Chunk 1: `feat: save a copy of imported recipe photos`
**Status:** built; end-to-end check on a Vercel preview still to do.

1. **`src/lib/safe-fetch.ts`**: split `readCappedText` so there is also a `readCappedBytes`. Both keep the 5 MB cap.
   - The current timeout stops once headers arrive, so the photo download needs its own limit that covers the body too.
2. **`src/lib/save-imported-photo.ts`** (new, about 60 lines): `saveImportedPhoto(imageUrl): Promise<string>`.
   - Returns the URL unchanged when it is empty, relative, already on our Blob store, or Blob isn't configured.
   - Downloads through `safeFetch`, which blocks private network addresses. This matters because the server would now fetch a URL taken from someone else's page.
   - Uses sharp to confirm the file really is an image, whatever the site claims. Applies rotation, resizes, and fills transparency with white.
   - Stores it with the existing `uploadToBlob` under `uploads/recipes/`.
   - On any failure, logs the host and reason, and returns the original URL.
3. **`src/app/api/recipes/route.ts`**: call it after validation and before the insert. If the insert fails, delete the stored copy.
4. **`src/app/recipes/[id]/...` and components**: no change. Blob is already on the image host list, so Next.js resizes these photos for cards.
5. **Tests**: saved copy, skipped URLs, and fallback for a 404, a timeout, a non-image, an oversized file and a blocked address; the route saves the Blob URL, and cleans up when the insert fails.
6. **`CLAUDE.md`**: update the File storage section.

## Chunk 2 (optional): `chore: copy photos for recipes already imported`
A one-off script, `scripts/copy-linked-photos.ts`, for recipes that still link to another site.
- Dry run by default: lists each recipe and whether its photo still loads. `--apply` copies the photos and updates `image_url`.
- Safe to re-run, since copied recipes are skipped.
- You run it, as with the Neon migrations. It needs the production `DATABASE_URL` and a Blob token.

To see how many recipes this affects, run this read-only query in Neon:

```sql
SELECT split_part(image_url, '/', 3) AS host, count(*)
FROM recipes
WHERE image_url LIKE 'http%'
  AND image_url NOT LIKE '%.blob.vercel-storage.com/%'
GROUP BY 1
ORDER BY 2 DESC;
```

## How we'll test it
- Unit tests and type-check, locally and in CI.
- End to end on a Vercel preview: import the Tater Tot casserole, then check that the saved photo's address is on Blob and that the recipe and its card look right.
- Previews share the production database and Blob store, so delete that test recipe afterwards. Its photo file stays in Blob.

## Risks
- **Sites may refuse Vercel's servers.** Then the recipe keeps the link, same as today. The log line shows how often that happens.
- **Unused files.** Deleting a recipe or replacing its photo leaves the old file in Blob. Uploaded photos already behave this way.
- **Copyright.** We would host copies of other people's photos, and Blob files are public to anyone with the address. Imports are private by default and keep the source link, but a recipe made public would show our copy.

## Not included
- Photos for recipes imported without one. Those need a re-import.
- The 1200×800 limit on uploaded photos, which makes tall uploads blurry in the same way. Worth a small separate fix.
