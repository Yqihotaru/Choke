import { saveDeck, type ApiDeck } from "@/desk/session/api"

import { createDeckSaves } from "./deckSave"

export const readDeck = (deck: ApiDeck) => ({
  slots: deck.slots.map(({ card }) => card?.userCardId ?? null),
  updatedAt: deck.updatedAt,
})

export const deckSaves = createDeckSaves(async (userId, slots, expectedSlots) =>
  readDeck(await saveDeck(userId, slots, expectedSlots))
)
