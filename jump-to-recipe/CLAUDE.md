# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is
A web app for recipe sharing and storage. The primary users are non-technical — keep UI clean, simple, and self-explanatory. It is a place for family to share and store family recipes as well as keep recipes for themselves.

## Commands

```bash
npm run dev              # Next.js dev server (Turbopack) on :3000
npm run build            # Production build (standalone output)
npm run lint             # ESLint (next/core-web-vitals + next/typescript + prettier)
npm run lint:fix         # Auto-fix lint issues
npm run type-check       # tsc --noEmit (builds fail on type errors, see below)
npm run format           # Prettier write
npm run test             # Jest (jsdom)
npm run test:watch       # Jest watch mode
npx jest path/to/file    # Run a single test file
npx jest -t "test name"  # Run a single test by name
```

**Dependencies live in `jump-to-recipe/`** (its own `package.json` + `package-lock.json`; install and add packages from here). The repo-root `package.json` only proxies scripts — it is not an npm workspace, so the `overrides` here apply everywhere (local, Docker, Vercel). On a Mac with Homebrew `vips`, install with `SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm install` or sharp tries to compile from source.

**Production builds fail on TypeScript errors but NOT on ESLint errors** — `next.config.ts` sets `typescript.ignoreBuildErrors: false` (the codebase has 0 type errors; keep it that way — Vercel and Docker builds type-check app code, but NOT test files, so run `npm run type-check` to cover tests) and `eslint.ignoreDuringBuilds: true` (pre-existing lint errors remain). Run `npm run type-check` and `npm run lint` locally before committing.

### Database (Drizzle ORM, PostgreSQL)

```bash
npm run db:generate      # Generate SQL migration from schema changes
npm run db:migrate       # Apply pending migrations (tracked in drizzle.__drizzle_migrations)
npm run db:baseline      # One-off: verify a db:push-built DB matches the migrations, then mark them applied (--apply)
npm run db:push          # Push schema directly — throwaway local DBs only, never Neon
npm run db:studio        # Open Drizzle Studio
npm run db:seed          # Seed via src/db/seed.ts
npm run migrate:positions  # One-off: backfill explicit positions on recipe steps
```

Drizzle reads `DATABASE_URL` from `.env` via `drizzle.config.js` (an exported `DATABASE_URL` wins over `.env`). Schema lives in `src/db/schema/*` and is re-exported from `src/db/schema/index.ts`; SQL migrations are written to `src/db/migrations/`.

**Production schema changes go through tracked migrations, tried on a Neon branch first.** Preview deploys share the production Neon database, so there is no safe staging copy unless you make one.
1. Change `src/db/schema/*`, run `npm run db:generate`, and review the SQL. Data backfills are hand-written SQL in the same migration and must be safe to re-run.
2. In Neon, create a branch from production. Run `DATABASE_URL=<branch unpooled url> npm run db:migrate` and check the app against it locally.
3. Deploy code that works with **both** the old and new schema. Drop columns in a later migration, once nothing reads them.
4. Take a Neon snapshot (or branch) of production, then run `DATABASE_URL=<prod unpooled url> npm run db:migrate`.
5. Delete the test branch.

Claude does not run commands against Neon. The user runs steps 2 and 4 and pastes the output.

### Legacy Rails migration pipeline (separate from DB migrations)

`src/migration/` is a **one-time ETVI pipeline** (Extract → Transform → Validate → Import) that pulls recipes from a legacy Rails app via SSH tunnel. Do not confuse with Drizzle migrations.

```bash
npm run migrate          # Full pipeline (cli.ts)
npm run migration:extract / :transform / :validate / :import / :verify
```

It has its own env file (`.env.migration`) and its own tsconfig (`tsconfig.migration.json`).

## Architecture

### Stack
Next.js 15 (App Router, React 19 Server Components), TypeScript strict, Tailwind v4, shadcn/ui (new-york style, Radix under the hood), Drizzle ORM + `postgres`/`pg`, NextAuth.js, Zod for validation. Path alias: `@/*` → `src/*`.

### Routing & auth model
- `src/app/` is App Router; API routes live under `src/app/api/<resource>/route.ts`.
- `src/middleware.ts` is the single source of truth for route protection. Three tiers:
  1. **Public** (`/`, `/auth/*`) — always allowed.
  2. **Public API** (`/api/auth`, `/api/recipes/search`, `/api/recipes/discover`, and GET on `/api/recipes`) — skip auth.
  3. **Protected** (`/profile`, `/my-recipes`, `/recipes/new`, `/recipes/import`, `/cookbooks`, `/grocery-lists`) — require session cookie.
  4. **Admin** (`/admin/*`) — decodes the JWT with `getToken()` and requires `token.role === 'admin'`. Non-admins are bounced to `/?unauthorized=1`.
