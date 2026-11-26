/**
 * One-off: start tracking Drizzle migrations on a database that was built with `db:push`.
 *
 * 1. Compares the live database to the latest migration snapshot (tables, columns,
 *    types, NOT NULL, enum values) and lists indexes the snapshot doesn't know about.
 * 2. With `--apply`, and only if step 1 found no differences, records migrations
 *    0000–N as already applied in `drizzle.__drizzle_migrations`, so `npm run db:migrate`
 *    only runs migrations added after this point.
 *
 * Read-only by default. Refuses to apply if the database already has migration rows.
 * Try it on a Neon branch first, then on production.
 *
 * Usage (from jump-to-recipe/):
 *   DATABASE_URL=<neon unpooled url> npx tsx scripts/baseline-migrations.ts [--apply]
 */
import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import path from 'path';
import postgres from 'postgres';

const MIGRATIONS_DIR = path.join(__dirname, '..', 'src', 'db', 'migrations');
const apply = process.argv.includes('--apply');

interface SnapshotColumn { name: string; type: string; notNull: boolean }
interface SnapshotTable { name: string; columns: Record<string, SnapshotColumn>; indexes: Record<string, unknown> }
interface Snapshot { tables: Record<string, SnapshotTable>; enums: Record<string, { name: string; values: string[] }> }
interface JournalEntry { idx: number; when: number; tag: string }

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Missing DATABASE_URL. See usage at the top of this script.');
  process.exit(1);
}

const journal: { entries: JournalEntry[] } = JSON.parse(
  readFileSync(path.join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8')
);
const latest = journal.entries[journal.entries.length - 1];
const snapshot: Snapshot = JSON.parse(
  readFileSync(path.join(MIGRATIONS_DIR, 'meta', `${String(latest.idx).padStart(4, '0')}_snapshot.json`), 'utf8')
);

/** Turns an information_schema column into the type string Drizzle snapshots use. */
function liveType(col: { data_type: string; udt_name: string; character_maximum_length: number | null }): string {
  if (col.data_type === 'character varying') return `varchar(${col.character_maximum_length})`;
  if (col.data_type === 'timestamp without time zone') return 'timestamp';
  if (col.data_type === 'timestamp with time zone') return 'timestamp with time zone';
  if (col.data_type === 'ARRAY') return `${col.udt_name.replace(/^_/, '')}[]`;
  if (col.data_type === 'USER-DEFINED') return col.udt_name;
  return col.data_type;
}

async function main() {
  const sql = postgres(url!, { max: 1, prepare: false });
  const problems: string[] = [];

  try {
    const columns = await sql<{
      table_name: string; column_name: string; data_type: string; udt_name: string;
      character_maximum_length: number | null; is_nullable: string;
    }[]>`
      SELECT table_name, column_name, data_type, udt_name, character_maximum_length, is_nullable
      FROM information_schema.columns WHERE table_schema = 'public'`;

    const liveTables = new Map<string, Map<string, (typeof columns)[number]>>();
    for (const col of columns) {
      if (!liveTables.has(col.table_name)) liveTables.set(col.table_name, new Map());
      liveTables.get(col.table_name)!.set(col.column_name, col);
    }

    const expectedTables = Object.values(snapshot.tables);
    for (const table of expectedTables) {
      const live = liveTables.get(table.name);
      if (!live) { problems.push(`missing table ${table.name}`); continue; }
      for (const col of Object.values(table.columns)) {
        const liveCol = live.get(col.name);
        if (!liveCol) { problems.push(`missing column ${table.name}.${col.name}`); continue; }
        const type = liveType(liveCol);
        if (type !== col.type) problems.push(`${table.name}.${col.name}: type ${type}, expected ${col.type}`);
        const notNull = liveCol.is_nullable === 'NO';
        if (notNull !== col.notNull) problems.push(`${table.name}.${col.name}: NOT NULL is ${notNull}, expected ${col.notNull}`);
      }
      for (const name of live.keys()) {
        if (!table.columns[name]) problems.push(`extra column ${table.name}.${name}`);
      }
    }
    for (const name of liveTables.keys()) {
      if (!expectedTables.some((t) => t.name === name)) problems.push(`extra table ${name}`);
    }

    const enums = await sql<{ name: string; values: string[] }[]>`
      SELECT t.typname AS name, array_agg(e.enumlabel ORDER BY e.enumsortorder) AS values
      FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
      JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' GROUP BY t.typname`;
    for (const expected of Object.values(snapshot.enums)) {
      const live = enums.find((e) => e.name === expected.name);
      if (!live) problems.push(`missing enum ${expected.name}`);
      else if (live.values.join(',') !== expected.values.join(',')) {
        problems.push(`enum ${expected.name}: [${live.values}], expected [${expected.values}]`);
      }
    }

    // Indexes are informational: extra ones (e.g. from performance-indexes.sql) don't block the baseline.
    const knownIndexes = new Set(expectedTables.flatMap((t) => Object.keys(t.indexes)));
    const indexes = await sql<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND indexdef NOT ILIKE '%UNIQUE INDEX%' AND indexname NOT LIKE '%_pkey'`;
    const extraIndexes = indexes.filter((i) => !knownIndexes.has(i.indexname));

    console.log(`Compared database to snapshot ${latest.tag} (${expectedTables.length} tables).`);
    console.log(problems.length ? `\n${problems.length} difference(s):\n  - ${problems.join('\n  - ')}` : '\nSchema matches the snapshot.');
    if (extraIndexes.length) {
      console.log(`\nIndexes not in the migrations (informational):\n  - ${extraIndexes.map((i) => i.indexname).join('\n  - ')}`);
    }

    const [{ exists }] = await sql<{ exists: boolean }[]>`
      SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS exists`;
    const existingRows = exists
      ? await sql<{ created_at: string }[]>`SELECT created_at FROM drizzle.__drizzle_migrations`
      : [];
    console.log(`\nMigration tracking table: ${exists ? `present, ${existingRows.length} row(s)` : 'not present'}`);

    if (!apply) {
      console.log('\nDry run. Re-run with --apply to record the baseline.');
      return;
    }
    if (problems.length) {
      console.error('\nNot applying: fix the differences above first (or ask for a reconciling migration).');
      process.exitCode = 1;
      return;
    }
    if (existingRows.length) {
      console.error('\nNot applying: migrations are already being tracked on this database.');
      process.exitCode = 1;
      return;
    }

    await sql.begin(async (tx) => {
      await tx`CREATE SCHEMA IF NOT EXISTS drizzle`;
      await tx`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
        id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`;
      for (const entry of journal.entries) {
        const query = readFileSync(path.join(MIGRATIONS_DIR, `${entry.tag}.sql`), 'utf8');
        const hash = createHash('sha256').update(query).digest('hex');
        await tx`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${hash}, ${entry.when})`;
      }
    });
    console.log(`\nBaseline recorded: ${journal.entries.length} migrations marked as applied.`);
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
