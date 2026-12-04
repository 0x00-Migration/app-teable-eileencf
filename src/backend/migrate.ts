// Applies Teable's Prisma migrations without the Prisma CLI and its schema engine.
//
// Teable runs `prisma migrate deploy` twice at start (meta schema, then data schema) against the
// same database. This does the same thing: it keeps Prisma's own bookkeeping table
// (_prisma_migrations, same columns and checksums), so `prisma migrate status` still reads it,
// and runs each pending migration.sql as one simple query, as Prisma does.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Client } from 'pg'

const BOOKKEEPING = `
CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id"                  VARCHAR(36) PRIMARY KEY NOT NULL,
  "checksum"            VARCHAR(64) NOT NULL,
  "finished_at"         TIMESTAMPTZ,
  "migration_name"      VARCHAR(255) NOT NULL,
  "logs"                TEXT,
  "rolled_back_at"      TIMESTAMPTZ,
  "started_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0
)`

export interface MigrationSet {
  label: string
  dir: string
}

export interface MigrateResult {
  applied: string[]
  skipped: number
}

/** Runs every migration in `sets`, in order, that is not yet recorded as finished. */
export async function migrate(client: Client, sets: MigrationSet[], log: (line: string) => void): Promise<MigrateResult> {
  await client.query(BOOKKEEPING)
  const done = new Set(
    (await client.query<{ migration_name: string }>(
      `SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
    )).rows.map((row) => row.migration_name),
  )
  const failed = (await client.query<{ migration_name: string }>(
    `SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`,
  )).rows.map((row) => row.migration_name)
  if (failed.length > 0) {
    // Prisma refuses to go on after a failed migration (P3009); so do we, with the name.
    throw new Error(`a migration failed earlier and was not resolved: ${failed.join(', ')}`)
  }

  const applied: string[] = []
  let skipped = 0
  for (const set of sets) {
    const names = readdirSync(set.dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(set.dir, entry.name, 'migration.sql')))
      .map((entry) => entry.name)
      .sort()
    for (const name of names) {
      if (done.has(name)) {
        skipped++
        continue
      }
      const sql = readFileSync(join(set.dir, name, 'migration.sql'), 'utf8')
      const checksum = createHash('sha256').update(sql).digest('hex')
      const id = randomUUID()
      await client.query(
        `INSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at, applied_steps_count) VALUES ($1, $2, $3, now(), 0)`,
        [id, checksum, name],
      )
      try {
        await client.query(sql)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await client.query(`UPDATE "_prisma_migrations" SET logs = $2 WHERE id = $1`, [id, message])
        throw new Error(`${set.label} migration ${name} failed: ${message}`)
      }
      await client.query(
        `UPDATE "_prisma_migrations" SET finished_at = now(), applied_steps_count = 1 WHERE id = $1`,
        [id],
      )
      // The meta and data sets share some migrations under the same name; Prisma keys its table by
      // name, so the second set skips what the first one applied.
      done.add(name)
      applied.push(name)
      log(`applied ${set.label} migration ${name}`)
    }
  }
  return { applied, skipped }
}
