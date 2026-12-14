// pnpm test --only hero-migration —— 0035 迁移：旧本体卡（上限 12 级）按「投入经验不变」折算到新等级（上限 80，Prismatic 表）。
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("hero-migration")

const { eq, sql: rawSql } = await import("drizzle-orm")
const { db } = await import("../src/db/client")
const { users, cards, userCards } = await import("../src/db/schema")

const OLD_TOTAL = { C: 20000, UC: 30000, R: 40000, E: 220000, L: 340000, Mythic: 420000, Prismatic: 550000 } as const
type Rarity = keyof typeof OLD_TOTAL
const oldInvested = (rarity: Rarity, level: number, exp: number) => Math.round((OLD_TOTAL[rarity] * (level - 1)) / 11) + exp

// 0035 当时的棱彩累计经验快照。后续改配表不能改变历史迁移的预期。
const curve = [[1, 0], [15, 11000], [25, 33000], [40, 110000], [60, 247500], [70, 374000], [80, 550000]] as const
function migratedTotal(level: number) {
  assert.ok(Number.isInteger(level) && level >= 1 && level <= 80)
  for (let i = 1; i < curve.length; i++) {
    const [end, high] = curve[i]!
    if (level > end) continue
    const [start, low] = curve[i - 1]!
    return low + Math.round(((high - low) * (level - start)) / (end - start))
  }
  assert.fail("本体等级超出迁移曲线")
}

await db.insert(users).values({ id: "hm-u", username: "hm-u", tutorialDone: true, playerLevel: 60 })

const cases: { id: string; rarity: Rarity; level: number; exp: number }[] = [
  { id: "hero-1", rarity: "C", level: 1, exp: 0 },
  { id: "hero-2", rarity: "R", level: 12, exp: 0 },
  { id: "hero-3", rarity: "E", level: 6, exp: 100 },
  { id: "hero-4", rarity: "L", level: 9, exp: 1234 },
  { id: "hero-5", rarity: "Prismatic", level: 12, exp: 0 },
  { id: "hero-6", rarity: "Prismatic", level: 11, exp: 40000 },
]
const rowIds = new Map<string, number>()
for (const [i, c] of cases.entries()) {
  await db.insert(cards).values({ id: c.id, name: c.id, rarity: c.rarity, job: "warrior", no: i + 1, total: 1, cardType: "hero" })
  const [row] = await db.insert(userCards).values({ userId: "hm-u", cardId: c.id, serial: 1, level: c.level, exp: c.exp }).returning()
  rowIds.set(c.id, row!.id)
}
await db.insert(cards).values({ id: "pool-1", name: "普通卡", rarity: "L", job: "warrior", no: 1, total: 100, cardType: "pool" })
const [normal] = await db.insert(userCards).values({ userId: "hm-u", cardId: "pool-1", serial: 1, level: 50, exp: 777 }).returning()

const file = path.resolve(import.meta.dirname, "../migrations/0035_hero_level_rescale.sql")
await db.execute(rawSql.raw(fs.readFileSync(file, "utf8")))

let passed = 0
for (const c of cases) {
  const [row] = await db.select().from(userCards).where(eq(userCards.id, rowIds.get(c.id)!))
  const invested = oldInvested(c.rarity, c.level, c.exp)
  const label = `${c.id}（${c.rarity} 旧 Lv${c.level}+${c.exp}）→ Lv${row!.level}+${row!.exp}`
  // 新口径的累计经验：本体一律按 Prismatic 表，和稀有度无关
  const total = migratedTotal(row!.level)
  assert.equal(total + row!.exp, invested, `${label}：投入经验应守恒`)
  if (row!.level < 80) {
    assert.ok(row!.exp >= 0 && row!.exp < migratedTotal(row!.level + 1) - total, `${label}：余量应小于升下一级所需`)
  } else {
    assert.equal(row!.exp, 0, `${label}：满级不留余量`)
  }
  passed += 1
  console.log(`ok  ${label}`)
}

const lv = async (id: string) => (await db.select().from(userCards).where(eq(userCards.id, rowIds.get(id)!)))[0]!.level
assert.equal(await lv("hero-1"), 1, "没投入过经验的还是 Lv1")
assert.equal(await lv("hero-5"), 80, "Prismatic 旧满级（55 万）正好折成 Lv80")
assert.ok((await lv("hero-2")) > 12, "旧满级的 R 本体不会还卡在 12")

const [normalAfter] = await db.select().from(userCards).where(eq(userCards.id, normal!.id))
assert.deepEqual([normalAfter!.level, normalAfter!.exp], [50, 777], "普通卡不受影响")

console.log(`\n${passed} 张本体卡迁移检查通过`)
await dropTestDb()