- Auth is configured in `src/lib/auth.ts`: Credentials only (bcrypt-hashed passwords; Google OAuth was removed so nothing bypasses the sign-up code), DrizzleAdapter, **JWT session strategy** (not DB sessions — the role claim lives on the JWT, which is why middleware can check it cheaply).
- Registration (`/api/auth/register`) requires a shared code matching the `SIGNUP_CODE` env var (`src/lib/signup-code.ts`). If it's unset, registration is closed. Invite links can pre-fill it: `/auth/register?code=...`.
- When adding a new top-level protected route, update the `protectedRoutes` array in `src/middleware.ts` — the middleware doesn't auto-discover.

### Data model quirks
- `recipes.ingredients` / `instructions` are **JSONB** (flat lists), and there are parallel **`ingredientSections`** / **`instructionSections`** JSONB columns for sectioned recipes. Code must handle both shapes; see `src/lib/section-utils.ts` and `src/lib/section-position-utils.ts`.
- Recipe steps carry **explicit `position`** fields (backfilled by `migrate:positions`). Don't rely on array index — always sort by `position`. Recent commits fixed create/edit bugs caused by missing positions.
- Schemas are split by domain in `src/db/schema/` (users, recipes, recipe-photos, cookbooks, comments, grocery-lists) with relations isolated in `relations.ts`.

### Validation layer
All request/form validation goes through Zod schemas in `src/lib/validations/` (recipe, recipe-sections, cookbook-recipes, photo-validation, admin-cookbook). API routes and React Hook Form share the same schemas — when changing a field, update the schema first and both ends follow.

### File storage
`src/lib/file-storage.ts` + `file-storage-config.ts` abstract storage backends, chosen in this order: **Vercel Blob** (`src/lib/blob-storage.ts`, active when `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID` is set — i.e. on Vercel), then S3 (`USE_S3=true`), then local disk under `public/uploads` (local dev / Docker). Blob keys mirror the local layout (`uploads/<category>/[recipeId/]<file>`). Recipe photos over 3.5 MB are downscaled in the browser (`src/lib/downscale-image.ts`, 2400px JPEG) before upload so they fit Vercel's ~4.5 MB request body limit — any new photo upload path must call `downscaleImageForUpload()`. Uploaded images route through `/api/upload` (covers/avatars) and `/api/recipes/[id]/photos` (recipe photos); there is no file-delete endpoint — removing an image only clears the field and recipe photos are soft-deleted, so files stay in storage; Sharp is used for optimization. `src/lib/image-hosts.ts` lists the remote hosts `next/image` may resize (`next.config.ts` reads it). When a recipe is created with a photo on another site (i.e. an import), `src/lib/save-imported-photo.ts` stores a resized JPEG copy in Blob; without Blob (local dev) or if that fails, the recipe keeps the link. So recipe photos can still point to any site, and cookbook covers accept any URL, so an `<Image>` showing either must pass `unoptimized={mustLoadImageDirectly(src)}` or it throws for unlisted hosts; adding a host to the list only makes its photos faster.

### Recipe import
`src/lib/recipe-scraper.ts` + `recipe-parser.ts` + `recipe-import-normalizer.ts` form the import pipeline (JSON-LD parsing via cheerio, then normalization into the internal shape). `recipe-normalizer.ts` and `recipe-migration.ts` handle in-app conversions between flat and sectioned formats.

### Testing
Jest + React Testing Library in jsdom (`jest.config.js` wraps `next/jest`). `jest.setup.ts` is the shared setup. Co-located tests live in `__tests__/` folders next to the code they cover (e.g. `src/lib/__tests__/`, `src/app/api/recipes/__tests__/`, `src/lib/validations/__tests__/`). The `test:migration` script uses a separate Jest config for the migration pipeline.

## Reference docs in-repo

- `docs/implementation/` — detailed summaries of prior tasks (drag/drop, sections, photos, permissions, validation). Useful historical context when touching those areas.
- `src/lib/validations/README.md` + `VALIDATION-EXAMPLES.md` — validation patterns.
- `src/db/migrations/README-position-migration.md` — why explicit positions exist.
- `src/migration/README.md` — legacy-import pipeline details.


## Code Conventions
- Keep files under 200 lines — split into smaller components/modules if they grow
- Functional components + hooks only
- Server Actions live in `src/server/actions/` — one file per domain
- shadcn components in `src/components/ui/` — never edit these directly, use `npx shadcn add` to add new ones
- Use `numeric` strings from Drizzle (not `number`) — parse with `parseFloat()` when doing math


## Session Workflow
- **Always start in plan mode.** When given a new feature or task description, do not write any code until a plan has been approved.
- **Ask before assuming.** After receiving a description, ask clarifying questions and challenge any assumptions before planning. Surface edge cases, scope creep risks, and tradeoffs the user may not have considered.
- **Pull master at session start.** A hook runs `git checkout master && git pull origin master` automatically at the start of each session to keep the local repo current.
- **Update CLAUDE.md** If any decisions are made that require an update to the claude file, do so automatically so that the doc stays up to date. 

## Plan Naming
When creating plans, name them descriptively using the pattern:
`<feature-or-topic>-plan.md` (e.g., `contact-form-plan.md`, `autho-refactor-plan.md`)
Never use random/generated names.
Store all plans in ./plans