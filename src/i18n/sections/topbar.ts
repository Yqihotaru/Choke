import type { SectionDict } from "./types"

/**
 * 【顶栏、设置与头像菜单、导航】扁平外壳的顶栏、导航项、公告入口。
 *
 * 目录：
 *    1. menu.*  设置与头像菜单
 *    2. chrome.*  主题切换
 *    3. shell.*  外壳无障碍
 *    4. notice.*  公告与更新日志
 *    5. nav.*  导航项名称
 *    6. hint.*  导航项副标题
 *    7. more.*  “更多”入口分组
 *    8. topbar.*  顶栏
 *
 * 每条是 "key": { zh, en }，中英文紧挨着改；{name} 是插值占位符，两种语言必须写同样的占位符。
 */
export const topbar = {
  // ───── 1. 设置与头像菜单（menu.*）─────
  "menu.settings": { zh: "设置", en: "Settings" },
  "menu.theme": { zh: "配色", en: "Theme" },
  "menu.themeLight": { zh: "亮色", en: "Light" },
  "menu.themeDark": { zh: "暗色", en: "Dark" },
  "menu.themeSwitchToDark": { zh: "切换到暗色主题", en: "Switch to dark theme" },
  "menu.themeSwitchToLight": { zh: "切换到亮色主题", en: "Switch to light theme" },
  "menu.language": { zh: "语言", en: "Language" },
  "menu.lobbyBg": { zh: "大厅背景", en: "Lobby background" },
  "menu.quality": { zh: "画质", en: "Quality" },
  "menu.qualityAuto": { zh: "自动", en: "Auto" },
  "menu.qualityAutoLow": { zh: "自动（低）", en: "Auto (low)" },
  "menu.qualityAutoHigh": { zh: "自动（高）", en: "Auto (high)" },
  "menu.qualityHigh": { zh: "高", en: "High" },
  "menu.qualityLow": { zh: "低", en: "Low" },
  "menu.qualityTitle": {
    zh: "自动：按设备配置判断，低配设备用低画质（关毛玻璃、闪卡膜和地图动效）",
    en: "Auto: picks by device. Low-end devices use low quality (no frosted glass, foil or map effects)",
  },
  "menu.triangles": { zh: "背景装饰", en: "Background shapes" },
  "menu.trianglesAuto": { zh: "跟随画质（{count} 个）", en: "Follows quality ({count})" },
  "menu.trianglesCount": { zh: "{count} 个", en: "{count}" },
  "menu.trianglesAutoTitle": { zh: "点这里恢复为跟随画质", en: "Click to follow quality again" },
  "menu.trianglesCountLabel": { zh: "背景装饰数量", en: "Background shape count" },
  "menu.triSize": { zh: "装饰大小", en: "Shape size" },
  "menu.triOpacity": { zh: "装饰透明度", en: "Shape opacity" },
  "menu.triAmbient": { zh: "跟随背景配色", en: "Match background tint" },
  "menu.triAmbientTitle": {
    zh: "有多少背景装饰跟随当前背景主色变色",
    en: "How many background shapes follow the background's main colour",
  },
  "menu.fastDock": { zh: "加快悬浮球动画", en: "Faster floating orb" },
  "menu.fastDockTitle": {
    zh: "底部悬浮球展开 / 收起的动画从约 1 秒缩短到 0.28 秒",
    en: "Speeds up the bottom floating orb's expand / collapse from about 1s to 0.28s",
  },
  "menu.on": { zh: "开", en: "On" },
  "menu.off": { zh: "关", en: "Off" },
  "menu.telemetry": { zh: "匿名使用统计", en: "Anonymous usage stats" },
  "menu.telemetryTitle": {
    zh: "匿名统计页面停留和按钮点击，不关联账号、邮箱和 IP；关掉后立即停止上报",
    en: "Anonymously counts page time and button clicks, never linked to your account, email or IP. Turning it off stops reporting immediately",
  },
  "menu.privacy": { zh: "隐私政策", en: "Privacy policy" },
  "menu.sound": { zh: "音效", en: "Sound" },
  "menu.muted": { zh: "关", en: "Muted" },
  "menu.soundOn": { zh: "开", en: "On" },
  "menu.account": { zh: "账号与绑定", en: "Account & linking" },
  "menu.accountShort": { zh: "账号", en: "Account" },
  "menu.more": { zh: "更多入口", en: "More" },
  "menu.desk": { zh: "拟物桌面", en: "Desk view" },
  "menu.logout": { zh: "退出登录", en: "Log out" },
  "menu.avatarLabel": { zh: "{name} 的菜单", en: "{name}'s menu" },
  "menu.bgTune": { zh: "大厅背景微调", en: "Lobby background tuning" },

  // ───── 2. 主题切换（chrome.*）─────
  "chrome.toDark": { zh: "切换到深色", en: "Switch to dark" },
  "chrome.toLight": { zh: "切换到浅色", en: "Switch to light" },

  // ───── 3. 外壳无障碍（shell.*）─────
  "shell.skip": { zh: "跳到主内容", en: "Skip to main content" },

  // ───── 4. 公告与更新日志（notice.*）─────
  "notice.button": { zh: "公告", en: "Notices" },
  "notice.buttonTip": { zh: "公告与更新日志", en: "Notices & changelog" },
  "notice.buttonUnread": { zh: "公告与更新日志，有未读", en: "Notices & changelog, unread" },
  "notice.title": { zh: "公告与更新日志", en: "Notices & Changelog" },
  "notice.issue": { zh: "赛场特刊", en: "Match Special" },
  "notice.pinned": { zh: "PINNED // 置顶通告", en: "PINNED // Notice" },
  "notice.changelog": { zh: "更新日志", en: "Changelog" },
  "notice.versions": { zh: "版本", en: "Versions" },
  "notice.urgent": { zh: "紧急", en: "Urgent" },
  "notice.group.new": { zh: "NEW // 新增内容", en: "NEW // What's new" },
  "notice.group.adjust": { zh: "ADJUST // 体验与平衡", en: "ADJUST // Tuning & balance" },
  "notice.group.fix": { zh: "FIX // 问题修复", en: "FIX // Fixes" },
  "notice.released": { zh: "发布于", en: "Released" },
  "notice.close": { zh: "关闭", en: "Close" },
  "notice.gotIt": { zh: "知道了", en: "Got it" },
  "notice.empty": { zh: "暂时没有公告", en: "No notices yet" },
  "notice.deskEntry": { zh: "赛场通告 & 更新日志", en: "Match notices & changelog" },

  // ───── 5. 导航项名称（nav.*）─────
  "nav.home": { zh: "首页", en: "Home" },
  "nav.expedition": { zh: "远征", en: "Expedition" },
  "nav.packs": { zh: "开包", en: "Packs" },
  "nav.supply": { zh: "补给", en: "Supply" },
  "nav.plantation": { zh: "种植园", en: "Plantation" },
  "nav.album": { zh: "卡册", en: "Album" },
  "nav.deck": { zh: "展示与预设队", en: "Showcase & Preset" },
  "nav.quests": { zh: "任务", en: "Quests" },
  "nav.achievements": { zh: "成就", en: "Achievements" },
  "nav.shop": { zh: "商店", en: "Shop" },
  "nav.codex": { zh: "图鉴", en: "Codex" },
  "nav.market": { zh: "市场", en: "Market" },
  "nav.chat": { zh: "聊天", en: "Chat" },
  "nav.backpack": { zh: "背包", en: "Backpack" },
  "nav.account": { zh: "账号", en: "Account" },
  "nav.more": { zh: "更多", en: "More" },
  "nav.desk": { zh: "拟物桌面", en: "Desk view" },
  "nav.badge.full": { zh: "已满", en: "Full" },
  "nav.badge.ready": { zh: "可领", en: "Ready" },
  "nav.daily": { zh: "今日推歌", en: "Daily song" },

  // ───── 6. 导航项副标题（hint.*）─────
  "hint.home": { zh: "今天能做什么都在这里", en: "Everything you can do today is here" },
  "hint.expedition": { zh: "带上卡组出门闯地图", en: "Take your deck out and clear the maps" },
  "hint.packs": { zh: "开卡包拿新卡", en: "Open packs for new cards" },
  "hint.supply": {
    zh: "离线自动攒物资、选倾向、一键领取",
    en: "Gather supplies offline, pick a focus, claim them all at once",
  },
  "hint.plantation": {
    zh: "种作物、抽鞭子、派打工席，睡前种下，醒来收菜",
    en: "Plant crops, whip them along, assign workers. Plant before bed, harvest in the morning",
  },
  "hint.album": { zh: "看卡、养卡、分解和回收", en: "View, level up, dismantle and recycle cards" },
  "hint.deck": { zh: "首页展示、远征套用与防误删保护", en: "Home showcase, expedition preset & protection" },
  "hint.quests": { zh: "每日签到与今日打歌悬赏", en: "Daily check-in and today's song bounties" },
  "hint.achievements": {
    zh: "成就进度与一次性里程碑奖励",
    en: "Achievement progress and one-time milestone rewards",
  },
  "hint.shop": { zh: "每天每周限购的补给和碎片箱", en: "Daily and weekly limited supplies and shard boxes" },
  "hint.codex": { zh: "全部卡牌和收集进度", en: "All cards and your collection progress" },
  "hint.market": { zh: "和别的玩家买卖卡牌", en: "Buy and sell cards with other players" },
  "hint.chat": { zh: "和其他玩家聊天、加好友", en: "Chat and make friends" },
  "hint.backpack": { zh: "卡包、碎片与经验", en: "Packs, shards and EXP" },
  "hint.account": { zh: "绑定 osu!、签到、退出登录", en: "Link osu!, check in, log out" },
  "hint.more": { zh: "其余的入口", en: "The rest of the entrances" },
  "hint.desk": { zh: "摆满物件的桌面", en: "A desk full of objects" },

  // ───── 7. “更多”入口分组（more.*）─────
  "more.group.daily": { zh: "每日", en: "Daily" },
  "more.group.trade": { zh: "交易与收藏", en: "Trade & collection" },
  "more.group.other": { zh: "其他", en: "Other" },

  // ───── 8. 顶栏（topbar.*）─────
  "topbar.homeAria": { zh: "Choke! 首页", en: "Choke! home" },
  "topbar.expPool": { zh: "经验", en: "EXP" },
  "topbar.expPoolTitle": {
    zh: "经验：{count}（点击前往卡册分配经验）",
    en: "EXP: {count} (click to allocate EXP in the album)",
  },
  "topbar.expPoolEmptyTitle": {
    zh: "经验是空的：点击去补给箱领取",
    en: "Your EXP is empty. Click to claim some from supply crates",
  },
  "topbar.gold": { zh: "金币", en: "Gold" },
  "topbar.goldTitle": { zh: "金币：{count}", en: "Gold: {count}" },
  "topbar.toDesk": { zh: "切换到拟物桌面", en: "Switch to desk view" },
} satisfies SectionDict
