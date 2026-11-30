import { and, eq } from "drizzle-orm"

import { db } from "./db/client"
import { mapClears } from "./db/schema"

export const PROLOGUE_MAP_ID = "story-prologue"

/** 序章有通关记录就算通过。神秘卡包、教程的序章步骤都用它判断 */
export async function isPrologueCleared(conn: Pick<typeof db, "select">, userId: string) {
  const [row] = await conn
    .select({ clears: mapClears.clears })
    .from(mapClears)
    .where(and(eq(mapClears.userId, userId), eq(mapClears.mapId, PROLOGUE_MAP_ID)))
    .limit(1)
  return (row?.clears ?? 0) > 0
}
