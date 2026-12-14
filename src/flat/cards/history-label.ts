// 卡牌流转历史的来源名（对应账本 ledger_entries.source，后端写入处见 apps/api/src 里的 recordLedger）
const HISTORY_SOURCE_LABEL: Record<string, string> = {
  "pack-open": "开包抽出",
  starter: "新手包获得",
  "hero-claim": "神秘问卷觉醒",
  "bind-osu": "绑定 osu! 补发",
  expedition: "远征获得",
  "mail-claim": "邮件领取",
  "mail-auto": "邮件到期自动领取",
  "supply-box": "补给箱获得",
  quest: "任务奖励",
  "sign-in": "签到奖励",
  "market-buy": "市场购入",
  "market-sell": "市场售出",
  "private-trade-in": "私下交易收入",
  "private-trade-out": "私下交易付出",
  "exp-allocate": "经验池灌注",
  breakthrough: "命座突破",
  foil: "精华镀闪",
  "foil-reroll": "重抽全息特效",
  fuse: "吞噬共鸣",
  resonance: "吞噬共鸣",
  "skill-reroll": "洗练技能",
  "sub-job-unlock": "解锁子职业",
  dismantle: "分解销毁",
  "npc-recycle": "回收",
}

export function formatHistoryEntry(source: string, kind: string, delta: number): string {
  if (HISTORY_SOURCE_LABEL[source]) return HISTORY_SOURCE_LABEL[source]
  if (kind === "card" && delta > 0) return `获得卡牌 (${source})`
  if (kind === "card" && delta < 0) return `移出卡牌 (${source})`
  return `${source} (${delta >= 0 ? `+${delta}` : delta})`
}
