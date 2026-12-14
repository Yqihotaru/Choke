import { useQuestsFor } from "@/desk/panels/quests/store"
import { useFlat } from "@/flat/context"
import { featureLockHint } from "@/tutorial/unlocks"

export { refreshQuests, refreshQuestsUnlessPending } from "@/desk/panels/quests/store"

export function useQuests() {
  const { user, progress } = useFlat()
  return useQuestsFor(featureLockHint("quests", progress) === null ? user.id : null)
}
