import fs from "node:fs"

import { drizzle as drizzlePostgres, type PostgresJsDatabase } from "drizzle-orm/postgres-js"
import postgres from "postgres"

import "../dotenv"
import { runMigrations, type MigrationTarget } from "./migrate"
import * as schema from "./schema"

/**
 * 数据库连接。
 *
 * 只用真 PostgreSQL：必须设置 `DATABASE_URL`
 * （如 postgres://user:pass@localhost:5432/choke）。
 *
 * 例外：服务端测试脚本会设置 `PG_DATA_DIR`，用一个临时 PGlite 数据目录跑，
 * 避免碰开发库。PGlite 是 devDependency，生产安装不会带上。
 */
const databaseUrl = process.env.DATABASE_URL?.trim()
const testDataDir = process.env.PG_DATA_DIR?.trim()

function postgresTarget(sql: postgres.Sql): MigrationTarget {
  return {
    exec: async (statement) => {
      await sql.unsafe(statement)
    },
    query: async <T = unknown>(text: string, params?: unknown[]) =>
      (await sql.unsafe(text, (params ?? []) as never[])) as unknown as T[],
  }
}

interface Created {
  db: PostgresJsDatabase<typeof schema>
  sql?: postgres.Sql
  client?: { close(): Promise<void> }
}

/** 秒 */
const CONNECT_TIMEOUT = 10
const IDLE_TIMEOUT = 300

async function createPostgres(): Promise<Created> {
  const max = Number(process.env.DB_POOL_MAX)
  const base = { connect_timeout: CONNECT_TIMEOUT, onnotice: () => {} }

  // 迁移单独用一条不限时的连接：建索引、回填数据可能合法地跑很久
  const migrator = postgres(databaseUrl!, { ...base, max: 1 })
  try {
    await runMigrations(postgresTarget(migrator))
  } finally {
    await migrator.end({ timeout: 5 })
  }

  // 只有 API 服务进程默认带语句超时（见 server-env.ts），维护脚本不受限
  const statementTimeout = Number(process.env.DB_STATEMENT_TIMEOUT_MS)
  const sql = postgres(databaseUrl!, {
    ...base,
    max: Number.isInteger(max) && max > 0 ? max : 10,
    idle_timeout: IDLE_TIMEOUT,
    connection:
      Number.isInteger(statementTimeout) && statementTimeout > 0
        ? { statement_timeout: statementTimeout, idle_in_transaction_session_timeout: statementTimeout * 2 }
        : {},
  })
  return { db: drizzlePostgres(sql, { schema }) as PostgresJsDatabase<typeof schema>, sql }
}

/** 仅测试脚本：一次性 PGlite，进程结束就丢掉。 */
async function createTestPglite(dir: string): Promise<Created> {
  const { PGlite } = await import("@electric-sql/pglite")
  const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm")
  const { drizzle } = await import("drizzle-orm/pglite")

  fs.mkdirSync(dir, { recursive: true })
  const client = await PGlite.create(dir, { extensions: { pg_trgm } })
  await runMigrations({
    exec: (statement) => client.exec(statement).then(() => undefined),
    query: async <T = unknown>(text: string, params?: unknown[]) => {
      const result = await client.query<T>(text, params)
      return result.rows
    },
  })
  return {
    db: drizzle(client, { schema }) as unknown as PostgresJsDatabase<typeof schema>,
    client,
  }
}

async function createDb(): Promise<Created> {
  if (databaseUrl) return createPostgres()
  if (testDataDir) return createTestPglite(testDataDir)
  throw new Error(
    "缺少 DATABASE_URL。API 只支持 PostgreSQL，请在 .env 里配置，例如 postgres://postgres@127.0.0.1:6769/choke",
  )
}

const created = await createDb()

export const db = created.db
let committedTransactions = 0
const transaction = db.transaction.bind(db)

// 发卡、领奖、养成和双边转手从多条路径进入。提交后统一标记，避免读请求复用写入前的快照。
db.transaction = async (fn, config) => {
  const result = await transaction(fn, config)
  committedTransactions += 1
  return result
}

export function transactionVersion() {
  return committedTransactions
}

/** 仅 PostgreSQL 模式存在。 */
export const sql = created.sql
/** 仅测试脚本的临时 PGlite 存在。 */
export const client = created.client
