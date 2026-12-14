import { and, eq, isNull, sql } from "drizzle-orm"

import { battlePowerOf } from "@choke/shared/battle/types"
import { HERO_ROLL_BP } from "@choke/shared/config"
import { chipPowerBonus, subStatTotals, type ChipSnapshot } from "@choke/shared/mod-chips/rules"
import { isHeroCardId } from "@choke/shared/progression"
import { cardSkillsFromRefs } from "@choke/shared/skills"
import type { CardFaceData, Job, Rarity } from "@choke/shared/types"

import { CARD_TYPES } from "./card-types"
import { db } from "./db/client"
import { cards, userCards } from "./db/schema"
import { equippedChipsSql } from "./mod-chips/service"
import { loadResonanceTotalBp } from "./resonance"
import { effectiveTraitColumns } from "./traits/effective"

const BATCH = 500

/**
 * 补算某个用户 bp 为 NULL 的卡的战力。
 * 战力的输入变了，数据库触发器（migrations/0036）会把 bp 置 NULL；公式在 shared 里，数据库不重复实现。
 * 批内先 for update 锁住这些卡：并发的升级、换芯片要等这一批写完才能把 bp 重新置 NULL，不会被我们的旧值盖掉。
 */
export async function ensureUserCardBp(userId: string): Promise<void> {
  for (;;) {
    const done = await db.transaction(async (tx) => {
      const stale = await tx
        .select({
          userCardId: userCards.id,
          id: cards.id,
          cardType: cards.cardType,
          rarity: cards.rarity,
          job: cards.job,
          subJob: userCards.subJob,
          level: userCards.level,
          constellation: userCards.constellation,
          rollBp: userCards.rollBp,
          skillRefs: userCards.skillRefs,
          trait: effectiveTraitColumns.trait,
          chips: equippedChipsSql,
        })
        .from(userCards)
        .innerJoin(cards, eq(cards.id, userCards.cardId))
        .where(and(eq(userCards.userId, userId), isNull(userCards.bp)))
        .limit(BATCH)
        .for("update", { of: userCards })
      if (stale.length === 0) return true

      const hasHero = stale.some((row) => row.cardType === CARD_TYPES.hero || isHeroCardId(row.id))
      const heroResonanceBp = hasHero ? await loadResonanceTotalBp(tx, userId) : undefined

      const values = sql.join(
        stale.map((row) => {
          const isHero = row.cardType === CARD_TYPES.hero || isHeroCardId(row.id)
          const chips = (row.chips as ChipSnapshot[] | null) ?? []
          const bp = battlePowerOf({
            isHero,
            rarity: row.rarity as Rarity,
            job: row.job as Job,
            subJob: row.subJob,
            level: row.level,
            constellation: row.constellation,
            rollBp: isHero ? HERO_ROLL_BP : row.rollBp,
            mods: chips.map((c) => c.kind),
            chipPower: chipPowerBonus(chips),
            ...(chips.length > 0 ? { chipSubs: subStatTotals(chips) } : {}),
            skills: cardSkillsFromRefs(row.skillRefs ?? []),
            resonance: isHero ? heroResonanceBp : undefined,
            trait: row.trait,
          } as CardFaceData)
          return sql`(${row.userCardId}::int, ${bp}::int)`
        }),
        sql`, `,
      )
      await tx.execute(
        sql`update user_cards set bp = v.bp from (values ${values}) as v(id, bp) where user_cards.id = v.id`,
      )
      return stale.length < BATCH
    })
    if (done) return
  }
}
