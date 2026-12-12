/**
 * 跨页「前往」的接力：成就页点了签到 / 打歌成就的「前往」，要去的板在任务页上，
 * 先记下来再换页，任务页挂好、那块板画出来之后接着滚过去并闪框；
 * 任务页签到区头的里程碑直链同理，记下成就 id，成就页挂好后把那张卡滚进视野。
 * 只在模块里存一份，取走即清，不写进地址栏（浏览器后退不会重放）
 */
let queuedSlot: string | null = null
let queuedQuest: string | null = null

export function queueSlotJump(slotId: string) {
  queuedSlot = slotId
}

export function takeQueuedSlot(): string | null {
  const slot = queuedSlot
  queuedSlot = null
  return slot
}

export function queueQuestJump(questId: string) {
  queuedQuest = questId
}

export function takeQueuedQuest(): string | null {
  const quest = queuedQuest
  queuedQuest = null
  return quest
}
