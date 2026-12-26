import type { SectionDict } from "./types"

/**
 * 【商店】每日 / 每周限购的补给与盲盒。
 *
 * 目录：
 *    1. shop.*  商店
 *
 * 每条是 "key": { zh, en }，中英文紧挨着改；{name} 是插值占位符，两种语言必须写同样的占位符。
 */
export const shop = {
  // ───── 1. 商店（shop.*）─────
  "shop.title": { zh: "商店", en: "Shop" },
  "shop.note": {
    zh: "买到的东西都是绑定的。",
    en: "Everything bought here is bound.",
  },
  "shop.loading": { zh: "正在读取货架……", en: "Loading shelves…" },
  "shop.loadFail": { zh: "货架取不回来，请稍后再试", en: "Couldn't load the shelves. Please try again later." },
  "shop.empty": { zh: "货架上现在没有东西。", en: "Nothing on the shelves right now." },
  "shop.shelf.supply": { zh: "日常补给", en: "Daily Supply" },
  "shop.shelf.gamble": { zh: "碎片博弈", en: "Shard Gamble" },
  "shop.shelf.pity": { zh: "碎片保底", en: "Shard Guarantee" },
  "shop.reset.daily": { zh: "每天 4:00 重置", en: "Resets daily at 4:00" },
  "shop.reset.weekly": { zh: "每周一 4:00 重置", en: "Resets Mondays at 4:00" },
  "shop.reset.monthly": { zh: "每月 1 日 4:00 重置", en: "Resets on the 1st at 4:00" },
  "shop.resetLeft": { zh: "{rule} · 还有 {left}", en: "{rule} · {left} left" },
  "shop.resetRolling": { zh: "{rule} · 正在换新一轮", en: "{rule} · refreshing" },
  "shop.period.daily": { zh: "今日", en: "Today" },
  "shop.period.weekly": { zh: "本周", en: "This week" },
  "shop.period.monthly": { zh: "本月", en: "This month" },
  "shop.buying": { zh: "购买中…", en: "Buying…" },
  "shop.buy": { zh: "购买", en: "Buy" },
  "shop.soldOut": { zh: "已售罄", en: "Sold out" },
  "shop.qtyAria": { zh: "购买数量", en: "Quantity" },
  "shop.qtyLess": { zh: "减少数量", en: "Decrease quantity" },
  "shop.qtyMore": { zh: "增加数量", en: "Increase quantity" },
  "shop.coinsShort": { zh: "金币不够", en: "Not enough coins" },
  "shop.essenceShort": { zh: "闪卡精华不够", en: "Not enough foil essence" },
  "shop.itemShort": { zh: "{name} 不够", en: "Not enough {name}" },
  "shop.gained": { zh: "获得：{text}", en: "Received: {text}" },
  "shop.bought": { zh: "买到了：{text}", en: "Bought: {text}" },
  "shop.coins": { zh: "金币", en: "Coins" },
  "shop.essence": { zh: "闪卡精华", en: "Foil Essence" },
  "shop.expPool": { zh: "经验", en: "EXP" },
  "shop.shardsOnHand": { zh: "手上的碎片", en: "Shards on hand" },
  "shop.oddsHint": { zh: "每次随机开出下面其中一项", en: "Each draw gives one of the items below" },
  "shop.focus.aria": { zh: "钱包与重置情报", en: "Wallet and reset times" },
  "shop.focus.wallet": { zh: "钱包", en: "Wallet" },
  "shop.focus.reset": { zh: "重置情报", en: "Reset times" },
} satisfies SectionDict
