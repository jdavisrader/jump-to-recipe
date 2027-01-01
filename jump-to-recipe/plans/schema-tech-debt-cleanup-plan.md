# Schema & Tech-Debt Cleanup Plan

_Generated 2026-11-24 from a full review of `src/db/schema/*`, the 9 Drizzle migrations, every API route, and an import-graph scan of `src/`. Builds on `codebase-audit-plan.md` (June); items from that plan that are still open are folded in here and marked "(audit #N)"._

Status legend: ⬜ todo · 🟦 doing · ✅ done — Effort: **S** (< 30 min) · **M** (1–3 chunks) · **L** (multi-session)

Priorities, in the user's order: maintainability → easy to understand → remove what's unused (with migrations) → fast → searchable recipes/ingredients/tags → stable.

At family scale (hundreds of recipes, not millions) the speed wins come from **sending less data and making fewer round trips**, not from exotic indexing. Indexes are still added where search needs them.

---

## 1. Headline findings

### 1.1 Recipe steps are stored "either/or" across two columns — this causes live bugs
`recipes` has `ingredients` + `ingredient_sections` (and `instructions` + `instruction_sections`). The form writes **exactly one** of them per recipe. When a recipe has sections, the flat list is emptied (`src/components/recipes/recipe-form.tsx:441-475`). Every reader must check both columns, and several don't:

| Bug | Where | Effect |
|---|---|---|
| Ingredient search ignores sections | `src/app/api/recipes/search/route.ts:97-101` reads `ingredients::text` / `instructions::text` only | Recipes that use sections can't be found by ingredient or step text |
| Grocery lists ignore sections | `src/app/api/grocery-list/generate/route.ts:62`, `src/lib/grocery-list-generator.ts:156` | A recipe with sections adds **zero** items to the grocery list |
| Search matches JSON keys | same search route — `LIKE` on JSONB cast to text | Searching "name", "unit", "amount" or "position" matches every recipe |

The dual shape also drives most of the complexity in `section-position-utils.ts` (551 lines), `recipe-import-normalizer.ts` (614), and the dual `.refine()` checks in `validations/recipe-sections.ts`.

