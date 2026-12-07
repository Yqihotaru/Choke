/**
 * 生效特质列的测试：认领优先，未认领回退到抽卡特质，两者都没有时为 null；traitVerified 只在认领时为真。
 * 用临时 PGlite 数据库，不碰开发库。
 *
 *   pnpm --filter @choke/api exec tsx scripts/test-trait-effective.ts
 */
import assert from "node:assert/strict"

import { setupTestDb } from "./test-db"

const dropTestDb = await setupTestDb("trait-effective")

const { eq } = await import("drizzle-orm")
const { db } = await import("../src/db/client")
const { cards, userCards, users } = await import("../src/db/schema")
const { claimTrait } = await import("../src/traits/claim")
const { effectiveTraitColumns } = await import("../src/traits/effective")

let passed = 0
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn()
    passed += 1
    console.log(`  ok  ${name}`)
  } catch (error) {
    console.error(`FAIL  ${name}`)
    throw error
  }
}

const OSU = 5151
await db.insert(users).values({ id: "trait-u1", username: "trait-u1", onboarded: true, tutorialDone: true, osuId: OSU })
await db.insert(cards).values([
  { id: `hero-${OSU}`, osuId: OSU, name: "本体", rarity: "R", job: "mage", no: 1, total: 1, cardType: "hero" },
  { id: "pool-plain", name: "普通卡", rarity: "R", job: "tank", no: 1, total: 1, cardType: "pool" },
])
const [rolled] = await db
  .insert(userCards)
  .values([
    { userId: "trait-u1", cardId: `hero-${OSU}`, trait: "mash_master" },
    { userId: "trait-u1", cardId: "pool-plain", trait: null },
  ])
  .returning({ id: userCards.id })

const effectiveOf = async (userCardId: number) => {
  const [row] = await db
    .select({ ...effectiveTraitColumns, userCardId: userCards.id })
    .from(userCards)
    .innerJoin(cards, eq(cards.id, userCards.cardId))
    .where(eq(userCards.id, userCardId))
  return row
}

await test("未认领：生效特质是抽卡掷的，不是认领", async () => {
  const row = await effectiveOf(rolled!.id)
  assert.equal(row?.trait, "mash_master")
  assert.equal(row?.traitVerified, false)
})

await test("认领后：生效特质换成认领的，并标记为本人认领", async () => {
  assert.equal(await db.transaction((tx) => claimTrait(tx, OSU, "pp_farmer", new Date("2026-01-01T00:00:00Z"))), "claimed")
  const row = await effectiveOf(rolled!.id)
  assert.equal(row?.trait, "pp_farmer")
  assert.equal(row?.traitVerified, true)
})

await test("没有认领也没有抽卡特质：生效特质为 null", async () => {
  const [plain] = await db.select({ id: userCards.id }).from(userCards).where(eq(userCards.cardId, "pool-plain"))
  const row = await effectiveOf(plain!.id)
  assert.equal(row?.trait, null)
  assert.equal(row?.traitVerified, false)
})

console.log(`\n${passed} trait-effective tests passed`)
await dropTestDb()
process.exit(0)
