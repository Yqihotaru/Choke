import { CARD_PAGE_SIZE, fetchUserCards, type ApiUserCard } from "@/desk/session/api"

const MAX_FUEL_PAGES = 12

/** 只需一张；按练度由低往高翻，优先消耗最低级的合格同名卡。 */
export async function findConstellationMaterial(
  userId: string,
  card: Pick<ApiUserCard, "id" | "userCardId" | "name" | "rarity" | "cardType">,
  signal?: AbortSignal,
): Promise<{ material: ApiUserCard | null; exhausted: boolean }> {
  for (let page = 0; page < MAX_FUEL_PAGES; page++) {
    const { rows, total } = await fetchUserCards(userId, {
      q: card.name,
      rarity: card.rarity,
      cardType: card.cardType,
      sort: "level",
      order: "asc",
      isProtected: false,
      inExpedition: false,
      limit: CARD_PAGE_SIZE,
      page,
      signal,
    })
    signal?.throwIfAborted()
    const candidates = rows.filter((row) =>
      row.id === card.id && row.userCardId !== card.userCardId && !row.isProtected && !row.locked && !row.listed,
    )
    const first = candidates[0]
    if (first) {
      // 只在已读页的最低等级里优先消耗普通、未收藏的卡。
      const material = candidates.find((row) => row.level === first.level && !row.isFavorite && !row.foil) ?? first
      return { material, exhausted: false }
    }
    if (page * CARD_PAGE_SIZE + rows.length >= total) return { material: null, exhausted: true }
    if (rows.length < CARD_PAGE_SIZE) break
  }
  return { material: null, exhausted: false }
}