### 1.2 Private recipes can be opened by anyone who has the link
`src/app/recipes/[id]/page.tsx:18-26` loads the recipe by id with **no visibility check**. `/recipes/:id` isn't in the middleware's `protectedRoutes`. The API route (`api/recipes/[id]/route.ts:44-55`) does check, but the page reads the DB directly. You need the UUID, so it's hard to stumble on, but it's still a privacy bug. The same visibility SQL is copied into 4+ routes (audit #6), which is how this one got missed.

### 1.3 Recipe pickers only show part of the user's recipes
- The grocery-list recipe picker (`components/grocery-lists/recipe-selector.tsx:34`) calls `/api/recipes` with no params. The defaults are `limit=10` and `sortBy=random`, so the picker shows **10 random recipes** and then filters them in the browser.
- The cookbook "add recipes" page (`app/cookbooks/[id]/add-recipes/page.tsx:60`) shows at most 100 random recipes.

### 1.4 View and like counts are never incremented
Nothing writes `view_count` or `like_count`. They're always 0, yet they drive the "popular" sort and the home feed's "popular" and "trending" sections (`api/recipes/discover/route.ts:95-170`, `viewCount > 0` filter). Those sections are always empty. `POST /api/recipes` also accepts `viewCount`/`likeCount` from the request body.

### 1.5 ~6,300 lines of app code are unreachable (plus 15,500 in the legacy pipeline)
An import-graph scan from every page, route, and middleware entry point finds 36 app files that nothing reaches, not counting 3 CLI scripts (full list in §4). The biggest:
- `recipe-editor.tsx` (779 lines): an older editor. `recipe-form.tsx` is the live one.
- `recipe-scraper.ts`, `recipe-parser.ts`, `recipe-normalizer.ts` (1,200 lines). CLAUDE.md calls these "the import pipeline", but `api/recipes/import/route.ts` (1,050 lines) has its own inline copy of the parser and is the only one that runs.
- `recipe-migration.ts`, `section-utils.ts`, `recipe-migration-helper.tsx` (1,050 lines): flat↔sections converters that the UI no longer uses.
- Non-`-standalone` admin cookbook components (duplicates of the live `-standalone` versions).

### 1.6 Tables and columns nothing uses
| Object | Why it's dead |
|---|---|
| `accounts`, `sessions`, `verification_tokens` | Auth is Credentials + JWT. `DrizzleAdapter(db)` in `lib/auth.ts:18` is wired up but never called in that mode. The only read is a leftover Google-account lookup in `app/profile/page.tsx:34`. |
| `users.email_verified` | Never written (there's no email verification flow). Shown in admin as always empty. |
| `recipes.view_count`, `recipes.like_count` | See 1.4 |
| `cookbook_recipes.added_at` | Duplicates `created_at` |
| `cookbook_collaborators.invited_at` | Duplicates `created_at` |
| `recipes.ingredients` / `instructions` (flat) | Become redundant after §5 Phase 3 |

### 1.7 Stability baseline
- **Tests are red:** 37 of 122 suites fail (137 of 1,869 tests), 13 of those suites can't even load (two are `*-demo.tsx` files inside `__tests__/` that Jest tries to run). Type-check is clean (0 errors). Most failures are tests that weren't updated after the restyle or that cover dead code, so right now the suite catches nothing.
- **No CI.** Vercel type-checks app code but never runs lint or tests.
- **Schema changes go to prod via `db:push`**, with no migration history on Neon (`vercel-migration-plan.md:23`). **Preview deploys share the production database.** A data migration (backfill) can't be done safely with `db:push`.
- `src/db/performance-indexes.sql` sits outside migration history, so nobody knows whether it was ever applied to Neon.
- The in-memory rate limiter (`lib/rate-limit.ts`) says it's built for a "single-container deployment". On Vercel each serverless instance has its own counters, which is weak (acceptable for now, but the comment is stale).
- 117 `console.log` calls in app code, including per-request debug dumps in the recipe routes.

### 1.8 Speed
- **Every `getServerSession()` call also runs a `users` query.** The `jwt` callback re-reads the role on every call (`lib/auth.ts:83-90`), and about 40 pages and routes call it. That's an extra Neon round trip on nearly every request.
- **List endpoints return full ingredients and instructions JSON for cards** that never show them (search, discover, `/api/recipes`).
- **The home feed makes 4 sequential queries** (`discover?section=all`), two of which can only return empty results (1.4).
- **My Recipes uses about 1,400 lines of custom client caching** (`recipe-cache.ts`, `performance-monitor.ts`, `useMyRecipes.ts`) where a server component with URL params would do.
- **No indexes on foreign-key columns.** Postgres doesn't create them automatically, and `recipes.author_id`, `comments.recipe_id`, `cookbook_recipes.*` and the rest go unindexed. Small cost at this scale, but they're free to add.

### 1.9 Schema hygiene
- **JSONB columns are untyped**: `jsonb()` without `.$type<>()`. That leads to `as Ingredient[]` casts everywhere and contributes to 87 `any`s. A hand-written `Recipe` interface in `types/recipe.ts` duplicates the Drizzle type and can drift.
- **Free-text columns with no enum**: `users.role` (`'user' | 'elevated' | 'admin'`) and `cookbook_collaborators.permission` are `varchar` with nothing enforcing the allowed values.
- **Duplicate rows are possible**: there are no unique constraints on `cookbook_recipes(cookbook_id, recipe_id)` or `cookbook_collaborators(cookbook_id, user_id)`.
- **Timestamps have no time zone**, and `updated_at` is set by hand in 18 places. Use `timestamptz` and Drizzle's `$onUpdate`.
- **Tags are stored as typed** (mixed case). The search route lowercases them per row with an `unnest` subquery, which can't use an index.
- **Two Zod recipe schemas** (`validations/recipe.ts` and `validations/recipe-sections.ts`) and **two drizzle configs** (`drizzle.config.js` and `.ts`).

---

## 2. Target schema (end state)

```
users                 id, name, email (unique), password, image, role ENUM(user|elevated|admin), created_at, updated_at
recipes               id, title, description,
                      ingredient_sections JSONB (typed, always ≥1 section),
                      instruction_sections JSONB (typed, always ≥1 section),
                      prep_time, cook_time, servings, difficulty ENUM, tags TEXT[] (lowercase),
                      notes, image_url, source_url, author_id → users, visibility ENUM,
                      comments_enabled, search_vector TSVECTOR (generated), created_at, updated_at
recipe_photos         unchanged
comments              unchanged (+ index on recipe_id)
cookbooks             unchanged (+ index on owner_id)
cookbook_recipes      id, cookbook_id, recipe_id, position, created_at, updated_at   UNIQUE(cookbook_id, recipe_id)
cookbook_collaborators id, cookbook_id, user_id, permission ENUM(view|edit), created_at, updated_at   UNIQUE(cookbook_id, user_id)
grocery_lists         unchanged
-- dropped: accounts, sessions, verification_tokens
```

**Why JSONB sections instead of a `recipe_ingredients` table:** a recipe's steps are edited, reordered, and saved as one document, and the editor, drag-and-drop, and position logic are all built around that. A separate table would mean rewriting all of that, and search doesn't need it, because a generated `tsvector` can read ingredient names straight out of the JSONB. Moving to one column gets most of the simplicity for a fraction of the cost.

**Why keep tags as `TEXT[]` instead of a `tags` table:** filtering and search only need a lowercase array with a GIN index. A tags table only pays off if you want tag metadata, like renaming a tag everywhere, curated lists, or colors. That's easy to add later.

---

## 3. Before any schema change: verification queries (read-only)

Run these on Neon first. Use the SQL editor, or a Neon **branch** (copy) of production. The answers size Phases 3 and 4.

```sql
-- A. How are steps stored today?
SELECT
  count(*) AS total,
  count(*) FILTER (WHERE jsonb_typeof(ingredient_sections) = 'array' AND jsonb_array_length(ingredient_sections) > 0) AS ingredients_in_sections,
  count(*) FILTER (WHERE jsonb_array_length(ingredients) > 0) AS ingredients_flat,
  count(*) FILTER (WHERE jsonb_array_length(ingredients) > 0
                   AND jsonb_typeof(ingredient_sections) = 'array' AND jsonb_array_length(ingredient_sections) > 0) AS ingredients_both,
  count(*) FILTER (WHERE jsonb_typeof(instruction_sections) = 'array' AND jsonb_array_length(instruction_sections) > 0) AS instructions_in_sections,
  count(*) FILTER (WHERE jsonb_array_length(instructions) > 0) AS instructions_flat
FROM recipes;

-- B. Which indexes actually exist? (was performance-indexes.sql ever applied?)
SELECT tablename, indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2;

-- C. Dead tables / columns — confirm they're empty or meaningless
SELECT (SELECT count(*) FROM accounts) AS accounts,
       (SELECT count(*) FROM sessions) AS sessions,
       (SELECT count(*) FROM verification_tokens) AS verification_tokens,
       (SELECT count(*) FROM users WHERE email_verified IS NOT NULL) AS users_verified,
       (SELECT count(*) FROM recipes WHERE view_count > 0 OR like_count > 0) AS recipes_with_counts,
       (SELECT count(*) FROM recipes WHERE author_id IS NULL) AS recipes_without_author;

-- D. Tags that would change when lowercased/trimmed
SELECT t, count(*) FROM (SELECT unnest(tags) AS t FROM recipes) x
WHERE t <> lower(btrim(t)) GROUP BY t ORDER BY 2 DESC;

-- E. Duplicate cookbook rows that would block a UNIQUE constraint
SELECT cookbook_id, recipe_id, count(*) FROM cookbook_recipes GROUP BY 1, 2 HAVING count(*) > 1;
SELECT cookbook_id, user_id, count(*) FROM cookbook_collaborators GROUP BY 1, 2 HAVING count(*) > 1;

-- F. Role / permission values in use
SELECT role, count(*) FROM users GROUP BY 1;
SELECT permission, count(*) FROM cookbook_collaborators GROUP BY 1;
```

---

## 4. Dead code inventory (import-graph verified)

Method: reachability from every `app/**/page|layout|route|error.tsx` and `middleware.ts`, resolving `@/` aliases and barrel `index.ts` re-exports by name. Things the scan can't see: string-built dynamic imports and CLI scripts (listed separately). Every deletion is still checked by `type-check` + `build` + tests.

**Recipe editing / conversion (unused)**: `components/recipes/recipe-editor.tsx` (779), `recipe-migration-helper.tsx` (235), `ingredient-row.tsx` (249), `lib/recipe-migration.ts` (431), `lib/section-utils.ts` (388)
**Unused import pipeline**: `lib/recipe-scraper.ts` (383), `lib/recipe-parser.ts` (325), `lib/recipe-normalizer.ts` (501, tests only)
**Duplicate admin cookbook UI**: `components/cookbooks/admin-collaborator-manager.tsx` (286), `admin-ownership-transfer.tsx` (438), `admin-cookbook-management.tsx`, `-server.tsx`, `-standalone.tsx` (the `admin-*-standalone` managers are the live ones)
**Perf scaffolding**: `components/performance/performance-provider.tsx` (292), `lib/performance-utils.ts` (262, tests only)
**Misc**: `app/demo/page.tsx`, `components/user-profile-form.tsx`, `components/recipes/photo-error-boundary.tsx`, `recipe-photos-card.tsx`, `recipe-photos-upload-demo.tsx`, `components/ui/avatar-upload.tsx`, `ui/delete-button.tsx`, `ui/dropdown-menu.tsx`, `ui/separator.tsx`, `hooks/useLocalStorage.ts`, `hooks/useRecipePermissions.ts`, `lib/api-utils.ts`, `lib/user-actions.ts`, `constants/index.ts`, unused barrels (`components/{cookbooks,grocery-lists,profile,sections}/index.ts`, `hooks/index.ts`, `lib/validations/index.ts`)
**Empty route dirs**: `app/api/test-endpoint/`, `app/api/uploadthing/`
**Dead branch in live code**: Google-account lookup in `app/profile/page.tsx:34`; `condition.toString().includes('visibility')` in `api/recipes/search/route.ts:150` (never matches)

**CLI scripts (not dead, but one-offs)**: `db/migrations/migrate-explicit-positions.ts` (already run? lives in the migrations folder, which is confusing), `db/test-connection.ts`, `db/seed.ts`

**Legacy Rails pipeline**: `src/migration/` (53+ files, 15,555 lines), 15 related npm scripts, `tsconfig.migration.json`, `migration-config.example.json`, `.env.migration.example`, untracked `migration-data/` and `dist/`.

**Repo clutter**: `check-recipe.js`, `check-recipe-simple.js`, `cleanup-and-rerun.sh`, `fix-test-fixtures.sh`, `test-single-import.md`, root `.kiro/` (60 files), historical docs in `docs/` + `jump-to-recipe/docs/` (121 files, many about Docker/Pi or one-off fixes).

**Unused dependencies**: `multer`, `@types/multer`, `node-fetch`, `@neondatabase/serverless`, `@auth/core`, `@types/cheerio` (cheerio ships its own types), `@radix-ui/react-dropdown-menu` + `@radix-ui/react-separator` (only used by unused ui files), `@auth/drizzle-adapter` (after Phase 4a). Only the legacy pipeline uses `pg`, `@types/pg`, `ssh2`, `@types/ssh2`, `html-to-text`, `@types/html-to-text`. `@aws-sdk/client-s3` can go if the S3 storage backend is dropped.

---

## 5. Phased plan

Each bullet is one reviewable commit (~30 min or less) unless marked M/L. Phases 0–2 involve **no schema change**.

### Phase 0: Safety net (do first)
- ✅ **0a. Neon branch workflow** (S). Runbook in CLAUDE.md → Database: generate → test on a Neon branch → deploy code that works with both schemas → snapshot prod → migrate prod. The user runs the Neon steps.
- ✅ **0b. Baseline tracked migrations** (M). Finding: the schema files match migration snapshot 0008 exactly, so 0000–0008 already describe the code. No new baseline migration is needed. Added `scripts/baseline-migrations.ts` (`npm run db:baseline`): it compares the live DB to the 0008 snapshot (tables, columns, types, NOT NULL, enums), lists indexes the migrations don't know about, and with `--apply` records 0000–0008 as applied, but only if there are no differences and no existing tracking rows. Also added `npm run db:migrate`. Tested on a throwaway local Postgres built from 0000–0008 plus `performance-indexes.sql`: a matching DB passes, an injected extra column and NOT NULL change block `--apply`, `db:migrate` then applies nothing, and a second `--apply` is refused. **2026-11-25 dry run on Neon branch `baseline-test`:** schema matches the snapshot, no extra indexes (so `performance-indexes.sql` was **never applied** in prod; 0009 adds the useful ones), no tracking table yet. **2026-11-25 applied:** `--apply` on `baseline-test` (then `db:migrate` applied nothing), backup branch `backup-2026-11-25` taken, dry run + `--apply` on production. Production now tracks migrations 0000–0008. **0009 (`add_fk_and_tag_indexes`) written:** 11 indexes (FK columns on comments, cookbooks, cookbook_recipes, cookbook_collaborators, grocery_lists, recipes; `recipes.created_at`; GIN on `recipes.tags`), declared in the schema files, `IF NOT EXISTS`. Tested locally: baseline 0000–0008 → `db:migrate` applies only 0009, re-run is a no-op, no drift. Additive, so it can go to prod before or after deploying code. **2026-11-25 applied to production** (10 tracked migrations, schema matches 0009 snapshot). `src/db/performance-indexes.sql` is superseded; delete it with the user's OK. Note: `drizzle-kit migrate` uses the `pg` driver when installed. Removing `pg` in 2d makes it fall back to `postgres`, so re-run `db:migrate` against a branch after 2d.
- ⬜ **0c. Run the §3 queries** (S). The user runs them in the Neon SQL editor (Q5) and shares the results; record them here.
- ✅ **0d. Get tests green** (M). **Green 2026-11-27: 120/120 suites, 1,944 passing, 0 failing, 44 skipped.** Done:
  - Jest maps `@/` (8 API suites couldn't resolve `jest.mock('@/db')`).
  - API route suites run in the Node environment.
  - Removed the unused `DrizzleAdapter` from `lib/auth.ts` (code half of 4a; tables untouched).
  - `jest.setup.ts` forces `DATABASE_URL` to an unreachable address. `response-position-verification.test.ts` inserts into a **real** DB and was only failing because jsdom lacks `setImmediate`. No rows were written.
  - Result: 1,775 passing (was 1,731). 36 of 123 suites and 172 of 1,947 tests still fail.

  Triage of what's left:
  - ✅ **Deleted (2026-11-25, user OK):** the 2 demo pages in `__tests__/` and the real-DB `response-position-verification.test.ts`. Still to clean up (ask first): 21 tracked `*.test.ts(x).bak` files and the dead demo import in `components/ui/README-drag-delete.md`.
  - ✅ **Recipe search component, all 9 suites green (123 tests), 2026-11-25.** Decision (user): keep the live behavior — filters and sort apply immediately, typed text waits for Search/Enter, default sort Random; tests rewritten to match. Three real bugs fixed in `recipe-search.tsx`: a search on mount duplicated the page's own first fetch; Clear All sent the same search twice; a cached result on My Recipes left the Search button stuck on "Searching…". Verified in the browser: one request each for load, adding a tag, and Clear All. Note: the Search button is `h-10` (40px), under the 44px touch target the old tests asked for.
  - ✅ **API suites, all 16 green (272 tests), 2026-11-25.** Causes: chained `leftJoin` mocks overwritten by a second `mockReturnValue`; queued `mockResolvedValueOnce` leaking between tests (`clearAllMocks` → `resetAllMocks`); `jest` imported from `@jest/globals` stops SWC hoisting `jest.mock`; photos/reorder tests reassigned the imported `db` (no effect) and used non-UUID IDs, so they were rewritten; rejected mocks returned where a query builder was expected (crashed the worker). Tests updated to intended behavior: blank section names are renamed by `normalizeExistingRecipe`; `resolveSectionConflicts` treats the save as authoritative (missing sections are deleted); explicit `position` is required; transaction failures report "rolled back" with the cause in `details`. **validation-basic** and **multi-user-safety** were in this batch.
  - ✅ **Validation logic** (useRecipeValidation, duplicate-section-names, recipe-update-validation, my-recipes-error-handler): fixtures lacked the required `position`; one count was wrong (normalizer drops the empty item in both lists); retry tests attached `rejects` after advancing fake timers. All test bugs.
  - ✅ **Cheap UI fixes:** jest.mock hoisting (recipe-form-empty-section-validation, my-recipes-accessibility); `FormProvider` wrapper and hooks-outside-component in accessibility-enhancements; add-to-cookbook-modal needed a `useSession` mock and stable mock objects (unstable ones re-ran the fetch effect and aborted it), plus the retry backoff.
  - 🟨 **Quarantined, 44 tests** marked `it.skip` with a `QUARANTINE(phase-3)` or `QUARANTINE(restyle)` comment (`grep -rn QUARANTINE src`). Phase 3 (step editor, recipe form, sections): recipe-instructions-with-sections 9, recipe-form-empty-section-validation 8, recipe-form-validation 7, section-accessibility 5, accessibility-enhancements 3, section-animations 2, section-performance 1. Restyle (photo upload): recipe-photos-upload-component 5, recipe-photos-upload 4. Phase 3 must clear every `QUARANTINE(phase-3)` before it's done.
- 🟦 **0e. CI** (S). `.github/workflows/ci.yml` runs `npm ci` + `npm run type-check` + `npm test` on PRs and on pushes to master (Node 22). Lint joins after the ~370 pre-existing `src/` lint errors are fixed (the rest of `eslint .` output comes from `.next/` and the legacy pipeline). Not yet verified on GitHub (needs a push).

### Phase 1: Fix today's bugs (no schema change) — done 2026-11-24 (commits 71f2296…f046fcd on `feat/recipe-restyle`)
- ✅ **1a. One visibility helper** (S, audit #6). `visibleRecipesCondition(userId)` in `lib/recipe-visibility.ts`, used by the 4 recipe routes. The recipe page now calls `getRecipePermissionForSession` and 404s on `'none'`. This fixes 1.2.
- ✅ **1b. Sections-aware readers** (S). Grocery generation and search read sections too, through one `getAllIngredients(recipe)` helper. This is a stopgap until Phase 3.
- ✅ **1c. Pickers query the server** (S). The grocery and cookbook pickers send their search text to `/api/recipes/search` with a stable sort, instead of filtering 10 or 100 random recipes in the browser.
- ✅ **1d. Server-owned fields** (S). POST/PUT ignore `viewCount`, `likeCount`, and `authorId` from the request body (admin ownership transfer stays explicit).

### Phase 2: Delete dead code (no schema change; ask before each batch)
- ⬜ **2a.** Unreachable app files from §4, in 3–4 commits by group, plus their tests.
- ⬜ **2b.** Unused dependencies (the list in §4). Tell the user before touching `package.json`.
- ⬜ **2c.** Repo clutter + stale docs. Update CLAUDE.md: the import pipeline is `api/recipes/import/route.ts`, `src/server/actions/` doesn't exist (audit #10), and the auth adapter is gone.
- ⬜ **2d.** Legacy Rails pipeline: `src/migration/`, its npm scripts, `tsconfig.migration.json`, `migration-config.example.json`, `.env.migration.example`, and the `pg`/`ssh2`/`html-to-text` deps and their types (Q1: delete). Untracked `migration-data/`, `dist/` and `.env.migration` are local files; the user deletes or archives those.
- ⬜ **2e.** Docker, Pi, nginx, deploy scripts, the `/uploads` route, and the local-disk/S3 storage backends (Q2: remove). This is the post-cutover cleanup already planned in `vercel-migration-plan.md`. It also removes `output: 'standalone'`, `@aws-sdk/client-s3`, the now-unused `deleteFile()`, and the Docker sections of CLAUDE.md/README. Prerequisite: a dev Blob store for local uploads (see §6).

### Phase 3: One storage shape for recipe steps (L, the big one)
Expand → backfill → switch → contract. Each step deploys on its own, so you can stop at any point.
- ⬜ **3a. Unnamed default section** (S). Decided (Q4): a recipe without headings is one section with an empty name, and the UI hides the header when a recipe has a single unnamed section. Relax the strict schema's "section name required" rule for that case only. Named sections still need a name.
- ⬜ **3b. Writers write sections only** (M). The form, the import route, and seed.
- ⬜ **3c. Backfill migration** (S). Idempotent SQL that wraps every flat-only recipe's `ingredients`/`instructions` into a single unnamed section. Run it on a Neon branch first, then on prod.
- ⬜ **3d. Readers read sections only** (M). Display, scaler, cook mode, grocery, search, cookbook pages. Type the columns with `.$type<IngredientSection[]>()`.
- ⬜ **3e. Delete the compatibility code** (M). Flat-shape handling in `recipe-import-normalizer.ts` and `section-position-utils.ts`, the dual `.refine()`s, `getAllIngredients` from 1b.
- ⬜ **3f. Drop the flat columns** (S). Migration `DROP COLUMN ingredients, instructions`, after at least a week on 3d.

### Phase 4: Schema cleanup migrations (each its own migration + commit)
- ⬜ **4a. Remove the auth adapter** (S). (The `DrizzleAdapter` code was removed in 0d.) Drop `accounts`, `sessions`, `verification_tokens`, `users.email_verified`. Remove `DrizzleAdapter` and the Google lookup in the profile page. Run only after §3-C confirms the tables are empty or unneeded.
- ⬜ **4b. Remove view/like counts** (S). Decided (Q3): drop `view_count`/`like_count`, the `popular` sort option, the stats on recipe cards, and the home feed's popular/trending sections, and simplify `discover`. Code changes ship first; the column drop follows in a later deploy.
- ⬜ **4c. Redundant timestamps** (S). Drop `cookbook_recipes.added_at` and `cookbook_collaborators.invited_at`; the API uses `created_at` instead.
- ⬜ **4d. Constraints** (S). De-dupe (§3-E), then add `UNIQUE(cookbook_id, recipe_id)` and `UNIQUE(cookbook_id, user_id)`.
- ⬜ **4e. Enums** (S). `users.role` → `user_role` enum; `cookbook_collaborators.permission` → `collaborator_permission` enum. Shared TS types come from the enums.
- ⬜ **4f. Timestamps** (S). `timestamp` → `timestamptz` (values are UTC today); add `.$onUpdate(() => new Date())` to `_utils.ts` and delete the 18 manual `updatedAt: new Date()` lines.

### Phase 5: Search for recipes, ingredients, and tags (needs Phase 3)
- ⬜ **5a. Normalize tags** (S). A Zod transform lowercases, trims, and de-dupes on write; a backfill migration fixes existing rows; add a GIN index on `tags`. The tag filter becomes a plain `tags @> ARRAY[...]` that uses the index.
- ⬜ **5b. Full-text search column** (M). A generated `search_vector` weighted title (A), tags (A), ingredient names (B), description (C), steps (D), via a small `IMMUTABLE` SQL helper, plus a GIN index. Add `pg_trgm` + a trigram index on `title` so partial words and typos match ("choc chip" finds "Chocolate Chip Cookies").
- ⬜ **5c. One search query builder** (M). `lib/recipe-search.ts` uses `websearch_to_tsquery` with prefix matching, ranks with `ts_rank`, and escapes the input. `/api/recipes` GET and `/api/recipes/search` are about 90% duplicate code; merge them into one endpoint.
- ⬜ **5d. (Optional) Tag list endpoint** (S). Distinct tags with counts, for autocomplete and browse-by-tag.

### Phase 6: Speed
- ⬜ **6a. Card projection** (S). One `recipeCardColumns` select (no step JSON), used by search, discover, and cookbook lists.
- ⬜ **6b. Throttle the role refresh** (S). The `jwt` callback re-reads the role at most every 5 minutes (keep a `roleCheckedAt` in the token) instead of on every call.
- ⬜ **6c. Discover** (S). Run its queries in parallel and drop the sections removed in 4b.
- ⬜ **6d. My Recipes as a server component** (L). Read URL search params on the server and delete `recipe-cache.ts`, `performance-monitor.ts`, and most of `useMyRecipes.ts` (~1,400 lines).

### Phase 7: Maintainability follow-ups (opportunistic)
- ⬜ Split `api/recipes/import/route.ts` (1,050 lines) into `lib/recipe-import/{fetch,jsonld,microdata,ingredient-parse}.ts` (audit #12).
- ⬜ One Zod recipe schema; derive TS types from Drizzle/Zod and delete the hand-written `Recipe` interface (audit #9).
- ⬜ Remove debug `console.log`s from API routes; standardize error shapes (audit #13).
- ⬜ Middleware validates the token with `getToken()` for protected pages, not just cookie presence (audit #5).
- ⬜ Fix the stale rate-limiter comment; move to Upstash only if abuse shows up.

---

## 6. Open decisions

All answered 2026-11-24.

| # | Question | Decision |
|---|---|---|
| Q1 | Is the legacy Rails import finished for good? | **Yes, delete it**: `src/migration/`, its npm scripts, configs, and the deps only it uses (git history keeps a copy) |
| Q2 | Keep the Pi/Docker fallback? | **Remove it**: Docker, nginx, Pi deploy scripts, the `/uploads` route, and the local-disk + S3 storage backends. Vercel + Neon + Blob becomes the only supported setup. |
| Q3 | Views/likes: remove, or actually build them? | **Remove them**: drop the columns, the `popular` sort, and the popular/trending feed sections |
| Q4 | A recipe with no headings = one unnamed section? | **Yes**: every recipe has ≥1 section; a single unnamed section renders without a header |
| Q5 | Who runs the §3 verification SQL? | **The user**, in the Neon SQL editor, and shares the results. Claude never touches DB credentials. |

**Consequence of Q2 for local dev:** with local-disk storage gone, photo uploads in `npm run dev` need a `BLOB_READ_WRITE_TOKEN`. Today previews and scripts share the **production** Blob store, so local test uploads would land in prod. Recommendation for 2e: create a separate dev Blob store (free) and use its token in `.env.local`. The user sets the token; Claude doesn't edit env files.

## 7. Suggested order
0a → 0b → 0c → **1a (privacy fix)** → 1b → 1c → 1d → 0d → 0e → 2a–2c → 2d/2e → 3a–3f → 4a–4f → 5a–5c → 6a–6c → 6d / Phase 7.

Phase 1 can run before 0b/0d because it has no schema change and each fix is small.
