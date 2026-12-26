import type { SectionDict } from "./types"

/**
 * 【通用文案】跨页面共用的按钮、状态、错误提示，以及游戏通用词（元素、职业、阶位）。
 *
 * 目录：
 *    1. common.*  通用按钮与状态
 *    2. util.*  通用小工具（错误、时间）
 *    3. loading.*  加载提示
 *    4. lock.*  功能锁提示
 *    5. rewards.*  奖励通用
 *    6. speaker.*  角色名
 *    7. element.*  元素名
 *    8. job.*  职业名
 *    9. enemyTier.*  敌人阶位
 *
 * 每条是 "key": { zh, en }，中英文紧挨着改；{name} 是插值占位符，两种语言必须写同样的占位符。
 */
export const common = {
  // ───── 1. 通用按钮与状态（common.*）─────
  "common.retry": { zh: "重试", en: "Retry" },
  "common.retrying": { zh: "重试中…", en: "Retrying…" },
  "common.claimAll": { zh: "一键领取", en: "Claim all" },
  "common.claiming": { zh: "领取中…", en: "Claiming…" },
  "common.detail": { zh: "详情", en: "Details" },
  "common.signIn": { zh: "签到", en: "Check in" },
  "common.signingIn": { zh: "签到中…", en: "Checking in…" },
  "common.deck": { zh: "预设队", en: "Preset" },
  "common.supply": { zh: "补给", en: "Supply" },
  "common.codex": { zh: "图鉴", en: "Codex" },
  "common.shop": { zh: "商店", en: "Shop" },
  "common.market": { zh: "市场", en: "Market" },
  "common.close": { zh: "关闭", en: "Close" },
  "common.loadFail": { zh: "读取失败", en: "Failed to load" },
  "common.somethingWrong": { zh: "出了点问题，请稍后再试", en: "Something went wrong. Please try again later." },
  "common.listSep": { zh: "、", en: ", " },

  // ───── 2. 通用小工具（错误、时间）（util.*）─────
  "util.error": { zh: "出了点问题，请稍后再试", en: "Something went wrong. Please try again later." },
  "util.ended": { zh: "已结束", en: "Ended" },
  "util.days": { zh: "{d} 天 {h} 小时", en: "{d}d {h}h" },
  "util.hours": { zh: "{h} 小时 {m} 分", en: "{h}h {m}m" },
  "util.minutes": { zh: "{m} 分钟", en: "{m} min" },

  // ───── 3. 加载提示（loading.*）─────
  "loading.page": { zh: "加载中", en: "Loading…" },

  // ───── 4. 功能锁提示（lock.*）─────
  "lock.account": {
    zh: "{name}要绑定 osu! 账号才能使用，游客只能看",
    en: "{name} needs a linked osu! account. Guests can only browse.",
  },
  "lock.tutorial": { zh: "完成新手引导后解锁{name}", en: "Unlocks {name} after the tutorial" },
  "lock.closed": { zh: "{name}暂未开放", en: "{name} is not open yet" },
  "lock.closedTag": { zh: "暂未开放", en: "Not open yet" },
  "lock.level": { zh: "{name}需要 Lv.{level} 解锁", en: "{name} unlocks at Lv.{level}" },

  // ───── 5. 奖励通用（rewards.*）─────
  "rewards.foil": { zh: "（闪）", en: " (Foil)" },

  // ───── 6. 角色名（speaker.*）─────
  "speaker.aquan": { zh: "阿圈", en: "A-Quan" },
  "speaker.oldk": { zh: "老K", en: "Old K" },
  "speaker.xiaoyu": { zh: "小鱼", en: "Xiaoyu" },
  "speaker.captain": { zh: "队长投影", en: "Captain Projection" },
  "speaker.teammate": { zh: "队友投影", en: "Teammate Projection" },
  "speaker.host": { zh: "房主", en: "Host" },
  "speaker.farmer": { zh: "农场主", en: "Farmer" },
  "speaker.metronome": { zh: "巨像节拍器", en: "Colossus Metronome" },
  "speaker.wraith": { zh: "折返滑条怨灵", en: "Turnback Slider Wraith" },
  "speaker.eclipse": { zh: "蚀拍日蚀", en: "Beat Eclipse" },
  "speaker.afterimage": { zh: "727 的残影", en: "727's Afterimage" },

  // ───── 7. 元素名（element.*）─────
  "element.metal": { zh: "金", en: "Metal" },
  "element.wood": { zh: "木", en: "Wood" },
  "element.earth": { zh: "土", en: "Earth" },
  "element.ice": { zh: "冰", en: "Ice" },
  "element.fire": { zh: "火", en: "Fire" },
  "element.thunder": { zh: "雷", en: "Thunder" },
  "element.light": { zh: "光", en: "Light" },
  "element.dark": { zh: "暗", en: "Dark" },
  "element.physical": { zh: "物", en: "Physical" },

  // ───── 8. 职业名（job.*）─────
  "job.tank": { zh: "坦克", en: "Tank" },
  "job.warrior": { zh: "战士", en: "Warrior" },
  "job.mage": { zh: "法师", en: "Mage" },
  "job.support": { zh: "辅助", en: "Support" },

  // ───── 9. 敌人阶位（enemyTier.*）─────
  "enemyTier.normal": { zh: "普通", en: "Normal" },
  "enemyTier.elite": { zh: "精英", en: "Elite" },
  "enemyTier.boss": { zh: "首领", en: "Boss" },
} satisfies SectionDict
