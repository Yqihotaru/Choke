import type { SectionDict } from "./types"

/**
 * 【战斗】战斗界面的提示与错误。
 *
 * 目录：
 *    1. fight.*  战斗
 *    2. result.*  战斗结算
 *
 * 每条是 "key": { zh, en }，中英文紧挨着改；{name} 是插值占位符，两种语言必须写同样的占位符。
 */
export const battle = {
  // ───── 1. 战斗（fight.*）─────
  "fight.resyncGone": {
    zh: "服务端已经没有这场战斗了，请返回地图重新进入",
    en: "The server no longer has this battle. Go back to the map and re-enter.",
  },
  "fight.resynced": {
    zh: "操作和服务端进度对不上，已按服务端的进度恢复",
    en: "Your actions didn't match the server's progress, so it was restored from the server.",
  },
  "fight.gone": {
    zh: "这场战斗在服务器上已经不存在，请返回地图重新进入",
    en: "This battle no longer exists on the server. Go back to the map and re-enter.",
  },
  "fight.syncing": {
    zh: "正在同步服务器进度，稍等一下再出招",
    en: "Syncing with the server. Wait a moment before acting.",
  },
  "fight.unsaved": {
    zh: "有操作还没保存到服务器，先点上方横幅的「重试上传」",
    en: "Some actions aren't saved yet. Tap \"Retry upload\" in the banner above first.",
  },
  "fight.exitLabel": { zh: "返回地图", en: "Back to map" },
  "fight.unsavedTitle": { zh: "操作未保存", en: "Actions not saved" },
  "fight.stateBad": { zh: "战斗状态异常", en: "Battle state error" },
  "fight.pendingSteps": { zh: "（还有 {n} 步没传到服务器）", en: " ({n} steps not uploaded yet)" },
  "fight.retryUpload": { zh: "重试上传", en: "Retry upload" },
  "fight.continue": { zh: "继续前进", en: "Continue" },
  "fight.missingCards": {
    zh: "出征卡池缺少 {n} 张阵容卡，本地局面可能和服务端不一致。",
    en: "The squad pool is missing {n} lineup cards, so the local board may not match the server.",
  },
  "fight.missingHint": {
    zh: "请返回地图后重新进入这场战斗；如果仍然出现，请刷新页面。",
    en: "Go back to the map and re-enter this battle. If it still happens, refresh the page.",
  },
  "fight.loading": { zh: "正在载入战斗舞台…", en: "Loading battle stage…" },
  "fight.leaveTitle": { zh: "离开战斗？", en: "Leave battle?" },
  "fight.leaveBody": {
    zh: "有几步操作还没存到服务端。现在离开会丢掉这些操作。",
    en: "Some actions haven't been saved to the server yet. Leaving now will discard them.",
  },
  "fight.stay": { zh: "继续战斗", en: "Keep fighting" },
  "fight.leave": { zh: "确认离开", en: "Leave" },
  "fight.lootCoins": { zh: "金币", en: "Coins" },
  "fight.lootExpPool": { zh: "经验池", en: "EXP Pool" },
  "fight.lootCardExp": { zh: "出战卡经验", en: "Squad EXP" },

  // ───── 2. 战斗结算（result.*）─────
  "result.won": { zh: "讨伐胜利", en: "Victory" },
  "result.lost": { zh: "讨伐失败", en: "Defeat" },
  "result.sub.won": { zh: "{name} · 第 {n} 回合击破", en: "{name} · Beaten on turn {n}" },
  "result.sub.fled": { zh: "{name} · 第 {n} 回合撤退", en: "{name} · Fled on turn {n}" },
  "result.sub.lost": { zh: "{name} · 第 {n} 回合倒下", en: "{name} · Fell on turn {n}" },
  "result.saving": { zh: "正在记录战果", en: "Saving result" },
  "result.star.fast": { zh: "速通", en: "Swift" },
  "result.star.noDown": { zh: "无伤", en: "Unbroken" },
  "result.star.lean": { zh: "高效", en: "Efficient" },
  "result.star.turns": { zh: "{n} / {max} 回合", en: "{n} / {max} turns" },
  "result.star.ap": { zh: "{n} / {max} AP", en: "{n} / {max} AP" },
  "result.star.downs": { zh: "{n} 倒地", en: "{n} downed" },
  "result.star.over": { zh: "{progress}，超 {n}", en: "{progress}, {n} over" },
  "result.share": { zh: "占全队 {pct}", en: "{pct} of team" },
  "result.best": { zh: "最高一击 {n}", en: "Best hit {n}" },
  "result.loot": { zh: "本场奖励", en: "Battle rewards" },
  "result.runTotal": { zh: "本趟 {n}", en: "Run {n}" },
  "result.damage": { zh: "出战伤害", en: "Damage" },
  "result.teamTotal": { zh: "全队 {n}", en: "Team {n}" },
  "result.other": { zh: "其他", en: "Other" },
  "result.maxCombo": { zh: "最高连击", en: "Max combo" },
  "result.hpLeft": { zh: "剩余血量", en: "HP left" },
  "result.taken": { zh: "承受伤害", en: "Damage taken" },
  "result.weakDamage": { zh: "弱点伤害", en: "Weakness" },
  "result.enemyLeft": { zh: "敌人还剩", en: "Enemy HP left" },
  "result.weak": { zh: "弱点是{names}", en: "Weak to {names}" },
  "result.weakWithBench": { zh: "弱点是{names}，替补里有 {n} 张能打", en: "Weak to {names} · {n} on the bench can hit it" },
  "result.weakUnknown": { zh: "弱点还没揭开", en: "Weakness not revealed yet" },
  "result.changeLineup": { zh: "换阵再打", en: "Change lineup" },
  "result.retry": { zh: "重试本战", en: "Retry battle" },
  "result.replay": { zh: "重打本战", en: "Replay" },
  "result.replayNote": { zh: "退回本场奖励", en: "gives back its rewards" },
  "result.settle": { zh: "结算离开", en: "Settle" },
  "result.settleNote": { zh: "带走已得奖励", en: "keep rewards" },
  "result.abandon": { zh: "放弃远征", en: "Abandon" },
  "result.abandonNote": { zh: "清空奖励", en: "lose rewards" },
  "result.again": { zh: "再来一场", en: "Play again" },
  "result.back": { zh: "返回{name}", en: "Back to {name}" },
} satisfies SectionDict
