import type { SectionDict } from "./types"

/**
 * 【拟物桌面】桌面界面的全部文案，按桌面模块分区。
 *
 * 目录：
 *    1. desk.page.*  桌面主页面（DeskPage）
 *    2. desk.hud.*  桌面外壳与面板容器
 *    3. desk.login.*  桌面登录
 *    4. desk.opening.*  开包动画
 *    5. desk.expedition.*  远征（准备、地图、途中、结算）
 *    6. desk.cards.*  卡册、卡组、背包、图鉴、卡牌详情
 *    7. desk.battle.*  远征面板与战斗入口
 *    8. desk.quests.*  任务与签到
 *    9. desk.player.*  玩家资料
 *   10. desk.session.*  会话与接口错误提示
 *   11. desk.lib.*  桌面物件与公共工具
 *   12. desk.mail.*  邮件
 *   13. desk.shell.*  桌面外壳
 *   14. desk.shop.*  商店
 *   15. desk.ui.*  通用控件
 *
 * 邀请函（InviteLetter）的文案在 tutorial.ts 的 Step 1 区块（tutorial.invite.*），不在这里。
 * 每条是 "key": { zh, en }，中英文紧挨着改；{name} 是插值占位符，两种语言必须写同样的占位符。
 */
export const desk = {
  // ───── 1. 桌面主页面（DeskPage）（desk.page.*）─────
  // DeskPage.tsx
  "desk.page.starterPackReissued": {
    zh: "已补发 1 个新手卡包",
    en: "1 starter pack re-issued",
  },
  "desk.page.starterPackFailed": {
    zh: "新手卡包领取失败，请重试",
    en: "Couldn't claim the starter pack, please retry",
  },
  "desk.page.tutorialSkipped": {
    zh: "已跳过教程 · 等级补到 Lv.3，正在前往扁平主界面…",
    en: "Tutorial skipped · Level raised to Lv.3, heading to the flat view…",
  },
  "desk.page.warmupDone": {
    zh: "新手热身完成，正在前往扁平主界面…",
    en: "Warm-up done, heading to the flat view…",
  },
  "desk.page.tutorialSyncFailed": {
    zh: "同步教程进度失败，请稍后重试",
    en: "Couldn't sync tutorial progress, please try again later",
  },
  "desk.page.deskRefreshFailed": {
    zh: "桌面卡牌刷新失败，请刷新重试",
    en: "Couldn't refresh the desk cards, please reload and try again",
  },
  "desk.page.dealtToDeskCount": {
    zh: "已发到桌面 ×{length}",
    en: "Dealt to the desk ×{length}",
  },
  "desk.page.packOnDeskTear": {
    zh: "{short}卡包 · 已放到桌面，点一下撕开",
    en: "{short} pack · Placed on the desk, tap to tear it open",
  },
  "desk.page.fetchPackFailed": {
    zh: "取卡包失败",
    en: "Couldn't get the pack",
  },
  "desk.page.cardPlacedOnDesk": {
    zh: "{name} · 已放到桌面",
    en: "{name} · Placed on the desk",
  },
  "desk.page.savedToAlbum": {
    zh: "已收入卡册",
    en: "Added to album",
  },
  "desk.page.cardsToAlbumCount": {
    zh: "{length} 张卡收入卡册",
    en: "Cards added to album: {length}",
  },
  "desk.page.packsReturnedCount": {
    zh: "{returned} 个卡包放回背包",
    en: "Packs returned to bag: {returned}",
  },
  "desk.page.packsReturnFailedCount": {
    zh: "{failed} 个卡包放回失败，留在桌面",
    en: "Packs that couldn't be returned and stay on the desk: {failed}",
  },
  "desk.page.loginFirst": {
    zh: "请先登录（osu! 或游客）",
    en: "Please log in first (osu! or guest)",
  },
  "desk.page.starterPackNotReady": {
    zh: "没能准备好新手卡包，请再按一次发牌机重试",
    en: "Couldn't prepare the starter pack, press the dealer again to retry",
  },
  "desk.page.noPacksToDeal": {
    zh: "背包里没有可发的卡包",
    en: "No packs in your bag to deal",
  },
  "desk.page.packDealtToDesk": {
    zh: "{label} · 卡包已发到桌面",
    en: "{label} · Pack dealt to the desk",
  },
  "desk.page.dealPackFailed": {
    zh: "发卡包失败，请重试",
    en: "Couldn't deal the pack, please retry",
  },
  "desk.page.loginPackStays": {
    zh: "请先登录，卡包留在桌面",
    en: "Please log in first. The pack stays on the desk",
  },
  "desk.page.packTakenBack": {
    zh: "卡包已从桌面收回",
    en: "Pack taken back from the desk",
  },
  "desk.page.packReturnedToBag": {
    zh: "卡包已放回背包",
    en: "Pack returned to your bag",
  },
  "desk.page.returnFailedStays": {
    zh: "放回失败，卡包留在桌面",
    en: "Couldn't return it, the pack stays on the desk",
  },
  "desk.page.dragToAlbumHint": {
    zh: "把卡拖到卡册上，就能收回卡册",
    en: "Drag a card onto the album to put it back",
  },
  "desk.page.objectPutAway": {
    zh: "{thing}收进了抽屉",
    en: "{thing} put away in the drawer",
  },
  "desk.page.localCardNoExpedition": {
    zh: "这张是本地的旧卡，不能带去远征",
    en: "This is an old local card and can't go on an expedition",
  },
  "desk.page.cardNotInAlbum": {
    zh: "这张卡已经不在卡册里了",
    en: "This card is no longer in your album",
  },
  "desk.page.cardDetailFailed": {
    zh: "卡牌详情读取失败",
    en: "Couldn't load card details",
  },
  "desk.page.noPackInBag": {
    zh: "背包里没有{label}",
    en: "No {label} in your bag",
  },
  "desk.page.deskPackExpired": {
    zh: "这个桌面卡包已经失效，已移除，已开出的卡请到卡册查看",
    en: "This desk pack has expired and was removed. Check your album for the cards already opened",
  },
  "desk.page.openPackFailed": {
    zh: "开包失败",
    en: "Couldn't open the pack",
  },
  "desk.page.packStaysOnDesk": {
    zh: "{message}，卡包先留在桌面，可以再点一次",
    en: "{message}. The pack stays on the desk, you can tap it again",
  },
  "desk.page.cardsInAlbumCheck": {
    zh: "{err}，卡已收入卡册，请到卡册查看",
    en: "{err}. The cards were added to your album, check it there",
  },
  "desk.page.albumAddedCount": {
    zh: "已收入卡册 ×{length}",
    en: "Added to album ×{length}",
  },
  "desk.page.openNextFailed": {
    zh: "继续开包失败",
    en: "Couldn't open the next pack",
  },
  "desk.page.packBackToBag": {
    zh: "{message}，卡包已退回背包",
    en: "{message}. The pack was returned to your bag",
  },
  "desk.page.packAlreadyOpened": {
    zh: "这个卡包已经开启，请到卡册查看",
    en: "This pack has already been opened, check your album",
  },
  "desk.page.packOnDeskReopen": {
    zh: "{message}，卡包已放到桌面，可以再点开",
    en: "{message}. The pack is on the desk, tap it to open again",
  },
  "desk.page.browseOnlyLink": {
    zh: "{name}，仅可浏览，绑定 osu! 后才能买卖",
    en: "{name}, browse only. Link osu! to buy and sell",
  },
  "desk.page.noticesAvailable": {
    zh: "{name}，{questBadge} 张告示可以撕",
    en: "{name}, notices you can tear off: {questBadge}",
  },
  "desk.page.newArenaNotice": {
    zh: "{name}，有新的赛场通告",
    en: "{name}, new arena notice",
  },
  "desk.page.cardFallback": {
    zh: "卡牌",
    en: "Card",
  },
  "desk.page.confirmResetHint": {
    zh: "再点一次「确认重置」，桌上的东西会回到初始位置",
    en: "Tap “Confirm reset” again and everything on the desk goes back to its starting spot",
  },
  "desk.page.deskResetKeptPacks": {
    zh: "桌面已重置 · {kept} 个卡包还在桌上，可放回背包",
    en: "Desk reset · Packs still on the desk: {kept}, you can return them to your bag",
  },
  "desk.page.deskReset": {
    zh: "桌面已重置",
    en: "Desk reset",
  },
  "desk.page.zoomGroup": {
    zh: "界面大小",
    en: "UI size",
  },
  "desk.page.zoomOut": {
    zh: "界面缩小",
    en: "Zoom out",
  },
  "desk.page.zoomAutoFit": {
    zh: "界面大小（已按窗口自动适配），点一下恢复 100%",
    en: "UI size (auto-fitted to the window), click to reset to 100%",
  },
  "desk.page.zoomIn": {
    zh: "界面放大",
    en: "Zoom in",
  },
  "desk.page.themeDarkBtn": {
    zh: "☾ 暗色",
    en: "☾ Dark",
  },
  "desk.page.themeLightBtn": {
    zh: "☀ 亮色",
    en: "☀ Light",
  },
  "desk.page.mute": {
    zh: "静音",
    en: "Mute",
  },
  "desk.page.mutedClickRestore": {
    zh: "音效已静音，点一下恢复",
    en: "Sound is muted, click to restore",
  },
  "desk.page.quickStash": {
    zh: "快速收卡",
    en: "Quick stash",
  },
  "desk.page.confirmReset": {
    zh: "确认重置",
    en: "Confirm reset",
  },
  "desk.page.resetDesk": {
    zh: "重置桌面",
    en: "Reset desk",
  },
  "desk.page.mail": {
    zh: "邮件",
    en: "Mail",
  },
  "desk.page.mailPendingAria": {
    zh: "邮件，{mailBadge} 封待处理",
    en: "Mail, {mailBadge} pending",
  },
  "desk.page.flatMode": {
    zh: "扁平模式",
    en: "Flat mode",
  },
  "desk.page.dropRelease": {
    zh: "松开",
    en: "Release",
  },
  "desk.page.dropPlaceOnDesk": {
    zh: "放到桌面",
    en: "Place on desk",
  },
  "desk.page.themeHint": {
    zh: "当前：{mode}模式{system} · 点击切换{next}（账号设置里可改回跟随系统）",
    en: "Current: {mode} mode{system} · Click to switch to {next} (you can set it back to follow the system in account settings)",
  },
  "desk.page.themeFollowSystem": {
    zh: "（跟随系统）",
    en: " (follows system)",
  },

  // ───── 2. 桌面外壳与面板容器（desk.hud.*）─────
  // hud/DeskPanels.tsx
  "desk.hud.statusLocked": {
    zh: "未解锁",
    en: "Locked",
  },
  "desk.hud.notUnlocked": {
    zh: "{label}还没解锁",
    en: "{label} isn't unlocked yet",
  },
  // hud/DeskStage.tsx
  "desk.hud.closeTagAria": {
    zh: "关闭{tag}",
    en: "Close {tag}",
  },
  "desk.hud.closeEsc": {
    zh: "关闭（Esc）",
    en: "Close (Esc)",
  },
  // hud/HudLogin.tsx
  "desk.hud.loginOsu": {
    zh: "用 osu! 登录",
    en: "Log in with osu!",
  },
  // hud/HudPanel.tsx
  "desk.hud.dragHint": {
    zh: "按住拖动",
    en: "Hold to drag",
  },
  "desk.hud.closeAria": {
    zh: "关闭",
    en: "Close",
  },
  // hud/HudSelect.tsx
  "desk.hud.searchPlaceholder": {
    zh: "输入以查找…",
    en: "Type to search…",
  },
  "desk.hud.pickedMany": {
    zh: "{label} 等 {length} 个",
    en: "{label} etc. ({length})",
  },
  "desk.hud.searchAria": {
    zh: "查找{label}",
    en: "Search {label}",
  },
  "desk.hud.noResults": {
    zh: "没有找到",
    en: "Nothing found",
  },

  // ───── 3. 桌面登录（desk.login.*）─────
  // login/EmailAuthForm.tsx
  "desk.login.tabsAria": {
    zh: "邮箱登录或注册",
    en: "Log in or sign up with email",
  },
  "desk.login.tabLogin": {
    zh: "登录",
    en: "Log in",
  },
  "desk.login.tabRegister": {
    zh: "注册",
    en: "Sign up",
  },
  "desk.login.nicknameOptional": {
    zh: "昵称（可选）",
    en: "Nickname (optional)",
  },
  "desk.login.nicknamePlaceholder": {
    zh: "不填就用邮箱前缀",
    en: "Defaults to your email prefix",
  },
  "desk.login.emailLabel": {
    zh: "邮箱",
    en: "Email",
  },
  "desk.login.passwordLabel": {
    zh: "密码",
    en: "Password",
  },
  "desk.login.passwordHint": {
    zh: "至少 8 位",
    en: "At least 8 characters",
  },
  "desk.login.registering": {
    zh: "注册中…",
    en: "Signing up…",
  },
  "desk.login.loggingIn": {
    zh: "登录中…",
    en: "Logging in…",
  },
  "desk.login.registerAndEnter": {
    zh: "注册并进入",
    en: "Sign up and enter",
  },
  // login/useEmailAuth.ts
  "desk.login.loginFailed": {
    zh: "登录失败",
    en: "Login failed",
  },

  // ───── 4. 开包动画（desk.opening.*）─────
  // opening/PackArt.tsx
  "desk.opening.packArtLabel": {
    zh: "卡包",
    en: "Pack",
  },
  // opening/PackOpener.tsx
  "desk.opening.dropHere": {
    zh: "拖到这里",
    en: "Drop here",
  },
  "desk.opening.singleToDesk": {
    zh: "单张放到桌面",
    en: "Single card goes to the desk",
  },
  "desk.opening.saveToAlbum": {
    zh: "存入卡册",
    en: "Save to album",
  },
  "desk.opening.allToDesk": {
    zh: "全部放到桌面",
    en: "Put all on the desk",
  },
  "desk.opening.openAnother": {
    zh: "再开一包",
    en: "Open another pack",
  },
  "desk.opening.keepOpening": {
    zh: "继续开包（剩余 {remaining} 包）",
    en: "Keep opening ({remaining} packs left)",
  },
  // opening/cards.ts
  "desk.opening.cardInfoFailed": {
    zh: "卡牌信息加载失败",
    en: "Failed to load card info",
  },

  // ───── 5. 远征（准备、地图、途中、结算）（desk.expedition.*）─────
  // expedition/ActiveExpeditionBanner.tsx
  "desk.expedition.threat": {
    zh: "威胁",
    en: "Threat",
  },
  "desk.expedition.tierN": {
    zh: "{tier} 档",
    en: "Tier {tier}",
  },
  // expedition/ChapterAccordion.tsx
  "desk.expedition.kindMain": {
    zh: "主线",
    en: "Main",
  },
  "desk.expedition.kindDaily": {
    zh: "日常",
    en: "Daily",
  },
  "desk.expedition.kindWeekly": {
    zh: "周常",
    en: "Weekly",
  },
  "desk.expedition.kindSeason": {
    zh: "赛季",
    en: "Season",
  },
  "desk.expedition.prevChapter": {
    zh: "上一章节",
    en: "Previous chapter",
  },
  "desk.expedition.chapterListAria": {
    zh: "远征章节列表",
    en: "Expedition chapters",
  },
  "desk.expedition.locked": {
    zh: "未解锁",
    en: "Locked",
  },
  "desk.expedition.firstClearDone": {
    zh: "已首通",
    en: "First clear done",
  },
  "desk.expedition.available": {
    zh: "可挑战",
    en: "Available",
  },
  "desk.expedition.firstClearTimes": {
    zh: "已首通 · 共 {clears} 次",
    en: "First clear done · {clears} clears in total",
  },
  "desk.expedition.firstClearRewardPending": {
    zh: "首通奖励待领取",
    en: "First-clear reward ready to claim",
  },
  "desk.expedition.periodTimeLeft": {
    zh: "本期还剩 {endsAt}",
    en: "{endsAt} left this period",
  },
  "desk.expedition.objectiveProgress": {
    zh: "通关目标完成进度",
    en: "Clear objective progress",
  },
  "desk.expedition.objectives": {
    zh: "目标",
    en: "Objectives",
  },
  "desk.expedition.team": {
    zh: "队伍",
    en: "Team",
  },
  "desk.expedition.deckAndSlots": {
    zh: "{deckSize}人 · {maxSlots}上场",
    en: "{deckSize} cards · {maxSlots} in play",
  },
  "desk.expedition.battles": {
    zh: "战斗",
    en: "Battles",
  },
  "desk.expedition.fightsCount": {
    zh: "{fights}场",
    en: "{fights} battles",
  },
  "desk.expedition.clears": {
    zh: "通关",
    en: "Clears",
  },
  "desk.expedition.clearsCount": {
    zh: "{clears}次",
    en: "{clears} times",
  },
  "desk.expedition.cantSetOut": {
    zh: "暂时不能出征",
    en: "Can't set out right now",
  },
  "desk.expedition.ongoingBlocked": {
    zh: "已有进行中的远征，请先继续或结算后再开启新远征",
    en: "You already have an expedition in progress. Continue or settle it before starting a new one",
  },
  "desk.expedition.prepHint": {
    zh: "点击「出征准备」配置卡组与远征点数分配",
    en: "Click “Prepare expedition” to set up your deck and expedition points",
  },
  "desk.expedition.notUnlockedYet": {
    zh: "尚未解锁",
    en: "Not unlocked yet",
  },
  "desk.expedition.finishOngoingFirst": {
    zh: "先处理进行中的远征",
    en: "Finish the ongoing expedition first",
  },
  "desk.expedition.prepareExpedition": {
    zh: "出征准备",
    en: "Prepare expedition",
  },
  "desk.expedition.nextChapter": {
    zh: "下一章节",
    en: "Next chapter",
  },
  "desk.expedition.chapterKeyHint": {
    zh: "{selectedIndex} / {length} · 使用左右方向键切换章节",
    en: "{selectedIndex} / {length} · Use the left and right arrow keys to switch chapters",
  },
  // expedition/Fight.tsx
  "desk.expedition.tierElite": {
    zh: "精英",
    en: "Elite",
  },
  // expedition/LineupPicker.tsx
  "desk.expedition.deploying": {
    zh: "出战中……",
    en: "Deploying…",
  },
  "desk.expedition.needMore": {
    zh: "还差 {left} 张",
    en: "Need {left} more",
  },
  "desk.expedition.enterBattle": {
    zh: "进入战斗（{toLocaleString} / {toLocaleString2} HP）",
    en: "Enter battle ({toLocaleString} / {toLocaleString2} HP)",
  },
  "desk.expedition.backToMapShort": {
    zh: "‹ 回地图",
    en: "‹ Back to map",
  },
  "desk.expedition.lineupTitle": {
    zh: "战前布阵",
    en: "Pre-battle lineup",
  },
  "desk.expedition.lineupHeader": {
    zh: "从 {length} 张出征卡里选 {slots} 张上场，其余 {benchCount} 张进替补。",
    en: "Pick {slots} of your {length} squad cards to play. The other {benchCount} go to the bench.",
  },
  "desk.expedition.matchupAria": {
    zh: "敌我开场对峙情报",
    en: "Opening matchup intel",
  },
  "desk.expedition.allyEyebrow": {
    zh: "我方开场 · 随阵容实时算",
    en: "Our opening state · live with your lineup",
  },
  "desk.expedition.apCap": {
    zh: "AP 上限 {apMax}",
    en: "AP cap {apMax}",
  },
  "desk.expedition.dragToSlotsFirst": {
    zh: "先把卡拖到上场槽",
    en: "Drag cards into the slots first",
  },
  "desk.expedition.allyHpAria": {
    zh: "我方开场生命",
    en: "Our opening HP",
  },
  "desk.expedition.squadPower": {
    zh: "上场战力",
    en: "Squad power",
  },
  "desk.expedition.noKnownWeakness": {
    zh: "对手没有公开弱点，按职业和爆发自由配。",
    en: "The enemy has no known weaknesses. Build freely by job and burst.",
  },
  "desk.expedition.coversWeakness": {
    zh: "✓ 已覆盖弱点：{join}",
    en: "✓ Covers enemy weakness: {join}",
  },
  "desk.expedition.missingWeakness": {
    zh: "还没带上弱点属性（{join}）",
    en: "No weakness element brought yet ({join})",
  },
  "desk.expedition.threatMult": {
    zh: "威胁 {hpMult}",
    en: "Threat {hpMult}",
  },
  "desk.expedition.knownWeakness": {
    zh: "公开弱点",
    en: "Known weakness",
  },
  "desk.expedition.none": {
    zh: "无",
    en: "None",
  },
  "desk.expedition.hiddenWeaknesses": {
    zh: "另有 {length} 个隐藏弱点",
    en: "{length} more hidden weaknesses",
  },
  "desk.expedition.lineupAria": {
    zh: "上场阵容",
    en: "Lineup",
  },
  "desk.expedition.inPlay": {
    zh: "上场",
    en: "In play",
  },
  "desk.expedition.orderIsSlotOrder": {
    zh: "· 顺序就是槽位顺序",
    en: "· Order is slot order",
  },
  "desk.expedition.emptySlot": {
    zh: "空槽",
    en: "Empty slot",
  },
  "desk.expedition.autoPickStrongest": {
    zh: "自动选最强",
    en: "Auto-pick strongest",
  },
  "desk.expedition.clear": {
    zh: "清空",
    en: "Clear",
  },
  "desk.expedition.squadPoolAria": {
    zh: "出征卡池",
    en: "Squad pool",
  },
  "desk.expedition.poolHint": {
    zh: "拖到上场槽，或点一下上场；槽里的卡拖到别的槽换位置，拖回这里就是下场。",
    en: "Drag cards into the slots, or tap one to deploy it. Drag a card between slots to swap, and drag it back here to bench it.",
  },
  "desk.expedition.cardAria": {
    zh: "{name}，HP {hp}，战力 {power}{has}",
    en: "{name}, HP {hp}, Power {power}{has}",
  },
  // expedition/Lobby.tsx
  "desk.expedition.title": {
    zh: "远征",
    en: "Expedition",
  },
  "desk.expedition.mapTabsAria": {
    zh: "地图分类",
    en: "Map categories",
  },
  "desk.expedition.retry": {
    zh: "重试",
    en: "Retry",
  },
  "desk.expedition.loadingMapsAria": {
    zh: "正在读取地图",
    en: "Loading maps",
  },
  "desk.expedition.noMaps": {
    zh: "现在还没有可以出征的地图。",
    en: "No maps are open for expedition yet.",
  },
  "desk.expedition.prereqNotMet": {
    zh: "尚未满足解锁前置条件",
    en: "Unlock prerequisites not met yet",
  },
  // expedition/MapSpread.tsx
  "desk.expedition.confirmAbandonAria": {
    zh: "确认放弃",
    en: "Confirm abandon",
  },
  "desk.expedition.confirmSettleAria": {
    zh: "确认结算",
    en: "Confirm settle",
  },
  "desk.expedition.abandonBody": {
    zh: "放弃「{name}」后拿不到任何奖励，攒下的战利品清空，锁定的卡立即解锁。",
    en: "Abandoning “{name}” gives no rewards. Loot collected on the way is cleared, and locked cards are unlocked immediately.",
  },
  "desk.expedition.settleBody": {
    zh: "现在结算只拿已经攒下的奖励。",
    en: "Settling now only gives the loot you've already collected.",
  },
  "desk.expedition.settle": {
    zh: "结算",
    en: "Settle",
  },
  // expedition/PickBoard.tsx
  "desk.expedition.slotFilledAria": {
    zh: "第 {index} 格：{name}。点一下拿下，拖到别的格子换位置",
    en: "Slot {index}: {name}. Tap to remove, drag to another slot to swap",
  },
  "desk.expedition.slotEmptyAria": {
    zh: "第 {index} 格，空",
    en: "Slot {index}, empty",
  },
  // expedition/PoolFilters.tsx
  "desk.expedition.usableOnly": {
    zh: "只看能带的",
    en: "Usable only",
  },
  "desk.expedition.usableTitle": {
    zh: "藏起在售、出征中、权限不够的卡",
    en: "Hide cards that are listed, on expedition, or above your rarity limit",
  },
  "desk.expedition.searchTag": {
    zh: "搜索：{query}",
    en: "Search: {query}",
  },
  "desk.expedition.filterJobAria": {
    zh: "按职业筛选",
    en: "Filter by job",
  },
  "desk.expedition.filterRarityAria": {
    zh: "按稀有度筛选",
    en: "Filter by rarity",
  },
  "desk.expedition.rarityCount": {
    zh: "{rarity} · {rarity2} 张",
    en: "{rarity} · Cards: {rarity2}",
  },
  "desk.expedition.filterElementAria": {
    zh: "按技能属性筛选",
    en: "Filter by skill element",
  },
  "desk.expedition.elementSkillAria": {
    zh: "{v}属性技能",
    en: "{v} element skills",
  },
  "desk.expedition.elementSkillTitle": {
    zh: "带{v}属性技能的卡",
    en: "Cards with {v} element skills",
  },
  "desk.expedition.moreFilters": {
    zh: "更多筛选",
    en: "More filters",
  },
  "desk.expedition.cardTypeAria": {
    zh: "卡牌类型",
    en: "Card type",
  },
  "desk.expedition.typeLabel": {
    zh: "类型",
    en: "Type",
  },
  "desk.expedition.foil": {
    zh: "闪卡",
    en: "Foil",
  },
  "desk.expedition.foilOnly": {
    zh: "只看闪卡",
    en: "Foil only",
  },
  "desk.expedition.skill": {
    zh: "技能",
    en: "Skill",
  },
  "desk.expedition.region": {
    zh: "地区",
    en: "Region",
  },
  "desk.expedition.skillFilterHint": {
    zh: "选了职业或属性时，这里只列对得上的技能。",
    en: "When a job or element is selected, only matching skills are listed here.",
  },
  "desk.expedition.activeFiltersAria": {
    zh: "正在生效的筛选",
    en: "Active filters",
  },
  "desk.expedition.removeFilterAria": {
    zh: "去掉筛选：{label}",
    en: "Remove filter: {label}",
  },
  "desk.expedition.clearFilters": {
    zh: "清空筛选",
    en: "Clear filters",
  },
  // expedition/Settlement.tsx
  "desk.expedition.endCleared": {
    zh: "通关结算",
    en: "Cleared",
  },
  "desk.expedition.endEarly": {
    zh: "中途结算",
    en: "Settled early",
  },
  "desk.expedition.endAbandoned": {
    zh: "已放弃",
    en: "Abandoned",
  },
  "desk.expedition.endExpired": {
    zh: "到期结算",
    en: "Expired",
  },
  "desk.expedition.emptyCleared": {
    zh: "这张地图没有通关奖励。",
    en: "This map has no clear reward.",
  },
  "desk.expedition.emptyEarly": {
    zh: "出发后还没攒下战利品。",
    en: "No loot was collected after departing.",
  },
  "desk.expedition.emptyAbandoned": {
    zh: "放弃不发奖励，出征的卡已经解锁。",
    en: "Abandoning gives no rewards. Your squad cards are unlocked.",
  },
  "desk.expedition.emptyExpired": {
    zh: "到期时还没攒下战利品。",
    en: "No loot had been collected by the deadline.",
  },
  "desk.expedition.settleAria": {
    zh: "远征结算",
    en: "Expedition settlement",
  },
  "desk.expedition.eyebrow": {
    zh: "远征结束",
    en: "Expedition over",
  },
  "desk.expedition.starsThreat": {
    zh: "{stars} / {maxStars} 星 · 威胁 {tier}",
    en: "{stars} / {maxStars} stars · Threat {tier}",
  },
  "desk.expedition.objectives2": {
    zh: "通关目标",
    en: "Objectives",
  },
  "desk.expedition.met": {
    zh: "达成",
    en: "Met",
  },
  "desk.expedition.unmet": {
    zh: "未达成",
    en: "Not met",
  },
  "desk.expedition.rewards": {
    zh: "获得奖励",
    en: "Rewards",
  },
  "desk.expedition.viaMailNote": {
    zh: "奖励已经寄到邮箱，在账号面板的邮箱里领取。",
    en: "Rewards have been sent to your mailbox. Claim them from the mailbox in the Account panel.",
  },
  "desk.expedition.cardExpAria": {
    zh: "出征卡牌经验成长",
    en: "Card EXP gained",
  },
  "desk.expedition.collectBack": {
    zh: "收下，回到地图台",
    en: "Collect and return to the map table",
  },
  "desk.expedition.backToMapTable": {
    zh: "回到地图台",
    en: "Back to the map table",
  },
  // expedition/cards.ts
  "desk.expedition.albumCountChanged": {
    zh: "卡册数量已变化，请重新读取",
    en: "Album size has changed. Please reload.",
  },
  "desk.expedition.albumContentChanged": {
    zh: "卡册内容已变化，请重新读取",
    en: "Album contents have changed. Please reload.",
  },
  "desk.expedition.albumIncomplete": {
    zh: "卡册读取不完整，请重试",
    en: "Album load incomplete. Please try again.",
  },
  // expedition/poolRows.ts
  "desk.expedition.sortPower": {
    zh: "战力",
    en: "Power",
  },
  "desk.expedition.sortHp": {
    zh: "HP 贡献",
    en: "HP contribution",
  },
  "desk.expedition.sortSkill": {
    zh: "技能强度",
    en: "Skill strength",
  },
  "desk.expedition.sortLevel": {
    zh: "等级",
    en: "Level",
  },
  "desk.expedition.sortRarity": {
    zh: "稀有度",
    en: "Rarity",
  },
  // expedition/util.ts
  "desk.expedition.somethingWrong": {
    zh: "出了点问题，请稍后再试",
    en: "Something went wrong. Please try again later.",
  },
  "desk.expedition.ended": {
    zh: "已结束",
    en: "Ended",
  },
  "desk.expedition.daysHours": {
    zh: "{days} 天 {hours} 小时",
    en: "{days}d {hours}h",
  },
  "desk.expedition.hoursMinutes": {
    zh: "{hours} 小时 {minutes} 分",
    en: "{hours}h {minutes}m",
  },
  "desk.expedition.minutes": {
    zh: "{minutes} 分钟",
    en: "{minutes} min",
  },
  "desk.expedition.tierNormal2": {
    zh: "普通",
    en: "Normal",
  },
  "desk.expedition.tierBoss": {
    zh: "首领",
    en: "Boss",
  },
  // expedition/LineupPicker.tsx
  "desk.expedition.cardSlot": {
    zh: "，在第 {id} 格",
    en: ", slot {id}",
  },
  // expedition/Settlement.tsx
  "desk.expedition.tierNone": {
    zh: "未达档位",
    en: "none",
  },

  // ───── 6. 卡册、卡组、背包、图鉴、卡牌详情（desk.cards.*）─────
  // panels/cards/AlbumFilters.tsx
  "desk.cards.tagSearch": {
    zh: "搜索：{query}",
    en: "Search: {query}",
  },
  "desk.cards.filterRarityAria": {
    zh: "按稀有度筛选",
    en: "Filter by rarity",
  },
  "desk.cards.rarityLabel": {
    zh: "稀有度",
    en: "Rarity",
  },
  "desk.cards.filterJobAria": {
    zh: "按职业筛选",
    en: "Filter by job",
  },
  "desk.cards.jobLabel": {
    zh: "职业",
    en: "Job",
  },
  "desk.cards.filterElementAria": {
    zh: "按技能属性筛选",
    en: "Filter by skill element",
  },
  "desk.cards.elementLabel": {
    zh: "属性",
    en: "Element",
  },
  "desk.cards.elementSkillAria": {
    zh: "{v}属性技能",
    en: "{v}-element skills",
  },
  "desk.cards.elementSkillTitle": {
    zh: "带{v}属性技能的卡",
    en: "Cards with {v}-element skills",
  },
  "desk.cards.moreFilters": {
    zh: "更多筛选",
    en: "More filters",
  },
  "desk.cards.filterTypeAria": {
    zh: "按卡牌类型筛选",
    en: "Filter by card type",
  },
  "desk.cards.typeLabel": {
    zh: "类型",
    en: "Type",
  },
  "desk.cards.foilLabel": {
    zh: "闪卡",
    en: "Foil",
  },
  "desk.cards.foilOnly": {
    zh: "只看闪卡",
    en: "Foil only",
  },
  "desk.cards.skillLabel": {
    zh: "技能",
    en: "Skill",
  },
  "desk.cards.regionLabel": {
    zh: "地区",
    en: "Region",
  },
  "desk.cards.regionFailed": {
    zh: "地区列表没读出来。",
    en: "Couldn't load the region list.",
  },
  "desk.cards.retry": {
    zh: "重试",
    en: "Retry",
  },
  "desk.cards.skillListNote": {
    zh: "选了职业或属性时，这里只列对得上的技能。",
    en: "Once you pick a job or element, only matching skills are listed here.",
  },
  "desk.cards.activeFiltersAria": {
    zh: "正在生效的筛选",
    en: "Active filters",
  },
  "desk.cards.removeFilterAria": {
    zh: "去掉筛选：{label}",
    en: "Remove filter: {label}",
  },
  "desk.cards.clearFilters": {
    zh: "清空筛选",
    en: "Clear filters",
  },
  "desk.cards.noFilters": {
    zh: "没有筛选，显示全部卡",
    en: "No filters; showing all cards",
  },
  // panels/cards/AlbumPanel.tsx
  "desk.cards.sortRecent": {
    zh: "最近获得",
    en: "Recently added",
  },
  "desk.cards.sortLevel": {
    zh: "等级",
    en: "Level",
  },
  "desk.cards.sortName": {
    zh: "名字",
    en: "Name",
  },
  "desk.cards.recycleLocked": {
    zh: "回收尚未解锁",
    en: "Recycling isn't unlocked yet",
  },
  "desk.cards.quotaFailed": {
    zh: "读取回收额度失败",
    en: "Failed to load recycle quota",
  },
  "desk.cards.loadFailed": {
    zh: "加载失败",
    en: "Failed to load",
  },
  "desk.cards.loginToView": {
    zh: "登录后查看卡册。开包抽到的卡都插在这里，可以拖到桌上摆着。",
    en: "Log in to view your album. Every card you get from packs is kept here, and you can drag them onto the desk to display.",
  },
  "desk.cards.loginOsu": {
    zh: "用 osu! 登录",
    en: "Log in with osu!",
  },
  "desk.cards.notLoggedIn": {
    zh: "还没有登录",
    en: "Not logged in",
  },
  "desk.cards.skipNote": {
    zh: "（跳过 {length} 张出征/在售卡）",
    en: "(skipped {length} cards on expedition or on sale)",
  },
  "desk.cards.recycleDone": {
    zh: "已回收 {recycledCount} 张卡，获得 {coinsGained} 金币 · 全价剩余 {remaining}/{dailyLimit}{skipNote}",
    en: "Recycled {recycledCount} cards for {coinsGained} coins · {remaining}/{dailyLimit} full-price left{skipNote}",
  },
  "desk.cards.quotaUsedUp": {
    zh: "今日回收额度已用完",
    en: "Today's recycle quota is used up",
  },
  "desk.cards.notUnlocked": {
    zh: "该功能尚未解锁",
    en: "This feature isn't unlocked yet",
  },
  "desk.cards.batchRecycleFailed": {
    zh: "批量回收失败",
    en: "Bulk recycle failed",
  },
  "desk.cards.batchDismantleFailed": {
    zh: "批量分解失败",
    en: "Bulk dismantle failed",
  },
  "desk.cards.verbRecycle": {
    zh: "回收",
    en: "Recycle",
  },
  "desk.cards.verbDismantle": {
    zh: "分解",
    en: "Dismantle",
  },
  "desk.cards.loadingAria": {
    zh: "加载中",
    en: "Loading",
  },
  "desk.cards.countFiltered": {
    zh: "张符合筛选",
    en: "match your filters",
  },
  "desk.cards.countCollected": {
    zh: "张已收集",
    en: "collected",
  },
  "desk.cards.searchPlayer": {
    zh: "搜索玩家名",
    en: "Search by player name",
  },
  "desk.cards.sort": {
    zh: "排序",
    en: "Sort",
  },
  "desk.cards.sortDirAria": {
    zh: "排序方向：{order}，点击切换",
    en: "Sort direction: {order}. Click to toggle",
  },
  "desk.cards.sortToggleTitle": {
    zh: "切换升序 / 降序",
    en: "Toggle ascending / descending",
  },
  "desk.cards.ascending": {
    zh: "↑ 升序",
    en: "↑ Ascending",
  },
  "desk.cards.descending": {
    zh: "↓ 降序",
    en: "↓ Descending",
  },
  "desk.cards.exitDismantle": {
    zh: "退出分解",
    en: "Exit dismantle",
  },
  "desk.cards.bulkDismantle": {
    zh: "批量分解",
    en: "Bulk dismantle",
  },
  "desk.cards.exitRecycle": {
    zh: "退出回收",
    en: "Exit recycle",
  },
  "desk.cards.bulkRecycle": {
    zh: "批量回收",
    en: "Bulk recycle",
  },
  "desk.cards.batchBarAria": {
    zh: "批量{batchLabel}操作栏",
    en: "Bulk {batchLabel} toolbar",
  },
  "desk.cards.selectPage": {
    zh: "本页全选",
    en: "Select all on page",
  },
  "desk.cards.clearSelection": {
    zh: "清空",
    en: "Clear",
  },
  "desk.cards.recycleSummary": {
    zh: "已选 {length} · 预计 +{estimatedCoins} 金币 · 全价剩余 {recycleQuota}",
    en: "{length} selected · est. +{estimatedCoins} coins · {recycleQuota} full-price left",
  },
  "desk.cards.dismantleSummary": {
    zh: "已选 {length} / 60 · 预计 +{length2} 碎片",
    en: "{length} / 60 selected · est. +{length2} shards",
  },
  "desk.cards.batchBusy": {
    zh: "{batchLabel}中…",
    en: "{batchLabel} in progress…",
  },
  "desk.cards.batchConfirm": {
    zh: "确认{batchLabel} {length} 张",
    en: "Confirm {batchLabel} for {length} cards",
  },
  "desk.cards.leftPage": {
    zh: "卡册左页",
    en: "Album left page",
  },
  "desk.cards.albumLoadFailed": {
    zh: "卡册读取失败：{error}",
    en: "Failed to load album: {error}",
  },
  "desk.cards.emptyFiltered": {
    zh: "当前筛选下没有符合条件的卡",
    en: "No cards match the current filters",
  },
  "desk.cards.emptyAlbum": {
    zh: "还没有卡",
    en: "No cards yet",
  },
  "desk.cards.goOpenPacks": {
    zh: "去开包",
    en: "Open packs",
  },
  "desk.cards.rightPage": {
    zh: "卡册右页",
    en: "Album right page",
  },
  "desk.cards.signatureNoDismantle": {
    zh: "本体卡不可分解",
    en: "Signature cards can't be dismantled",
  },
  "desk.cards.ariaFoil": {
    zh: "，闪卡",
    en: ", Foil",
  },
  "desk.cards.ariaOnDesk": {
    zh: "，在桌面",
    en: ", on desk",
  },
  "desk.cards.ariaSelected": {
    zh: "，已选中",
    en: ", selected",
  },
  "desk.cards.ariaClickSelect": {
    zh: "，点击选中",
    en: ", click to select",
  },
  "desk.cards.ariaViewDetails": {
    zh: "，查看详情",
    en: ", view details",
  },
  "desk.cards.onDesk": {
    zh: "在桌面",
    en: "On desk",
  },
  "desk.cards.upgradable": {
    zh: "可升级",
    en: "Upgradable",
  },
  // panels/cards/BackpackPanel.tsx
  "desk.cards.sourceNormal": {
    zh: "任务、补给箱、远征奖励",
    en: "Quests, supply crates, expedition rewards",
  },
  "desk.cards.sourceRadiant": {
    zh: "周常任务",
    en: "Weekly quests",
  },
  "desk.cards.sourceSky": {
    zh: "月常任务",
    en: "Monthly quests",
  },
  "desk.cards.sourcePrism": {
    zh: "赛季奖励",
    en: "Season rewards",
  },
  "desk.cards.sourceBulk": {
    zh: "补给箱",
    en: "Supply crates",
  },
  "desk.cards.sourceStarter": {
    zh: "新手礼包，只发一次",
    en: "Starter gift, given only once",
  },
  "desk.cards.tabItems": {
    zh: "物品",
    en: "Items",
  },
  "desk.cards.tabSupply": {
    zh: "离线补给",
    en: "Offline supply",
  },
  "desk.cards.tabLedger": {
    zh: "流水",
    en: "Ledger",
  },
  "desk.cards.groupPacks": {
    zh: "卡包",
    en: "Packs",
  },
  "desk.cards.groupShards": {
    zh: "碎片",
    en: "Shards",
  },
  "desk.cards.groupMoney": {
    zh: "货币与经验",
    en: "Currency & EXP",
  },
  "desk.cards.loadFailedBackpack": {
    zh: "加载背包失败",
    en: "Failed to load backpack",
  },
  "desk.cards.loadFailedMe": {
    zh: "读取碎片和货币失败",
    en: "Failed to load shards and currency",
  },
  "desk.cards.loadFailedSupply": {
    zh: "补给清单读取失败",
    en: "Failed to load the supply list",
  },
  "desk.cards.claimFailed": {
    zh: "领取补给失败，请稍后重试",
    en: "Couldn't claim supplies. Try again later",
  },
  "desk.cards.focusFailed": {
    zh: "调整产出倾向失败",
    en: "Failed to change output focus",
  },
  "desk.cards.packNameFallback": {
    zh: "{id}卡包",
    en: "{id} Pack",
  },
  "desk.cards.mysteryPack": {
    zh: "神秘卡包",
    en: "Mystery Pack",
  },
  "desk.cards.shardLabel": {
    zh: "{rarity} 碎片",
    en: "{rarity} shards",
  },
  "desk.cards.coins": {
    zh: "金币",
    en: "Coins",
  },
  "desk.cards.essence": {
    zh: "闪卡精华",
    en: "Foil essence",
  },
  "desk.cards.expPool": {
    zh: "经验",
    en: "EXP",
  },
  "desk.cards.stageTag": {
    zh: "背包",
    en: "Backpack",
  },
  "desk.cards.stageSubtitle": {
    zh: "卡包、碎片和货币都收在这里",
    en: "Packs, shards and currency are all stored here",
  },
  "desk.cards.loginToViewBag": {
    zh: "登录后查看背包",
    en: "Log in to view your backpack",
  },
  "desk.cards.loginText": {
    zh: "卡包库存、碎片、货币和你的本体卡都放在这里。",
    en: "Your pack stock, shards, currency and signature card are all kept here.",
  },
  "desk.cards.supplyReadyAria": {
    zh: "{label}，{supplyReady} 箱可收",
    en: "{label}, {supplyReady} crates ready",
  },
  "desk.cards.loading": {
    zh: "读取中",
    en: "Loading",
  },
  "desk.cards.countAria": {
    zh: "数量 {toLocaleString}",
    en: "Count {toLocaleString}",
  },
  "desk.cards.dragToTear": {
    zh: "{label} · 拖到桌上就能撕",
    en: "{label} · drag onto the desk to tear it open",
  },
  "desk.cards.totalLead": {
    zh: "共",
    en: "Total",
  },
  "desk.cards.unitPacks": {
    zh: "包",
    en: "packs",
  },
  "desk.cards.unitShards": {
    zh: "个",
    en: "shards",
  },
  "desk.cards.stockFailed": {
    zh: "卡包库存没读出来",
    en: "Couldn't load pack stock",
  },
  "desk.cards.counting": {
    zh: "正在清点……",
    en: "Counting…",
  },
  "desk.cards.tabsAria": {
    zh: "背包页签",
    en: "Backpack tabs",
  },
  "desk.cards.bagFailed": {
    zh: "背包没读出来：{loadError}",
    en: "Couldn't load backpack: {loadError}",
  },
  "desk.cards.stockFailedWith": {
    zh: "卡包库存没读出来：{loadError}",
    en: "Couldn't load pack stock: {loadError}",
  },
  "desk.cards.meFailedWith": {
    zh: "碎片和货币没读出来：{meError}",
    en: "Couldn't load shards and currency: {meError}",
  },
  "desk.cards.dropToStore": {
    zh: "松手收进背包",
    en: "Release to put in backpack",
  },
  "desk.cards.goOpen": {
    zh: "去抽卡",
    en: "Open packs",
  },
  "desk.cards.dragHint": {
    zh: "也可以把格子里的卡包直接拖到桌上撕",
    en: "You can also drag a pack from its slot onto the desk to tear it open",
  },
  "desk.cards.outOfStock": {
    zh: "没有库存：{v}能拿到",
    en: "Out of stock: get more from {v}",
  },
  "desk.cards.signatureClaimed": {
    zh: "本体卡已获得",
    en: "Signature card claimed",
  },
  "desk.cards.openInvitation": {
    zh: "打开邀请函领新手礼包",
    en: "Open the invitation letter to claim your starter gift",
  },
  "desk.cards.openMystery": {
    zh: "开启神秘卡包",
    en: "Open mystery pack",
  },
  "desk.cards.noMystery": {
    zh: "背包里没有神秘卡包",
    en: "No mystery pack in your backpack",
  },
  "desk.cards.clearPrologue": {
    zh: "先通关远征序章",
    en: "Clear the Expedition prologue first",
  },
  "desk.cards.needLinkOsu": {
    zh: "先在账号里绑定 osu!，本体卡要用你的 osu! 数据",
    en: "Link your osu! account first; your signature card uses your osu! data",
  },
  "desk.cards.goAlbum": {
    zh: "去卡册挑卡",
    en: "Go pick cards in the album",
  },
  "desk.cards.goMarket": {
    zh: "去市场",
    en: "Visit the market",
  },
  "desk.cards.justClaimed": {
    zh: "本次已收下：{supplyNotice}",
    en: "Just claimed: {supplyNotice}",
  },
  "desk.cards.supplyIntro": {
    zh: "各箱按自己的进度累积，点开箱封签逐个收下。",
    en: "Each crate fills at its own pace. Click a seal to open and claim them one by one.",
  },
  "desk.cards.focusLabel": {
    zh: "之后的产出倾向",
    en: "Future output focus",
  },
  "desk.cards.focusNone": {
    zh: "不偏（均衡）",
    en: "No focus (balanced)",
  },
  "desk.cards.focusNote": {
    zh: "只影响之后的产出，已攒物资不变。",
    en: "Only affects future output; supplies already banked stay the same.",
  },
  "desk.cards.full": {
    zh: "已满",
    en: "Full",
  },
  "desk.cards.bankedHours": {
    zh: "已攒 {hours} / {capHours} 小时",
    en: "Banked {hours} / {capHours} hours",
  },
  "desk.cards.focusTag": {
    zh: "倾向",
    en: "Focus",
  },
  "desk.cards.underOne": {
    zh: "未满 1 个 · 约 {perDay} / 天",
    en: "Under 1 so far · about {perDay} / day",
  },
  "desk.cards.claiming": {
    zh: "收取中…",
    en: "Claiming…",
  },
  "desk.cards.unsealClaim": {
    zh: "拆封收下",
    en: "Unseal and claim",
  },
  "desk.cards.notReady": {
    zh: "还没攒到",
    en: "Not ready yet",
  },
  "desk.cards.supplyUnavailable": {
    zh: "补给清单暂时无法读取。",
    en: "The supply list can't be loaded right now.",
  },
  "desk.cards.supplyLoading": {
    zh: "正在读取补给清单…",
    en: "Loading supply list…",
  },
  "desk.cards.ledgerFoot": {
    zh: "只记录上线之后的变化。",
    en: "Only changes since launch are recorded.",
  },
  "desk.cards.packWhat": {
    zh: "一包 {packSize} 张卡，撕开就写进卡册",
    en: "{packSize} cards per pack. Tearing it open writes them to your album",
  },
  "desk.cards.packUse": {
    zh: "拖到桌上撕开，或者去抽卡面板开",
    en: "Drag it onto the desk to tear it open, or open it in the pack panel",
  },
  "desk.cards.mysteryWhat": {
    zh: "只有 1 张卡：用你的 osu! 数据做的本体卡",
    en: "Just 1 card: your signature card, built from your osu! data",
  },
  "desk.cards.mysteryFrom": {
    zh: "新手礼包",
    en: "Starter gift",
  },
  "desk.cards.mysteryUse": {
    zh: "通关序章、绑定 osu! 后在这里开启",
    en: "Opens here once you clear the prologue and link osu!",
  },
  "desk.cards.shardWhat": {
    zh: "{rarity} 品质的碎片",
    en: "Shards of {rarity} rarity",
  },
  "desk.cards.shardFrom": {
    zh: "分解同品质的卡，每张得 {SHARDS_PER_DISMANTLE} 个",
    en: "Dismantle cards of the same rarity: {SHARDS_PER_DISMANTLE} per card",
  },
  "desk.cards.shardUse": {
    zh: "卡牌详情里洗技能；商店里换碎片盲盒",
    en: "Reroll skills in card details; swap for mystery shard boxes in the shop",
  },
  "desk.cards.coinWhat": {
    zh: "通用货币",
    en: "Universal currency",
  },
  "desk.cards.coinFrom": {
    zh: "任务、补给箱、远征",
    en: "Quests, supply crates, expeditions",
  },
  "desk.cards.coinUse": {
    zh: "洗技能、商店",
    en: "Rerolling skills, the shop",
  },
  "desk.cards.essenceWhat": {
    zh: "镀闪用的材料",
    en: "Material for foiling",
  },
  "desk.cards.essenceFrom": {
    zh: "分解闪卡",
    en: "Dismantling foil cards",
  },
  "desk.cards.essenceUse": {
    zh: "卡牌详情里给卡镀闪",
    en: "Foil a card in its details",
  },
  "desk.cards.expWhat": {
    zh: "全队共享的经验",
    en: "EXP shared by the whole squad",
  },
  "desk.cards.expFrom": {
    zh: "远征攒下的经验先放进这里",
    en: "EXP earned on expeditions goes here first",
  },
  "desk.cards.expUse": {
    zh: "卡牌详情里分给想升级的卡",
    en: "Assign it to the cards you want to level up in card details",
  },
  "desk.cards.factWhat": {
    zh: "是什么",
    en: "What it is",
  },
  "desk.cards.tabFrom": {
    zh: "从哪来",
    en: "Obtained from",
  },
  "desk.cards.tabUse": {
    zh: "用在哪",
    en: "Used for",
  },
  "desk.cards.mysteryOpened": {
    zh: "神秘卡包已开启",
    en: "Mystery pack opened",
  },
  "desk.cards.yourHeroCard": {
    zh: "你的本体卡",
    en: "Your signature card",
  },
  "desk.cards.statRarity": {
    zh: "品质",
    en: "Rarity",
  },
  "desk.cards.statPower": {
    zh: "战力",
    en: "Power",
  },
  "desk.cards.heroRarityNote": {
    zh: "本体卡稀有度来自公开排行榜；osu! 数据只提供个人数值加成。",
    en: "A signature card's rarity comes from the public leaderboard; osu! data only gives personal stat bonuses.",
  },
  // panels/cards/CardBook.tsx
  "desk.cards.tabsAria2": {
    zh: "切换",
    en: "Switch tab",
  },
  "desk.cards.prevPage": {
    zh: "‹ 上一页",
    en: "‹ Previous page",
  },
  "desk.cards.closeBook": {
    zh: "合上",
    en: "Close book",
  },
  "desk.cards.nextPage": {
    zh: "下一页 ›",
    en: "Next page ›",
  },
  // panels/cards/CardDetail.tsx
  "desk.cards.close": {
    zh: "关闭",
    en: "Close",
  },
  "desk.cards.fullDetail": {
    zh: "完整详情 / 养成 ↗",
    en: "Full details / Upgrade ↗",
  },
  "desk.cards.ownerClaimed": {
    zh: "本人认领",
    en: "Claimed by owner",
  },
  "desk.cards.codexNo": {
    zh: "图鉴编号",
    en: "Codex no.",
  },
  "desk.cards.constellation": {
    zh: "命座",
    en: "Constellation",
  },
  "desk.cards.actionTabsAria": {
    zh: "卡牌操作分区",
    en: "Card action sections",
  },
  "desk.cards.tabUpgrade": {
    zh: "养成",
    en: "Upgrade",
  },
  "desk.cards.tabSkills": {
    zh: "技能{selectReady}",
    en: "Skills{selectReady}",
  },
  "desk.cards.skillCount": {
    zh: "{length} 个",
    en: "{length}",
  },
  "desk.cards.tabTradeDispose": {
    zh: "交易 / 处置",
    en: "Trade / Dispose",
  },
  "desk.cards.loadFailures": {
    zh: "读取失败：{join}，相关按钮可能被误判为不可用。",
    en: "Failed to load: {join}. Related buttons may wrongly appear unavailable.",
  },
  "desk.cards.maxLevel": {
    zh: "已满级",
    en: "Max level",
  },
  "desk.cards.breakingThrough": {
    zh: "突破中…",
    en: "Breaking through…",
  },
  "desk.cards.breakthroughCost": {
    zh: "突破升级（{btCoins} 金币）",
    en: "Break through ({btCoins} coins)",
  },
  "desk.cards.levelUpCost": {
    zh: "升级 · {need} EXP",
    en: "Level up · {need} EXP",
  },
  "desk.cards.pickMirror": {
    zh: "选择 1 张镜像卡升命座（可用 {length} 张）",
    en: "Pick 1 mirror card to raise Constellation ({length} available)",
  },
  "desk.cards.noMirrorAvailable": {
    zh: "没有可用的未共鸣镜像卡",
    en: "No mirror cards available that haven't resonated yet",
  },
  "desk.cards.fuelLoadFail": {
    zh: "可熔卡读取失败，点上方「重试」",
    en: "Couldn't load fusable cards. Press “Retry” above.",
  },
  "desk.cards.consumeSameCard": {
    zh: "消耗 1 张同名卡（剩余 {sameCardFuel}）",
    en: "Consume 1 card of the same name ({sameCardFuel} left)",
  },
  "desk.cards.noSameCard": {
    zh: "没有同名卡",
    en: "No cards of the same name",
  },
  "desk.cards.ascending2": {
    zh: "升命中…",
    en: "Raising…",
  },
  "desk.cards.ascendLabel": {
    zh: "升命座 {constellation}/{conCap}",
    en: "Raise Constellation {constellation}/{conCap}",
  },
  "desk.cards.expPoolDesc": {
    zh: "远征累计获得，可自由分给任意卡",
    en: "Earned across expeditions; assign freely to any card",
  },
  "desk.cards.allocating": {
    zh: "分配中…",
    en: "Assigning…",
  },
  "desk.cards.fillNextLevel": {
    zh: "补到下一级 (+{toLocaleString})",
    en: "Fill to next level (+{toLocaleString})",
  },
  "desk.cards.fillMaxLevel": {
    zh: "一次喂到满级 (+{toLocaleString})",
    en: "Fill to max level (+{toLocaleString})",
  },
  "desk.cards.putAllIn": {
    zh: "全部投入 (+{toLocaleString})",
    en: "Put it all in (+{toLocaleString})",
  },
  "desk.cards.customPlaceholder": {
    zh: "自定义",
    en: "Custom",
  },
  "desk.cards.customExpAria": {
    zh: "自定义分配经验值",
    en: "Custom EXP amount",
  },
  "desk.cards.assign": {
    zh: "分配",
    en: "Assign",
  },
  "desk.cards.shardsUse": {
    zh: "用于洗技能",
    en: "Used for skill rerolls",
  },
  "desk.cards.foilEssenceDesc": {
    zh: "只来自分解闪卡，用于镀闪和重抽特效",
    en: "Only comes from dismantling foil cards; used to foil cards and reroll the effect",
  },
  "desk.cards.rerollFoil": {
    zh: "重抽全息特效 · {FOIL_REROLL_COST}",
    en: "Reroll holo effect · {FOIL_REROLL_COST}",
  },
  "desk.cards.applyFoil": {
    zh: "精华镀闪 · {FOIL_COST}",
    en: "Foil with essence · {FOIL_COST}",
  },
  "desk.cards.heroResonance": {
    zh: "本体共鸣",
    en: "Signature resonance",
  },
  "desk.cards.noResonance": {
    zh: "尚无共鸣记录，升命座吞噬镜像卡可获得属性加成。",
    en: "No resonance yet. Raise Constellation by consuming mirror cards to gain stat bonuses.",
  },
  "desk.cards.pickMirrorToConsume": {
    zh: "选择消耗的镜像卡（同时触发共鸣）",
    en: "Pick a mirror card to consume (also triggers resonance)",
  },
  "desk.cards.collapse": {
    zh: "收起",
    en: "Collapse",
  },
  "desk.cards.subJobUnlocked": {
    zh: "已解锁并切换至新子职业",
    en: "Sub-job unlocked and equipped",
  },
  "desk.cards.subJobSwitched": {
    zh: "已切换子职业",
    en: "Sub-job switched",
  },
  "desk.cards.feedExpDone": {
    zh: "已投入 {exp} EXP",
    en: "Granted {exp} EXP",
  },
  "desk.cards.recycleSingleDone": {
    zh: "已回收，获得 {coins} 金币",
    en: "Recycled for {coins} coins",
  },
  "desk.cards.feedTitle": {
    zh: "碎片与狗粮喂卡",
    en: "Shard & fodder feeding",
  },
  "desk.cards.expandFeed": {
    zh: "展开喂卡",
    en: "Open feeder",
  },
  "desk.cards.feedSummary": {
    zh: "可直接喂入各品质碎片或多余低阶卡牌为本卡补充经验。",
    en: "Feed shards of any rarity or extra cards to boost EXP directly.",
  },
  "desk.cards.listedNoFeed": {
    zh: "挂在市场上的卡不能喂经验。",
    en: "Cards listed on the market cannot be fed EXP.",
  },
  "desk.cards.perPiece": {
    zh: "片",
    en: "pc",
  },
  "desk.cards.loadingFodder": {
    zh: "加载狗粮中…",
    en: "Loading fodder…",
  },
  "desk.cards.refreshFodder": {
    zh: "刷新可选狗粮卡",
    en: "Refresh fodder cards",
  },
  "desk.cards.feedSelectedCards": {
    zh: "喂入已选 {count} 张卡",
    en: "Feed {count} selected",
  },
  "desk.cards.subJobTitle": {
    zh: "子职业专精（调整四维权重）",
    en: "Sub-job (stat weights)",
  },
  "desk.cards.subJobActive": {
    zh: "当前生效",
    en: "Active",
  },
  "desk.cards.subJobFreeSwitch": {
    zh: "已解锁 · 免费切换",
    en: "Unlocked · Free switch",
  },
  "desk.cards.subJobUnlockCost": {
    zh: "{coins} 金币解锁",
    en: "Unlock {coins} coins",
  },
  "desk.cards.ascendWithShards": {
    zh: "用 {cost} 片{rarity}碎片升命座",
    en: "Ascend with {cost} {rarity} shards",
  },
  "desk.cards.raiseConShardsMsg": {
    zh: "升命座：消耗 {cost} 片{rarity}碎片，{name} 的命座 {constellation} → {constellation2}。碎片消耗后不退还。",
    en: "Raise Constellation: spend {cost} {rarity} shards. {name}'s Constellation goes {constellation} → {constellation2}.",
  },
  "desk.cards.recycling": {
    zh: "回收中…",
    en: "Recycling…",
  },
  "desk.cards.recycleBtn": {
    zh: "NPC 回收（+{coins} 金币）",
    en: "NPC recycle (+{coins} coins)",
  },
  "desk.cards.confirmRecycle": {
    zh: "确认回收",
    en: "Confirm recycle",
  },
  "desk.cards.recycleConfirmMsg": {
    zh: "确认将「{name}」卖给 NPC 回收？可获得 {coins} 金币（今日全价额度剩余 {remaining} 张，不返还经验）。",
    en: "Sell “{name}” to NPC recycle for {coins} coins? ({remaining} full-price slots left today; EXP is not refunded.)",
  },
  "desk.cards.noMirrors": {
    zh: "背包/卡册里还没有镜像卡。",
    en: "No mirror cards in your backpack or album yet.",
  },
  "desk.cards.mirrorUsed": {
    zh: "该镜像卡已提供过共鸣",
    en: "This mirror card has already provided resonance",
  },
  "desk.cards.consumeToAscend": {
    zh: "消耗 {name} 升命座",
    en: "Consume {name} to raise Constellation",
  },
  "desk.cards.resonated": {
    zh: "（已共鸣）",
    en: "(Resonated)",
  },
  "desk.cards.confirmAscend": {
    zh: "确认升命座",
    en: "Confirm Constellation up",
  },
  "desk.cards.ascendMirrorConfirm": {
    zh: "升命座：消耗镜像卡「{name}」（Lv.{level}），{name2} 的命座 {constellation} → {constellation2}，并触发共鸣。消耗的卡不会返还。",
    en: "Raise Constellation: consume mirror card “{name}” (Lv.{level}). {name2}'s Constellation goes {constellation} → {constellation2}, and resonance triggers. The consumed card is not returned.",
  },
  "desk.cards.ascendSameConfirm": {
    zh: "升命座：消耗 1 张同名卡（还剩 {sameCardFuel} 张），{name} 的命座 {constellation} → {constellation2}。消耗的卡不会返还。",
    en: "Raise Constellation: consume 1 card of the same name ({sameCardFuel} left). {name}'s Constellation goes {constellation} → {constellation2}. The consumed card is not returned.",
  },
  "desk.cards.marketCoins": {
    zh: "市场 · 金币 {coins}",
    en: "Market · Coins {coins}",
  },
  "desk.cards.listPriceAria": {
    zh: "上架价格",
    en: "Listing price",
  },
  "desk.cards.listing": {
    zh: "上架中…",
    en: "Listing…",
  },
  "desk.cards.listed": {
    zh: "已上架",
    en: "Listed",
  },
  "desk.cards.listOnMarket": {
    zh: "上架市场",
    en: "List on market",
  },
  "desk.cards.confirmList": {
    zh: "确认上架",
    en: "Confirm listing",
  },
  "desk.cards.listConfirmMsg": {
    zh: "以 {toLocaleString} 金币上架 {name}？上架后其他玩家可以直接买下，你可以随时下架。",
    en: "List {name} for {toLocaleString} coins? Other players can buy it outright, and you can delist it any time.",
  },
  "desk.cards.listLocked": {
    zh: "{progress}，现在不能上架。",
    en: "{progress}. Listing isn't available yet.",
  },
  "desk.cards.skills": {
    zh: "技能",
    en: "Skills",
  },
  "desk.cards.rerollCostInfo": {
    zh: "{selectReady} · {shards} {rarity} 碎片 + {coins} 金币",
    en: "{selectReady} · {shards} {rarity} shards + {coins} coins",
  },
  "desk.cards.passive": {
    zh: "被动",
    en: "Passive",
  },
  "desk.cards.activeAp": {
    zh: "主动 · {ap} AP",
    en: "Active · {ap} AP",
  },
  "desk.cards.listedNoReroll": {
    zh: "已上架市场的卡不能洗技能",
    en: "Cards listed on the market can't reroll skills",
  },
  "desk.cards.rerolling": {
    zh: "洗技能中…",
    en: "Rerolling…",
  },
  "desk.cards.hidePicker": {
    zh: "收起自选",
    en: "Hide picker",
  },
  "desk.cards.pickReplacement": {
    zh: "自选替换",
    en: "Pick replacement",
  },
  "desk.cards.reroll": {
    zh: "重洗",
    en: "Reroll",
  },
  "desk.cards.heroNoReroll": {
    zh: "本体卡的技能由问卷决定，不能洗技能。",
    en: "A signature card's skills are set by the questionnaire and can't be rerolled.",
  },
  "desk.cards.listedNoRerollHint": {
    zh: "已上架市场的卡不能洗技能，下架后才能洗。",
    en: "Cards listed on the market can't reroll skills. Delist the card first.",
  },
  "desk.cards.dispose": {
    zh: "处置",
    en: "Dispose",
  },
  "desk.cards.listedNoDismantle": {
    zh: "已上架市场的卡不能分解",
    en: "Cards listed on the market can't be dismantled",
  },
  "desk.cards.dismantling": {
    zh: "分解中…",
    en: "Dismantling…",
  },
  "desk.cards.dismantleBtn": {
    zh: "分解此卡 · 得 {SHARDS_PER_DISMANTLE} 个{rarity}碎片",
    en: "Dismantle this card · get {SHARDS_PER_DISMANTLE} {rarity} shards",
  },
  "desk.cards.confirmDismantle": {
    zh: "确认分解",
    en: "Confirm dismantle",
  },
  "desk.cards.dismantleConfirmMsg": {
    zh: "分解这张 {name}？获得 {SHARDS_PER_DISMANTLE} 个 {rarity} 碎片{dismantleExp}{dismantleEssence}，卡会消失。",
    en: "Dismantle this {name}? You get {SHARDS_PER_DISMANTLE} {rarity} shards{dismantleExp}{dismantleEssence}, and the card will be gone.",
  },
  "desk.cards.codexBaseNote": {
    zh: "图鉴数据 · 基础数值（Lv.1 / 0 命座），实际养成的卡面以卡册为准。",
    en: "Codex data · base stats (Lv.1 / Constellation 0). Your actual card stats are in the album.",
  },
  "desk.cards.dismantleNote": {
    zh: "分解得到 {SHARDS_PER_DISMANTLE} 个{rarity}碎片，碎片用于洗技能，洗技能要消耗同品质碎片。闪卡另给精华，精华只用于镀闪。已投入的经验按比例返还到经验。",
    en: "Dismantling gives {SHARDS_PER_DISMANTLE} {rarity} shards. Shards are spent on skill rerolls, which cost shards of the same rarity. Foil cards also give essence, which is only used for foiling. EXP already invested is refunded proportionally to EXP.",
  },
  "desk.cards.viewOsuProfile": {
    zh: "查看 osu! 主页",
    en: "View osu! profile",
  },
  // panels/cards/CardStatsBars.tsx
  "desk.cards.statHealth": {
    zh: "生命",
    en: "Health",
  },
  "desk.cards.statAttack": {
    zh: "攻击",
    en: "Attack",
  },
  "desk.cards.statDefense": {
    zh: "防御",
    en: "Defense",
  },
  "desk.cards.statIntelligence": {
    zh: "智力",
    en: "Intelligence",
  },
  "desk.cards.levelBase": {
    zh: "等级基底 {toLocaleString}",
    en: "Level base {toLocaleString}",
  },
  "desk.cards.conBonus": {
    zh: "命座 +{toLocaleString}",
    en: "Constellation +{toLocaleString}",
  },
  "desk.cards.resBonus": {
    zh: "共鸣 +{toLocaleString}",
    en: "Resonance +{toLocaleString}",
  },
  "desk.cards.chipBonus": {
    zh: "芯片 +{toLocaleString}",
    en: "Chip +{toLocaleString}",
  },
  "desk.cards.penBonus": {
    zh: "穿透 +{penPct}%",
    en: "Pierce +{penPct}%",
  },
  "desk.cards.upkeepBonus": {
    zh: "维护 +{upkeepPct}%",
    en: "Upkeep +{upkeepPct}%",
  },
  "desk.cards.interruptBonus": {
    zh: "打断 +{interruptPct}%",
    en: "Interrupt +{interruptPct}%",
  },
  "desk.cards.hintMismatch": {
    zh: "含跨属性伤害技",
    en: "Has off-element damage skills",
  },
  "desk.cards.hintClunkyAp": {
    zh: "主动技均 ≥2 AP",
    en: "All active skills cost ≥2 AP",
  },
  "desk.cards.skillLowTitle": {
    zh: "技能评估偏低（×{toFixed}）{length}，点击查看构成",
    en: "Skill rating is low (×{toFixed}){length}. Click to see the breakdown",
  },
  "desk.cards.formulaToggleTitle": {
    zh: "展开或收起 BP 四段计算构成",
    en: "Expand or collapse the four-part BP breakdown",
  },
  "desk.cards.breakdownToggle": {
    zh: "构成 {showFormula}",
    en: "Breakdown {showFormula}",
  },
  "desk.cards.partCritHit": {
    zh: "暴击/命中",
    en: "Crit/Hit",
  },
  "desk.cards.partPierce": {
    zh: "穿透",
    en: "Pierce",
  },
  "desk.cards.partUpkeep": {
    zh: "维护",
    en: "Upkeep",
  },
  "desk.cards.partInterrupt": {
    zh: "打断",
    en: "Interrupt",
  },
  "desk.cards.utilityUsed": {
    zh: "已吃{join}",
    en: "Uses {join}",
  },
  "desk.cards.utilityNone": {
    zh: "未吃暴击/穿透/维护",
    en: "No crit/pierce/upkeep used",
  },
  "desk.cards.setupGreat": {
    zh: "配置优秀",
    en: "Great setup",
  },
  "desk.cards.setupBalanced": {
    zh: "配置均衡",
    en: "Balanced setup",
  },
  "desk.cards.effectiveStat": {
    zh: "有效面板",
    en: "Effective stat",
  },
  "desk.cards.timesAffix": {
    zh: "× 词条",
    en: "× Affix",
  },
  "desk.cards.timesSkill": {
    zh: "× 技能",
    en: "× Skills",
  },
  "desk.cards.timesTrait": {
    zh: "× 特质",
    en: "× Trait",
  },
  "desk.cards.jobCoef": {
    zh: "职业系数 ×{v}",
    en: "Job coefficient ×{v}",
  },
  "desk.cards.statsJobWeight": {
    zh: "四维与职业加权 ×{v}",
    en: "Four stats & job weighting ×{v}",
  },
  "desk.cards.affixUtility": {
    zh: "词条效用",
    en: "Affix utility",
  },
  "desk.cards.skillRating": {
    zh: "技能评估",
    en: "Skill rating",
  },
  "desk.cards.traitBonus": {
    zh: "特质加成",
    en: "Trait bonus",
  },
  "desk.cards.active": {
    zh: "已生效",
    en: "Active",
  },
  "desk.cards.noExtraBonus": {
    zh: "无额外加成",
    en: "No extra bonus",
  },
  "desk.cards.multiplierAria": {
    zh: "面板倍率切换",
    en: "Stat multiplier",
  },
  "desk.cards.rawX1": {
    zh: "原始 ×1",
    en: "Raw ×1",
  },
  "desk.cards.battleX5": {
    zh: "实战 ×5",
    en: "In battle ×5",
  },
  "desk.cards.battleStats": {
    zh: "战斗属性",
    en: "Battle stats",
  },
  "desk.cards.individualValue": {
    zh: "个体值",
    en: "Individual value",
  },
  "desk.cards.hit": {
    zh: "命中",
    en: "Hit",
  },
  "desk.cards.crit": {
    zh: "暴击",
    en: "Crit",
  },
  "desk.cards.critDamage": {
    zh: "暴击伤害",
    en: "Crit damage",
  },
  "desk.cards.extraBoost": {
    zh: "额外增幅",
    en: "Extra boosts",
  },
  "desk.cards.none": {
    zh: "无",
    en: "None",
  },
  // panels/cards/CodexPanel.tsx
  "desk.cards.filterAll": {
    zh: "全部",
    en: "All",
  },
  "desk.cards.filterOwned": {
    zh: "已收集",
    en: "Collected",
  },
  "desk.cards.filterUnseen": {
    zh: "未见",
    en: "Unseen",
  },
  "desk.cards.sortBy": {
    zh: "按{label}",
    en: "By {label}",
  },
  "desk.cards.statsLoadFail": {
    zh: "加载统计失败",
    en: "Failed to load stats",
  },
  "desk.cards.codexLoadFail": {
    zh: "加载图鉴失败",
    en: "Failed to load codex",
  },
  "desk.cards.allRarities": {
    zh: "全部品质",
    en: "All rarities",
  },
  "desk.cards.collectionProgress": {
    zh: "收集进度",
    en: "Collection progress",
  },
  "desk.cards.allCards": {
    zh: "全部卡牌",
    en: "All cards",
  },
  "desk.cards.totalCards": {
    zh: "{total} 张",
    en: "Cards: {total}",
  },
  "desk.cards.statsError": {
    zh: "统计加载失败：{statsError}",
    en: "Failed to load stats: {statsError}",
  },
  "desk.cards.countryRegion": {
    zh: "国家或地区",
    en: "Country or region",
  },
  "desk.cards.collectFilterAria": {
    zh: "收集筛选",
    en: "Collection filter",
  },
  "desk.cards.dimUnseen": {
    zh: "暗化未见",
    en: "Dim unseen",
  },
  "desk.cards.dimUnseenTitle": {
    zh: "未收集的卡以半透明暗化显示",
    en: "Uncollected cards are shown dimmed and semi-transparent",
  },
  "desk.cards.cardsUnit": {
    zh: "张",
    en: "cards",
  },
  "desk.cards.dotCollected": {
    zh: "· 已收集",
    en: "· Collected",
  },
  "desk.cards.codexError": {
    zh: "图鉴读取失败：{error}",
    en: "Failed to load codex: {error}",
  },
  "desk.cards.rowAria": {
    zh: "{name}，{rarity}{unseen}，查看图鉴详情",
    en: "{name}, {rarity}{unseen}, view codex details",
  },
  // panels/cards/DeckPanel.tsx
  "desk.cards.onSale": {
    zh: "在售",
    en: "On sale",
  },
  "desk.cards.onExpedition": {
    zh: "出征中",
    en: "On expedition",
  },
  "desk.cards.deckTag": {
    zh: "配队",
    en: "Deck",
  },
  "desk.cards.deckSubtitle": {
    zh: "从卡册里挑选最多 {DECK_SIZE} 张卡",
    en: "Pick up to {DECK_SIZE} cards from your album",
  },
  "desk.cards.loginToDeck": {
    zh: "登录后配队",
    en: "Log in to build a deck",
  },
  "desk.cards.loginToDeckText": {
    zh: "登录后可以保存主卡组。出征时也能直接从卡册选人。",
    en: "Log in to save your main deck. You can also pick cards straight from your album when setting out.",
  },
  "desk.cards.deckSaveFail": {
    zh: "卡组没存上：{reason}。重开配队可重试。",
    en: "Deck wasn't saved: {reason}. Reopen the deck page to retry.",
  },
  "desk.cards.deckOnExpedition": {
    zh: "卡组里有卡正在出征，远征结束后再改",
    en: "Some cards in your deck are on an expedition. Edit it after the expedition ends",
  },
  "desk.cards.blockListed": {
    zh: "这张卡正在市场挂单，先下架再放进卡组",
    en: "This card is listed on the market. Delist it before adding it to the deck.",
  },
  "desk.cards.blockLocked": {
    zh: "这张卡正在出征中，远征结束后才能放进卡组",
    en: "This card is on an expedition. It can join the deck after the expedition ends.",
  },
  "desk.cards.deckFullTake": {
    zh: "卡组最多 {DECK_SIZE} 张：先拿下一张，或拖到格子上换下来",
    en: "Deck holds up to {DECK_SIZE} cards: remove one first, or drag onto a slot to swap",
  },
  "desk.cards.cardGone": {
    zh: "这张卡不在卡册里了",
    en: "This card is no longer in your album",
  },
  "desk.cards.deckFullSwap": {
    zh: "卡组最多 {DECK_SIZE} 张：拖到有卡的格子上换下来",
    en: "Deck holds up to {DECK_SIZE} cards: drag onto a filled slot to swap",
  },
  "desk.cards.noEligible": {
    zh: "当前筛选下没有能放进卡组的卡",
    en: "No cards in the current filter can go in the deck",
  },
  "desk.cards.onlyFound": {
    zh: "只找到 {length} 张能放的卡，先配上这些",
    en: "Only {length} eligible cards found; adding those",
  },
  "desk.cards.autoApplied": {
    zh: "已按当前筛选一键配队",
    en: "Auto lineup applied using the current filters",
  },
  "desk.cards.mainDeckCount": {
    zh: "主卡组 {length} / {DECK_SIZE}",
    en: "Main deck {length} / {DECK_SIZE}",
  },
  "desk.cards.lockedOnExpedition": {
    zh: "出征中 · 锁定",
    en: "On expedition · locked",
  },
  "desk.cards.cardPool": {
    zh: "卡池",
    en: "Card pool",
  },
  "desk.cards.sortMethod": {
    zh: "排序方式",
    en: "Sort by",
  },
  "desk.cards.sortDescToAsc": {
    zh: "当前从高到低，切换为从低到高",
    en: "Currently high to low; switch to low to high",
  },
  "desk.cards.sortAscToDesc": {
    zh: "当前从低到高，切换为从高到低",
    en: "Currently low to high; switch to high to low",
  },
  "desk.cards.highToLow": {
    zh: "从高到低",
    en: "High to low",
  },
  "desk.cards.lowToHigh": {
    zh: "从低到高",
    en: "Low to high",
  },
  "desk.cards.eligibleOnly": {
    zh: "只看能放的",
    en: "Eligible only",
  },
  "desk.cards.eligibleOnlyTitle": {
    zh: "藏起在售、出征中的卡",
    en: "Hide cards that are on sale or on expedition",
  },
  "desk.cards.tryAgain": {
    zh: "再取一次",
    en: "Try again",
  },
  "desk.cards.flippingAlbum": {
    zh: "正在翻卡册……",
    en: "Flipping through the album…",
  },
  "desk.cards.albumEmpty": {
    zh: "卡册里还没有卡，先去抽卡开一包吧。",
    en: "No cards in your album yet. Go open a pack first.",
  },
  "desk.cards.noCardsMatch": {
    zh: "没有符合条件的卡。",
    en: "No cards match.",
  },
  "desk.cards.cardAria": {
    zh: "{name}，战力 {power}{order}",
    en: "{name}, power {power}{order}",
  },
  "desk.cards.showMore": {
    zh: "显示更多（{length} / {length2}）",
    en: "Show more ({length} / {length2})",
  },
  "desk.cards.mainDeck": {
    zh: "主卡组",
    en: "Main deck",
  },
  "desk.cards.deckBringNote": {
    zh: "出征只能从这 {DECK_SIZE} 张里带",
    en: "Expeditions can only bring cards from these {DECK_SIZE}",
  },
  "desk.cards.dragHint2": {
    zh: "从左边卡池或桌上拖卡进格子，拖到别的格子换位置；右键卡看详情",
    en: "Drag cards from the pool on the left or from the desk into slots; drag onto another slot to swap. Right-click a card for details",
  },
  "desk.cards.totalPower": {
    zh: "总战力",
    en: "Total power",
  },
  "desk.cards.jobMixAria": {
    zh: "职业分布",
    en: "Job mix",
  },
  "desk.cards.jobCount": {
    zh: "{v} {count} 张",
    en: "{v}: {count}",
  },
  "desk.cards.marchingLead": {
    zh: "卡组里有",
    en: "Deck cards on expedition:",
  },
  "desk.cards.marchingTail": {
    zh: "张卡正在出征，远征结算后才能改卡组。现在只能看、能带这队继续远征。",
    en: "— the deck can be edited after the expedition settles. For now you can only view it, or take this team out again.",
  },
  "desk.cards.autoLineup": {
    zh: "一键配队",
    en: "Auto lineup",
  },
  "desk.cards.autoLineupTitle": {
    zh: "按左边当前的筛选挑一队",
    en: "Pick a team using the current filters on the left",
  },
  "desk.cards.clearConfirmMsg": {
    zh: "把 {length} 张卡都拿出卡组？卡还在卡册里。",
    en: "Remove all {length} cards from the deck? They stay in your album.",
  },
  "desk.cards.autoLineupNote": {
    zh: "一键配队会按左侧筛选条件挑选卡牌。远征准备时可以重新选人。",
    en: "Auto lineup picks cards using the filters on the left. You can pick a different team when preparing an expedition.",
  },
  "desk.cards.setOutWithTeam": {
    zh: "带这队去远征",
    en: "Set out with this team",
  },
  "desk.cards.saveFailed": {
    zh: "保存失败：{failure}",
    en: "Save failed: {failure}",
  },
  "desk.cards.discardDraftConflict": {
    zh: "放弃草稿，按服务端的卡组重新摆",
    en: "Discard the draft and reload the deck from the server",
  },
  "desk.cards.discardUnsaved": {
    zh: "放弃没存上的改动",
    en: "Discard unsaved changes",
  },
  "desk.cards.discardRefresh": {
    zh: "放弃并刷新",
    en: "Discard & refresh",
  },
  "desk.cards.discard": {
    zh: "放弃",
    en: "Discard",
  },
  "desk.cards.statusLocked": {
    zh: "出征中 · 暂不保存",
    en: "On expedition · not saving",
  },
  "desk.cards.statusSaving": {
    zh: "自动保存中…",
    en: "Auto-saving…",
  },
  "desk.cards.statusSaved": {
    zh: "已自动保存 · {savedTime}",
    en: "Auto-saved · {savedTime}",
  },
  "desk.cards.statusUnsaved": {
    zh: "尚未保存",
    en: "Not saved yet",
  },
  // panels/cards/DeskCardDetail.tsx
  "desk.cards.tabTrain": {
    zh: "养成",
    en: "Train",
  },
  "desk.cards.tabManage": {
    zh: "交易 / 处置",
    en: "Trade / dispose",
  },
  "desk.cards.fullDetail2": {
    zh: "完整详情 / 养成 ↗",
    en: "Full details / Train ↗",
  },
  "desk.cards.tabsAria3": {
    zh: "卡牌操作分区",
    en: "Card actions",
  },
  "desk.cards.pickSkillAria": {
    zh: "可以自选技能",
    en: "You can pick a skill",
  },
  "desk.cards.breakthroughUpgrade": {
    zh: "突破升级（{btCoins} 金币）",
    en: "Breakthrough upgrade ({btCoins} coins)",
  },
  "desk.cards.levelUpTo": {
    zh: "升到 Lv.{level} · {need} EXP",
    en: "Reach Lv.{level} · {need} EXP",
  },
  "desk.cards.atLevelCap": {
    zh: "已经是 Lv.{cap}，不能再升了。",
    en: "Already Lv.{cap}. Can't level up any further.",
  },
  "desk.cards.expShort": {
    zh: "还差 {toLocaleString} EXP 升到 Lv.{level}，可以从下面的经验补。",
    en: "{toLocaleString} EXP short of Lv.{level}. Top up from EXP below.",
  },
  "desk.cards.expPoolHint": {
    zh: "远征累计获得，可分给任意卡",
    en: "Earned on expeditions; can be given to any card",
  },
  "desk.cards.allocating2": {
    zh: "分配中…",
    en: "Allocating…",
  },
  "desk.cards.useAll": {
    zh: "全部投入 (+{toLocaleString})",
    en: "Use all (+{toLocaleString})",
  },
  "desk.cards.customAria": {
    zh: "自定义分配经验值",
    en: "Custom EXP amount to allocate",
  },
  "desk.cards.allocate": {
    zh: "分配",
    en: "Allocate",
  },
  "desk.cards.confirmAllocate": {
    zh: "确认分配",
    en: "Confirm allocation",
  },
  "desk.cards.allocateMsg": {
    zh: "从经验分 {toLocaleString} EXP 给 {name}（经验 {toLocaleString2} → {toLocaleString3}）。分出去的经验不能直接收回，分解这张卡时会按比例返还到经验（回收不返还经验）。",
    en: "Allocate {toLocaleString} EXP from EXP to {name} (EXP {toLocaleString2} → {toLocaleString3}). Allocated EXP can't be taken back directly. Dismantling this card returns a share of it to EXP (recycling doesn't refund EXP).",
  },
  "desk.cards.foil": {
    zh: "镀闪",
    en: "Foil",
  },
  "desk.cards.rerollFoilDesc": {
    zh: "重抽这张卡的全息特效",
    en: "Reroll this card's holo effect",
  },
  "desk.cards.applyFoilDesc": {
    zh: "镀成闪卡，卡面带闪光",
    en: "Foil this card so it shimmers",
  },
  "desk.cards.foilNeeded": {
    zh: "/ 需要 {foil}",
    en: "/ {foil} needed",
  },
  "desk.cards.rerollFoilBtn": {
    zh: "重抽特效 · {FOIL_REROLL_COST}",
    en: "Reroll effect · {FOIL_REROLL_COST}",
  },
  "desk.cards.essenceNote": {
    zh: "精华只来自分解闪卡，用于镀闪和重抽特效。",
    en: "Essence only comes from dismantling foil cards. It's used to foil cards and reroll effects.",
  },
  "desk.cards.confirmReroll": {
    zh: "确认重抽",
    en: "Confirm reroll",
  },
  "desk.cards.rerollFoilMsg": {
    zh: "消耗 {FOIL_REROLL_COST} 闪卡精华（{toLocaleString} → {toLocaleString2}），给 {name} 随机换一种全息特效。只改外观，抽到哪种算哪种。",
    en: "Spend {FOIL_REROLL_COST} foil essence ({toLocaleString} → {toLocaleString2}) to randomly swap {name}'s holo effect. Cosmetic only; you get whatever comes up.",
  },
  "desk.cards.confirmFoil": {
    zh: "确认镀闪",
    en: "Confirm foil",
  },
  "desk.cards.foilMsg": {
    zh: "消耗 {FOIL_COST} 闪卡精华（{toLocaleString} → {toLocaleString2}），把 {name} 镀成闪卡。镀闪后不能撤销。",
    en: "Spend {FOIL_COST} foil essence ({toLocaleString} → {toLocaleString2}) to foil {name}. This can't be undone.",
  },
  "desk.cards.modChips": {
    zh: "MOD 芯片",
    en: "MOD chips",
  },
  "desk.cards.constellationAria": {
    zh: "命座 {constellation} / {conCap}",
    en: "Constellation {constellation} / {conCap}",
  },
  "desk.cards.constellationMax": {
    zh: "命座已满。",
    en: "Constellation maxed.",
  },
  "desk.cards.toConstellation": {
    zh: "升到 {constellation} 命",
    en: "Up to constellation {constellation}",
  },
  "desk.cards.powerPerCon": {
    zh: "战力 +{round}% / 命",
    en: "Power +{round}% per constellation",
  },
  "desk.cards.mirrorNote": {
    zh: "本体卡升命座消耗 1 张镜像卡，同时触发一次共鸣，随机加一项属性。每张镜像卡只能共鸣一次。",
    en: "Raising a signature card's constellation consumes 1 mirror card and triggers a resonance that adds a random stat. Each mirror card can resonate only once.",
  },
  "desk.cards.hideMirrors": {
    zh: "收起镜像卡",
    en: "Hide mirror cards",
  },
  "desk.cards.raiseCon": {
    zh: "升命座 {constellation} → {constellation2}",
    en: "Raise constellation {constellation} → {constellation2}",
  },
  "desk.cards.mirrorsAvailable": {
    zh: "可用镜像卡 {length} 张",
    en: "Mirror cards available: {length}",
  },
  "desk.cards.sameNameFail": {
    zh: "同名卡读取失败，点上方「重试」",
    en: "Couldn't load same-name cards. Hit “Retry” above.",
  },
  "desk.cards.consumeSameName": {
    zh: "消耗 1 张同名卡 · 持有 {sameCardFuel} 张",
    en: "Consumes 1 same-name card · you have {sameCardFuel}",
  },
  "desk.cards.pickMirror2": {
    zh: "选一张镜像卡消耗（同时触发共鸣）",
    en: "Pick a mirror card to consume (also triggers a resonance)",
  },
  "desk.cards.alreadyResonated": {
    zh: "该镜像卡已提供过共鸣",
    en: "This mirror card has already provided a resonance",
  },
  "desk.cards.consumeToRaise": {
    zh: "消耗 {name} 升命座",
    en: "Consume {name} to raise constellation",
  },
  "desk.cards.resonatedTag": {
    zh: "（已共鸣）",
    en: "(resonated)",
  },
  "desk.cards.confirmRaiseCon": {
    zh: "确认升命座",
    en: "Confirm",
  },
  "desk.cards.raiseConMirrorMsg": {
    zh: "升命座：消耗镜像卡「{name}」（Lv.{level}），{name2} 的命座 {constellation} → {constellation2}，并触发共鸣。消耗的卡不会返还。",
    en: "Raise constellation: consume mirror card “{name}” (Lv.{level}); {name2}'s constellation {constellation} → {constellation2}, and trigger a resonance. The consumed card isn't refunded.",
  },
  "desk.cards.raiseConSameMsg": {
    zh: "升命座：消耗 1 张同名卡（还剩 {sameCardFuel} 张），{name} 的命座 {constellation} → {constellation2}。消耗的卡不会返还。",
    en: "Raise constellation: consume 1 same-name card ({sameCardFuel} left); {name}'s constellation {constellation} → {constellation2}. The consumed card isn't refunded.",
  },
  "desk.cards.noResonance2": {
    zh: "尚无共鸣记录，升命座吞噬镜像卡可获得属性加成。",
    en: "No resonances yet. Raise a constellation by consuming a mirror card to gain stat bonuses.",
  },
  "desk.cards.rerollCost": {
    zh: "· {shards} {rarity} 碎片 + {coins} 金币",
    en: "· {shards} {rarity} shards + {coins} coins",
  },
  "desk.cards.pickReady": {
    zh: "已触发逢 {pityInterval} 自选",
    en: "Pick unlocked (every {pityInterval} rerolls)",
  },
  "desk.cards.rerollPity": {
    zh: "洗技能保底 {skillRerollCount}/{pityInterval}",
    en: "Reroll guarantee {skillRerollCount}/{pityInterval}",
  },
  "desk.cards.shardsHint": {
    zh: "洗技能消耗；分解同品质的卡获得",
    en: "Spent on skill rerolls; gained by dismantling cards of the same rarity",
  },
  "desk.cards.elementSuffix": {
    zh: "{v}属性",
    en: "{v} element",
  },
  "desk.cards.activeAp2": {
    zh: "主动 {ap} AP",
    en: "Active {ap} AP",
  },
  "desk.cards.rerolling2": {
    zh: "洗技能中…",
    en: "Rerolling skills…",
  },
  "desk.cards.listedNoRerollHint2": {
    zh: "已上架市场的卡不能洗技能，下架后才能洗。",
    en: "Cards listed on the market can't reroll skills. Unlist first.",
  },
  "desk.cards.listMsg": {
    zh: "以 {toLocaleString} 金币上架 {name}？上架后其他玩家可以直接买下，你可以随时下架。",
    en: "List {name} for {toLocaleString} coins? Other players can buy it right away, and you can unlist it any time.",
  },
  "desk.cards.marketLocked": {
    zh: "{progress}，现在不能上架。",
    en: "{progress}. You can't list cards yet.",
  },
  "desk.cards.dismantleBtn2": {
    zh: "分解此卡 · 得 {SHARDS_PER_DISMANTLE} 个{rarity}碎片",
    en: "Dismantle · get {SHARDS_PER_DISMANTLE} {rarity} shards",
  },
  "desk.cards.dismantleNote2": {
    zh: "分解得到 {SHARDS_PER_DISMANTLE} 个{rarity}碎片，碎片用于洗技能，洗技能要消耗同品质碎片。闪卡另给精华，精华只用于镀闪。已投入的经验按比例返还到经验。",
    en: "Dismantling gives {SHARDS_PER_DISMANTLE} {rarity} shards. Shards are used for skill rerolls, which cost shards of the same rarity. Foil cards also give essence, which is only used for foiling. EXP you've invested is partly returned to EXP.",
  },
  "desk.cards.osuProfile": {
    zh: "osu! 资料",
    en: "osu! profile",
  },
  "desk.cards.countryRegion2": {
    zh: "国家 / 地区",
    en: "Country / region",
  },
  "desk.cards.globalRank": {
    zh: "全球排名",
    en: "Global rank",
  },
  "desk.cards.performance": {
    zh: "表现分",
    en: "pp",
  },
  "desk.cards.codexDataNote": {
    zh: "图鉴数据 · 基础数值（Lv.1 / 0 命座），实际养成的卡面以卡册为准。",
    en: "Codex data · base stats (Lv.1 / constellation 0). Cards you've leveled up are shown as in your album.",
  },
  "desk.cards.heroBoundNote": {
    zh: "本体卡绑定在你的账号上，不能上架或分解。",
    en: "Your signature card is bound to your account and can't be listed or dismantled.",
  },
  // panels/cards/ModChipPanel.tsx
  "desk.cards.modDt": {
    zh: "加速",
    en: "Double Time",
  },
  "desk.cards.modHd": {
    zh: "隐匿",
    en: "Hidden",
  },
  "desk.cards.modHr": {
    zh: "高压",
    en: "Hard Rock",
  },
  "desk.cards.modEz": {
    zh: "宽松",
    en: "Easy",
  },
  "desk.cards.modNf": {
    zh: "兜底",
    en: "No Fail",
  },
  "desk.cards.modSd": {
    zh: "赌狗",
    en: "Sudden Death",
  },
  "desk.cards.modFl": {
    zh: "聚光",
    en: "Flashlight",
  },
  "desk.cards.statAtk": {
    zh: "攻击",
    en: "ATK",
  },
  "desk.cards.statInt": {
    zh: "智力",
    en: "INT",
  },
  "desk.cards.statDef": {
    zh: "防御",
    en: "DEF",
  },
  "desk.cards.statHp": {
    zh: "生命",
    en: "HP",
  },
  "desk.cards.statCrit": {
    zh: "暴击率",
    en: "Crit rate",
  },
  "desk.cards.statUpkeep": {
    zh: "回合维护",
    en: "Turn upkeep",
  },
  "desk.cards.statPen": {
    zh: "穿透",
    en: "Penetration",
  },
  "desk.cards.opFailed": {
    zh: "操作失败，请稍后重试",
    en: "Action failed. Try again later.",
  },
  "desk.cards.boundSuffix": {
    zh: " · 绑定",
    en: " · Bound",
  },
  "desk.cards.equippedHere": {
    zh: "装在这张卡上",
    en: "Equipped on this card",
  },
  "desk.cards.equippedElsewhere": {
    zh: "装在别的卡上",
    en: "Equipped on another card",
  },
  "desk.cards.listedOnMarket": {
    zh: "市场挂单中",
    en: "Listed on market",
  },
  "desk.cards.idle": {
    zh: "空闲",
    en: "Idle",
  },
  "desk.cards.chipsTitle": {
    zh: "MOD 芯片 · 升级素材 {material}",
    en: "MOD chips · upgrade material {material}",
  },
  "desk.cards.slotN": {
    zh: "槽 {index}",
    en: "Slot {index}",
  },
  "desk.cards.slotEmpty": {
    zh: "空",
    en: "Empty",
  },
  "desk.cards.saveSlots": {
    zh: "保存槽位",
    en: "Save slots",
  },
  "desk.cards.slotsSaved": {
    zh: "槽位已保存",
    en: "Slots saved",
  },
  "desk.cards.loadingChips": {
    zh: "正在读取芯片背包…",
    en: "Loading chip inventory…",
  },
  "desk.cards.chipsLoadFail": {
    zh: "芯片背包没读出来，关掉卡牌详情再打开试试。",
    en: "Couldn't load the chip inventory. Close the card details and reopen them.",
  },
  "desk.cards.noChips": {
    zh: "还没有芯片。远征宝箱、精英和 Boss 会掉落，也能在下面的芯片市场买到。",
    en: "No chips yet. Expedition chests, elites and bosses drop them, and you can buy them in the chip market below.",
  },
  "desk.cards.upgradeCost": {
    zh: "升级（{coins} 金币 + {material} 素材）",
    en: "Upgrade ({coins} coins + {material} material)",
  },
  "desk.cards.upgraded": {
    zh: "已升级",
    en: "Upgraded",
  },
  "desk.cards.dismantleChip": {
    zh: "分解（+{dismantleMaterial} 素材）",
    en: "Dismantle (+{dismantleMaterial} material)",
  },
  "desk.cards.chipDismantled": {
    zh: "已分解，得到 {dismantleMaterial} 素材",
    en: "Dismantled for {dismantleMaterial} material",
  },
  "desk.cards.pricePlaceholder": {
    zh: "售价",
    en: "Price",
  },
  "desk.cards.listChip": {
    zh: "挂单",
    en: "List",
  },
  "desk.cards.needPrice": {
    zh: "先填一个大于 0 的整数售价",
    en: "Enter a whole-number price above 0 first",
  },
  "desk.cards.chipListed": {
    zh: "已挂单（先付税与押金 {upfrontTotal} 金币）",
    en: "Listed (tax and deposit paid up front: {upfrontTotal} coins)",
  },
  "desk.cards.unlist": {
    zh: "下架",
    en: "Unlist",
  },
  "desk.cards.unlisted": {
    zh: "已下架",
    en: "Unlisted",
  },
  "desk.cards.chipMarket": {
    zh: "芯片市场",
    en: "Chip market",
  },
  "desk.cards.noChipListings": {
    zh: "暂时没有人挂售芯片。",
    en: "Nobody is selling chips right now.",
  },
  "desk.cards.priceCoins": {
    zh: "{price} 金币",
    en: "{price} coins",
  },
  "desk.cards.buy": {
    zh: "购买",
    en: "Buy",
  },
  "desk.cards.bought": {
    zh: "已购买",
    en: "Purchased",
  },
  // panels/cards/MysteryQuestionnaire.tsx
  "desk.cards.qPosition": {
    zh: "你的本体卡想站在哪个位置？",
    en: "Where should your signature card stand?",
  },
  "desk.cards.jobTank": {
    zh: "坦克",
    en: "Tank",
  },
  "desk.cards.jobWarrior": {
    zh: "战士",
    en: "Warrior",
  },
  "desk.cards.jobMage": {
    zh: "法师",
    en: "Mage",
  },
  "desk.cards.jobSupport": {
    zh: "辅助",
    en: "Support",
  },
  "desk.cards.qSkillRole": {
    zh: "你希望技能主要做什么？",
    en: "What should your skills mainly do?",
  },
  "desk.cards.roleDamage": {
    zh: "输出",
    en: "Damage",
  },
  "desk.cards.roleHold": {
    zh: "稳守",
    en: "Hold the line",
  },
  "desk.cards.roleSupport": {
    zh: "辅助队友",
    en: "Support allies",
  },
  "desk.cards.roleControl": {
    zh: "控场拆支援",
    en: "Control & break support",
  },
  "desk.cards.qSkillKind": {
    zh: "你更想要哪种技能？",
    en: "Which kind of skill do you prefer?",
  },
  "desk.cards.kindActive": {
    zh: "以主动为主",
    en: "Mostly active",
  },
  "desk.cards.kindBalanced": {
    zh: "主动和被动均衡",
    en: "Balanced active and passive",
  },
  "desk.cards.kindPassive": {
    zh: "以被动为主",
    en: "Mostly passive",
  },
  "desk.cards.qPlayerType": {
    zh: "你最像哪种玩家？（选择后将同步覆写全服所有你的卡牌特质）",
    en: "Which kind of player are you? (Your choice overwrites the traits of all your cards on the server)",
  },
  "desk.cards.openFailed": {
    zh: "开启神秘卡包失败",
    en: "Couldn't open the Mystery Pack",
  },
  "desk.cards.dialogAria": {
    zh: "神秘卡包问卷",
    en: "Mystery Pack questionnaire",
  },
  "desk.cards.stepTitle": {
    zh: "神秘卡包 · 第 {step} / {length} 问",
    en: "Mystery Pack · Question {step} of {length}",
  },
  "desk.cards.prevStep": {
    zh: "上一步",
    en: "Back",
  },
  "desk.cards.nextStep": {
    zh: "下一步",
    en: "Next",
  },
  "desk.cards.opening": {
    zh: "开启中…",
    en: "Opening…",
  },
  "desk.cards.openPack": {
    zh: "开启卡包",
    en: "Open pack",
  },
  "desk.cards.stepShort": {
    zh: "神秘卡包 · {step} / {length}",
    en: "Mystery Pack · {step} / {length}",
  },
  // panels/cards/cardFilter.tsx
  "desk.cards.typePool": {
    zh: "普通卡",
    en: "Regular cards",
  },
  "desk.cards.typeMirror": {
    zh: "镜像卡",
    en: "Mirror cards",
  },
  "desk.cards.typeHero": {
    zh: "本体卡",
    en: "Signature cards",
  },
  "desk.cards.elementSkills": {
    zh: "{v}属性技能",
    en: "{v} element skills",
  },
  "desk.cards.skillTag": {
    zh: "技能：{name}",
    en: "Skill: {name}",
  },
  "desk.cards.regionTag": {
    zh: "地区：{item}",
    en: "Region: {item}",
  },
  "desk.cards.allCountries": {
    zh: "全部国家 / 地区",
    en: "All countries / regions",
  },
  "desk.cards.countrySearch": {
    zh: "输入国家名或代码…",
    en: "Enter a country name or code…",
  },
  "desk.cards.countriesFail": {
    zh: "地区列表加载失败",
    en: "Couldn't load the region list",
  },
  "desk.cards.allJobs": {
    zh: "全部职业",
    en: "All jobs",
  },
  "desk.cards.allElements": {
    zh: "全部属性",
    en: "All elements",
  },
  "desk.cards.active2": {
    zh: "主动",
    en: "Active",
  },
  "desk.cards.anySkill": {
    zh: "任意技能",
    en: "Any skill",
  },
  "desk.cards.passiveHint": {
    zh: " · 被动",
    en: " · Passive",
  },
  "desk.cards.skillJob": {
    zh: "技能职业",
    en: "Skill job",
  },
  "desk.cards.albumOnlyShowing": {
    zh: "卡册正在只看{join}",
    en: "Album is only showing {join}",
  },
  "desk.cards.activeOrPassive": {
    zh: "主动或被动",
    en: "Active or passive",
  },
  // panels/cards/useCardDetail.ts
  "desk.cards.loadFailMe": {
    zh: "精华 / 经验 / 金币",
    en: "Essence / EXP / Coins",
  },
  "desk.cards.loadFailFuel": {
    zh: "可熔卡",
    en: "Fusable cards",
  },
  "desk.cards.loadFailReroll": {
    zh: "洗技能信息",
    en: "Reroll info",
  },
  "desk.cards.resonanceLoadFailedMsg": {
    zh: "读取共鸣记录失败：{message}",
    en: "Couldn't load resonance records: {message}",
  },
  "desk.cards.resonanceLoadFailed": {
    zh: "读取共鸣记录失败",
    en: "Couldn't load resonance records",
  },
  "desk.cards.mirrorLoadFailedMsg": {
    zh: "读取镜像卡列表失败：{message}",
    en: "Couldn't load mirror cards: {message}",
  },
  "desk.cards.mirrorLoadFailed": {
    zh: "读取镜像卡列表失败",
    en: "Couldn't load mirror cards",
  },
  "desk.cards.errListed": {
    zh: "这张卡正在市场上架，请先下架后再操作",
    en: "This card is listed on the market. Unlist it first.",
  },
  "desk.cards.errInExpedition": {
    zh: "这张卡正在远征出征中，暂不能操作",
    en: "This card is on an expedition and can't be used right now",
  },
  "desk.cards.errNoCoins": {
    zh: "金币不足",
    en: "Not enough coins",
  },
  "desk.cards.errNoExp": {
    zh: "经验不足",
    en: "Not enough EXP",
  },
  "desk.cards.errNoMaterials": {
    zh: "材料不足",
    en: "Not enough materials",
  },
  "desk.cards.errAlreadyFoil": {
    zh: "这张卡已经是闪卡了",
    en: "This card is already foil",
  },
  "desk.cards.errLocked": {
    zh: "功能暂未解锁",
    en: "Not unlocked yet",
  },
  "desk.cards.errActionFailed": {
    zh: "操作失败",
    en: "Action failed",
  },
  "desk.cards.levelUpDone": {
    zh: "升级成功，消耗 {spent} EXP",
    en: "Level up! Spent {spent} EXP",
  },
  "desk.cards.expInvalid": {
    zh: "请输入大于 0 的整数经验值",
    en: "Enter a whole number of EXP greater than 0",
  },
  "desk.cards.expAllocated": {
    zh: "已从经验分配 +{toLocaleString} EXP",
    en: "Allocated +{toLocaleString} EXP from EXP",
  },
  "desk.cards.expListedBlock": {
    zh: "挂在市场上的卡不能分配经验，请先下架",
    en: "Cards listed on the market can't be given EXP. Unlist it first.",
  },
  "desk.cards.expMaxLevel": {
    zh: "已经满级，不需要经验了",
    en: "Already max level, no EXP needed",
  },
  "desk.cards.expAllocFailed": {
    zh: "经验分配失败",
    en: "EXP allocation failed",
  },
  "desk.cards.constellationResonance": {
    zh: "命座 +1 · 共鸣 +{toFixed}% {attribute}",
    en: "Constellation +1 · Resonance +{toFixed}% {attribute}",
  },
  "desk.cards.constellationSlotsFull": {
    zh: "命座 +1（共鸣槽位已满）",
    en: "Constellation +1 (resonance slots full)",
  },
  "desk.cards.constellationUp": {
    zh: "命座 +1",
    en: "Constellation +1",
  },
  "desk.cards.errDuplicateSource": {
    zh: "该镜像卡已提供过共鸣，请换一张不同的镜像卡",
    en: "This mirror card has already given resonance. Pick a different mirror card.",
  },
  "desk.cards.errInvalidMaterial": {
    zh: "只能消耗镜像卡为本体卡升命座",
    en: "Only mirror cards can be used to raise a signature card's constellation",
  },
  "desk.cards.errMirrorInExpedition": {
    zh: "选中的镜像卡正在远征出征中，暂不能消耗",
    en: "The selected mirror card is on an expedition and can't be used right now",
  },
  "desk.cards.errMaxConstellation": {
    zh: "命座已达上限",
    en: "Constellation is already at its maximum",
  },
  "desk.cards.errMissingMaterial": {
    zh: "请先选择一张镜像卡",
    en: "Select a mirror card first",
  },
  "desk.cards.constellationFailed": {
    zh: "升命座失败",
    en: "Constellation upgrade failed",
  },
  "desk.cards.rerollSelect": {
    zh: "自选洗技能",
    en: "Chosen skill reroll",
  },
  "desk.cards.rerollRandom": {
    zh: "随机洗技能",
    en: "Random skill reroll",
  },
  "desk.cards.rerollListed": {
    zh: "这张卡正在市场上架，请先下架后再洗技能",
    en: "This card is listed on the market. Unlist it before rerolling its skill.",
  },
  "desk.cards.rerollInExpedition": {
    zh: "这张卡正在远征出征中，暂不能洗技能",
    en: "This card is on an expedition and can't reroll its skill right now",
  },
  "desk.cards.rerollStateChanged": {
    zh: "洗技能状态已变化，已刷新",
    en: "Reroll state changed and has been refreshed",
  },
  "desk.cards.rerollNoCoins": {
    zh: "金币不足，无法洗技能",
    en: "Not enough coins to reroll skill",
  },
  "desk.cards.rerollNoShards": {
    zh: "同品质碎片不足，无法洗技能",
    en: "Not enough same-rarity shards to reroll skill",
  },
  "desk.cards.rerollFailed": {
    zh: "洗技能失败",
    en: "Skill reroll failed",
  },
  "desk.cards.foilDone": {
    zh: "已镀闪，卡面获得闪卡外观",
    en: "Foiled! The card now has the Foil look",
  },
  "desk.cards.foilRerolled": {
    zh: "已重抽，换了一种全息特效",
    en: "Rerolled. You got a different holo effect",
  },
  "desk.cards.dismantleDone": {
    zh: "已分解 · {itemsGained}{expGained}{essenceGained}",
    en: "Dismantled · {itemsGained}{expGained}{essenceGained}",
  },
  "desk.cards.dismantleFailed": {
    zh: "分解失败",
    en: "Dismantle failed",
  },
  "desk.cards.listLocked2": {
    zh: "{progress}，现在不能上架",
    en: "{progress}. Can't list this card yet.",
  },
  "desk.cards.listPriceInvalid": {
    zh: "价格必须是 1 – {toLocaleString} 的整数",
    en: "Price must be a whole number from 1 to {toLocaleString}",
  },
  "desk.cards.listDone": {
    zh: "已上架市场 · {toLocaleString} 金币",
    en: "Listed on the market · {toLocaleString} coins",
  },
  "desk.cards.listAlready": {
    zh: "这张卡已经在市场上架了",
    en: "This card is already listed on the market",
  },
  "desk.cards.listInDeck": {
    zh: "这张卡正在卡组中，请先从卡组移出后再上架",
    en: "This card is in your deck. Remove it from the deck before listing.",
  },
  "desk.cards.listInExpedition": {
    zh: "这张卡正在远征出征中，暂不能上架",
    en: "This card is on an expedition and can't be listed right now",
  },
  "desk.cards.listNoDeposit": {
    zh: "金币不足以支付上架押金",
    en: "Not enough coins to pay the listing deposit",
  },
  "desk.cards.listCant": {
    zh: "无法上架",
    en: "Can't list this card",
  },
  "desk.cards.listFailed": {
    zh: "上架失败",
    en: "Listing failed",
  },
  "desk.cards.listingNote": {
    zh: "上架后其他玩家可以购买；下架后继续留在卡册。",
    en: "Once listed, other players can buy it. If you unlist it, it stays in your album.",
  },
  // panels/cards/AlbumPanel.tsx
  "desk.cards.sortAsc": {
    zh: "升序",
    en: "ascending",
  },
  "desk.cards.sortDesc": {
    zh: "降序",
    en: "descending",
  },
  "desk.cards.recycleQuotaZero": {
    zh: "0（按 25% 折价）",
    en: "0 (25% price)",
  },
  // panels/cards/CardDetail.tsx
  "desk.cards.rerollPickReady": {
    zh: "★ 已触发逢 {pityInterval} 自选",
    en: "★ Pick unlocked (every {pityInterval} rerolls)",
  },
  "desk.cards.dismantleExpPart": {
    zh: " + {toLocaleString} 经验",
    en: " + {toLocaleString} EXP",
  },
  "desk.cards.dismantleEssencePart": {
    zh: " + {dismantleEssence} 精华",
    en: " + {dismantleEssence} essence",
  },
  // panels/cards/CodexPanel.tsx
  "desk.cards.rowUnseen": {
    zh: "，未收集",
    en: ", not collected",
  },
  // panels/cards/DeckPanel.tsx
  "desk.cards.deckSlot": {
    zh: "，在卡组第 {order} 格",
    en: ", deck slot {order}",
  },
  // panels/cards/useCardDetail.ts
  "desk.cards.dismantleDoneExp": {
    zh: " · +{toLocaleString} 经验",
    en: " · +{toLocaleString} EXP",
  },
  "desk.cards.dismantleDoneEssence": {
    zh: " · +{essenceGained} 精华",
    en: " · +{essenceGained} essence",
  },
  // panels/cards/AlbumPanel.tsx
  "desk.cards.batchDismantled": {
    zh: "已分解 {count} 张卡，获得 {shards} 片碎片{extra}{skipNote}",
    en: "Dismantled {count} cards, got {shards} shards{extra}{skipNote}",
  },
  "desk.cards.batchExtra": {
    zh: "、{list}",
    en: ", {list}",
  },
  "desk.cards.batchExpPool": {
    zh: "{n} 经验",
    en: "{n} EXP",
  },
  "desk.cards.batchEssence": {
    zh: "{n} 精华",
    en: "{n} essence",
  },
  "desk.cards.listSep": {
    zh: "、",
    en: ", ",
  },

  // ───── 7. 远征面板与战斗入口（desk.battle.*）─────
  // panels/battle/ExpeditionPanel.tsx
  "desk.battle.stageTag": {
    zh: "远征",
    en: "Expedition",
  },
  "desk.battle.loginToStart": {
    zh: "登录后开始远征",
    en: "Log in to start an expedition",
  },
  "desk.battle.introText": {
    zh: "挑卡出征，走地图、连打几场战斗，奖励攒到最后一次结算。",
    en: "Pick your cards, walk the map and fight a few battles. Rewards pile up until one final settlement.",
  },
  "desk.battle.settleTitle": {
    zh: "远征结算",
    en: "Expedition results",
  },
  "desk.battle.mapTable": {
    zh: "地图台",
    en: "Map table",
  },
  "desk.battle.inProgress": {
    zh: "进行中 · {name}",
    en: "In progress · {name}",
  },
  "desk.battle.mapCount": {
    zh: "{length} 张地图",
    en: "Maps: {length}",
  },
  "desk.battle.loading": {
    zh: "读取中",
    en: "Loading",
  },
  "desk.battle.abandonWarn": {
    zh: "放弃后拿不到任何奖励，攒下的战利品清空。",
    en: "If you abandon, you get no rewards and everything you've banked is cleared.",
  },
  "desk.battle.clearSettle": {
    zh: "通关结算，奖励一次发放。",
    en: "Run cleared. All rewards are paid out at once.",
  },
  "desk.battle.earlySettle": {
    zh: "还没走到终点，现在结算只拿已攒的奖励。",
    en: "You haven't reached the end. Settling now only pays what you've banked.",
  },
  "desk.battle.confirmAbandon": {
    zh: "确认放弃",
    en: "Confirm abandon",
  },
  "desk.battle.settle": {
    zh: "结算",
    en: "Settle",
  },
  "desk.battle.statusListed": {
    zh: "在售",
    en: "On sale",
  },
  "desk.battle.statusOnExpedition": {
    zh: "出征中",
    en: "On expedition",
  },
  "desk.battle.aboveRarityLimit": {
    zh: "超出稀有度权限",
    en: "Above your rarity limit",
  },
  "desk.battle.limitLowered": {
    zh: "权限降低，拿下了 {removed} 张超出权限的卡",
    en: "Rarity limit lowered; removed {removed} cards above it",
  },
  "desk.battle.cardListedWarn": {
    zh: "这张卡正在市场挂单，先下架再带出征",
    en: "This card is listed on the market. Delist it before taking it on an expedition",
  },
  "desk.battle.cardOnExpedition": {
    zh: "这张卡正在出征中",
    en: "This card is on an expedition",
  },
  "desk.battle.raiseLimitHint": {
    zh: "超出稀有度权限：在右边上面提高权限再带它",
    en: "Above your rarity limit: raise it at the top right, then bring this card",
  },
  "desk.battle.deckFullSwap": {
    zh: "最多带 {deckSize} 张：先拿下一张，或拖到槽上换下来",
    en: "Max {deckSize} cards: remove one first, or drop onto a slot to swap",
  },
  "desk.battle.cardNotInAlbum": {
    zh: "这张卡不在卡册里了",
    en: "This card is no longer in your album",
  },
  "desk.battle.deckFullDropSwap": {
    zh: "最多带 {deckSize} 张：拖到有卡的槽上换下来",
    en: "Max {deckSize} cards: drop onto an occupied slot to swap",
  },
  "desk.battle.notEnoughPicks": {
    zh: "当前可选只有 {length} 张（需要 {want} 张），试试放宽筛选或提高稀有度权限",
    en: "Only {length} cards available right now ({want} needed). Try loosening filters or raising your rarity limit",
  },
  "desk.battle.lineupSet": {
    zh: "已配好本次出征阵容",
    en: "Squad set for this expedition",
  },
  "desk.battle.runElsewhere": {
    zh: "你在别处已经开了一局远征，先继续或结算它",
    en: "You already have an expedition running elsewhere. Continue or settle it first",
  },
  "desk.battle.prepSubtitle": {
    zh: "出征准备",
    en: "Prepare expedition",
  },
  "desk.battle.poolAria": {
    zh: "卡池",
    en: "Squad pool",
  },
  "desk.battle.searchPlayer": {
    zh: "搜索玩家名",
    en: "Search by player name",
  },
  "desk.battle.sortBy": {
    zh: "排序方式",
    en: "Sort by",
  },
  "desk.battle.sortToLowToHigh": {
    zh: "当前从高到低，切换为从低到高",
    en: "Currently high to low; switch to low to high",
  },
  "desk.battle.sortToHighToLow": {
    zh: "当前从低到高，切换为从高到低",
    en: "Currently low to high; switch to high to low",
  },
  "desk.battle.highToLow": {
    zh: "从高到低",
    en: "High to low",
  },
  "desk.battle.lowToHigh": {
    zh: "从低到高",
    en: "Low to high",
  },
  "desk.battle.flippingAlbum": {
    zh: "正在翻卡册……",
    en: "Flipping through the album…",
  },
  "desk.battle.noMatchingCards": {
    zh: "没有符合条件的卡。",
    en: "No cards match.",
  },
  "desk.battle.showMore": {
    zh: "显示更多（{length} / {length2}）",
    en: "Show more ({length} / {length2})",
  },
  "desk.battle.allocPoints": {
    zh: "分配点数",
    en: "Allocate points",
  },
  "desk.battle.pointCosts": {
    zh: "点数花费",
    en: "Point costs",
  },
  "desk.battle.activeSlots": {
    zh: "上场卡槽",
    en: "Active slots",
  },
  "desk.battle.tierCost": {
    zh: "选这档共 {costOf} 点",
    en: "This tier costs {costOf} points",
  },
  "desk.battle.apCap": {
    zh: "AP 上限",
    en: "AP cap",
  },
  "desk.battle.rarityLimit": {
    zh: "稀有度权限",
    en: "Rarity limit",
  },
  "desk.battle.rarityTierCost": {
    zh: "{rarity}：选这档共 {costOf} 点",
    en: "{rarity}: {costOf} points for this tier",
  },
  "desk.battle.yourSquad": {
    zh: "带的卡",
    en: "Your squad",
  },
  "desk.battle.dragTip": {
    zh: "从左边卡池或桌上拖卡到格子里，拖到别的格子换位置",
    en: "Drag cards from the pool on the left or from the desk into slots; drag onto another slot to swap",
  },
  "desk.battle.totalPower": {
    zh: "总战力",
    en: "Total power",
  },
  "desk.battle.bpEstHp": {
    zh: "BP · 预计开场 HP",
    en: "BP · est. opening HP",
  },
  "desk.battle.estimateNote": {
    zh: "（按战力前 {slots} 张估算，上场的卡每场战斗前再选）",
    en: "(estimated from your top {slots} cards by power; you pick who fights before each battle)",
  },
  "desk.battle.autoLineup": {
    zh: "一键配队",
    en: "Auto lineup",
  },
  "desk.battle.clear": {
    zh: "清空",
    en: "Clear",
  },
  "desk.battle.lockNote": {
    zh: "出征期间带去的卡锁定：不能出售或分解，强化不生效。",
    en: "Cards on an expedition are locked: they can't be sold or dismantled, and upgrades don't apply.",
  },
  "desk.battle.shortLead": {
    zh: "这张图要带",
    en: "This map needs",
  },
  "desk.battle.shortMid": {
    zh: "张卡，你手上能带的只有",
    en: "cards, but you can only bring",
  },
  "desk.battle.shortTail": {
    zh: "张。回桌面按发牌机再开一包，开出来的卡直接进卡册。",
    en: "cards. Head back to the desk and open another pack with the dealer; the cards go straight into your album.",
  },
  "desk.battle.backToOpen": {
    zh: "回桌面开包",
    en: "Back to desk to open packs",
  },
  "desk.battle.settingOut": {
    zh: "正在出发……",
    en: "Setting out…",
  },
  "desk.battle.overPoints": {
    zh: "点数超了",
    en: "Over the point limit",
  },
  "desk.battle.setOut": {
    zh: "出征",
    en: "Set out",
  },
  "desk.battle.needMore": {
    zh: "还差 {deckSize} 张",
    en: "Need {deckSize} more",
  },
  "desk.battle.memberAria": {
    zh: "{name}，战力 {power}，HP {hp}{order}",
    en: "{name}, power {power}, HP {hp}{order}",
  },
  "desk.battle.memberSlot": {
    zh: "，带在第 {order} 格",
    en: ", slot {order}",
  },

  // ───── 8. 任务与签到（desk.quests.*）─────
  // panels/quests/QuestBoard.tsx
  "desk.quests.groupOther": {
    zh: "其他",
    en: "Other",
  },
  "desk.quests.boardTitle": {
    zh: "任务",
    en: "Quests",
  },
  "desk.quests.tornOffPrefix": {
    zh: "已撕下",
    en: "Torn off",
  },
  "desk.quests.noticesUnit": {
    zh: "张",
    en: "notices",
  },
  "desk.quests.closeBoard": {
    zh: "关闭公告板",
    en: "Close notice board",
  },
  "desk.quests.loginNote": {
    zh: "用 osu! 或游客身份登录后，即可查看任务、签到和推荐谱面。",
    en: "Log in with osu! or as a guest to see quests, check-in and recommended beatmaps.",
  },
  "desk.quests.loginTitle": {
    zh: "登录后才能接任务",
    en: "Log in to take quests",
  },
  "desk.quests.errorNote": {
    zh: "网络或服务器出了点问题，告示暂时钉不上来。",
    en: "Network or server trouble. The notices can't be pinned up right now.",
  },
  "desk.quests.errorTitle": {
    zh: "告示取不回来",
    en: "Couldn't fetch the notices",
  },
  "desk.quests.retry": {
    zh: "重试",
    en: "Retry",
  },
  "desk.quests.loadingTitle": {
    zh: "正在把告示钉上去……",
    en: "Pinning up the notices…",
  },
  "desk.quests.tearHint": {
    zh: "点一下粉边告示即可领取，也可以往下拉，看到「松手揭下」再松手。",
    en: "Tap a pink-edged notice to claim it, or pull down until you see “Release to tear off”, then let go.",
  },
  "desk.quests.noticesAria": {
    zh: "任务告示",
    en: "Quest notices",
  },
  "desk.quests.sectionsAria": {
    zh: "任务分区",
    en: "Quest sections",
  },
  "desk.quests.sectionTornOff": {
    zh: "这一区已撕下",
    en: "Torn off in this section",
  },
  "desk.quests.emptyBoardTitle": {
    zh: "板子上还没有告示",
    en: "No notices on the board yet",
  },
  "desk.quests.emptyBoardNote": {
    zh: "新的告示由服务端钉上来，过一会儿再打开看看。",
    en: "New notices are pinned up by the server. Check back in a bit.",
  },
  "desk.quests.sectionClearTitle": {
    zh: "这一区撕干净了",
    en: "This section is cleared",
  },
  "desk.quests.sectionClearNote": {
    zh: "撕下的 {length} 张都收在下面，去别的分区看看吧。",
    en: "All {length} torn-off notices are collected below. Check out the other sections.",
  },
  "desk.quests.sectionTornCount": {
    zh: "这一区已撕下 {length} 张",
    en: "Torn off in this section: {length}",
  },
  "desk.quests.signAside": {
    zh: "每日签到",
    en: "Daily check-in",
  },
  "desk.quests.noExtraReward": {
    zh: "本次没有额外奖励。",
    en: "No extra rewards this time.",
  },
  "desk.quests.rewardsAria": {
    zh: "奖励",
    en: "Rewards",
  },
  "desk.quests.rewardFoil": {
    zh: "{label}（闪）",
    en: "{label} (Foil)",
  },
  "desk.quests.tearClaimAria": {
    zh: "撕下告示领奖：{name}",
    en: "Tear off the notice to claim: {name}",
  },
  "desk.quests.stampDone": {
    zh: "完成",
    en: "Done",
  },
  "desk.quests.claiming": {
    zh: "领取中…",
    en: "Claiming…",
  },
  "desk.quests.releaseTear": {
    zh: "松手揭下",
    en: "Release to tear off",
  },
  "desk.quests.tearClaim": {
    zh: "撕下领奖",
    en: "Tear off to claim",
  },
  "desk.quests.progressAria": {
    zh: "进度",
    en: "Progress",
  },
  "desk.quests.nextSignTomorrow": {
    zh: "明天 4:00 再签",
    en: "Check in again tomorrow at 4:00",
  },
  "desk.quests.go": {
    zh: "前往",
    en: "Go",
  },
  "desk.quests.nextTier": {
    zh: "下一档：{name}（{target}）",
    en: "Next tier: {name} ({target})",
  },
  "desk.quests.calTitle": {
    zh: "每日签到 · {Number} 月",
    en: "Daily check-in · Month {Number}",
  },
  "desk.quests.signedPrefix": {
    zh: "已签",
    en: "Signed",
  },
  "desk.quests.daysUnit": {
    zh: "天",
    en: "days",
  },
  "desk.quests.calAria": {
    zh: "本月签到",
    en: "This month's check-ins",
  },
  "desk.quests.today": {
    zh: "今天",
    en: "Today",
  },
  "desk.quests.dayNumber": {
    zh: "{day} 号",
    en: "Day {day}",
  },
  "desk.quests.stamping": {
    zh: "盖章中…",
    en: "Stamping…",
  },
  "desk.quests.signedToday": {
    zh: "今天已签，明天 4:00 再来",
    en: "Checked in today. Come back tomorrow at 4:00",
  },
  "desk.quests.stampSign": {
    zh: "盖章签到",
    en: "Stamp to check in",
  },
  "desk.quests.ruleAccuracy": {
    zh: "准度 ≥ {minAccuracy}%",
    en: "Accuracy ≥ {minAccuracy}%",
  },
  "desk.quests.ruleRank": {
    zh: "评级 ≥ {minRank}",
    en: "Rank ≥ {minRank}",
  },
  "desk.quests.osuTitle": {
    zh: "今日推荐谱面",
    en: "Today's recommended beatmap",
  },
  "desk.quests.osuPassed": {
    zh: "今天已通过",
    en: "Passed today",
  },
  "desk.quests.osuFetchFailed": {
    zh: "今天的推荐谱面没取回来，可能是网络不稳。",
    en: "Couldn't fetch today's recommended beatmap. Your network may be unstable.",
  },
  "desk.quests.fetchAgain": {
    zh: "再取一次",
    en: "Try again",
  },
  "desk.quests.osuNone": {
    zh: "今天没有推荐谱面，改天再来看看。",
    en: "No recommended beatmap today. Check back another day.",
  },
  "desk.quests.osuLoading": {
    zh: "正在取今天的谱面……",
    en: "Fetching today's beatmap…",
  },
  "desk.quests.osuPassRule": {
    zh: "Pass 就算，挂 NF 也行",
    en: "A pass counts. NF is fine.",
  },
  "desk.quests.goPlay": {
    zh: "去打",
    en: "Play",
  },
  "desk.quests.checking": {
    zh: "检查中…",
    en: "Checking…",
  },
  "desk.quests.checkCooldown": {
    zh: "{cooldown} 秒后可再查",
    en: "Check again in {cooldown}s",
  },
  "desk.quests.checkScore": {
    zh: "查成绩",
    en: "Check score",
  },
  "desk.quests.bindToCheck": {
    zh: "绑定 osu! 后可查成绩",
    en: "Link osu! to check scores",
  },
  "desk.quests.claimOsuAria": {
    zh: "领取今日推荐谱面奖励",
    en: "Claim today's recommended beatmap reward",
  },
  "desk.quests.rewardClaimed": {
    zh: "奖励已领",
    en: "Reward claimed",
  },
  "desk.quests.releaseClaim": {
    zh: "松手领取",
    en: "Release to claim",
  },
  "desk.quests.tapClaim": {
    zh: "点一下领取",
    en: "Tap to claim",
  },
  "desk.quests.claimAfterPass": {
    zh: "通过后可领",
    en: "Claimable after passing",
  },
  // panels/quests/RewardDialog.tsx
  "desk.quests.claimed": {
    zh: "领取成功",
    en: "Claimed",
  },
  "desk.quests.ok": {
    zh: "确定",
    en: "OK",
  },
  // panels/quests/actions.ts
  "desk.quests.nothingToClaim": {
    zh: "现在没有可以领的",
    en: "Nothing to claim right now",
  },
  "desk.quests.somethingWrong": {
    zh: "出了点问题，请稍后再试",
    en: "Something went wrong. Please try again later.",
  },
  // panels/quests/store.ts
  "desk.quests.questsLoadFail": {
    zh: "任务取不回来，请稍后再试",
    en: "Couldn't load quests. Please try again later.",
  },
  // panels/quests/useOsuDaily.ts
  "desk.quests.passedClaim": {
    zh: "通过了！奖励可以领了",
    en: "Passed! Your reward is ready to claim",
  },
  "desk.quests.scoreNotFound": {
    zh: "还没找到你今天在这张谱面上的成绩，打完后稍等一会儿再检查",
    en: "Can't find your score on this beatmap today yet. Check again a little after you finish playing.",
  },
  "desk.quests.scoreNotEnough": {
    zh: "找到了成绩，但没达到条件",
    en: "Found your score, but it doesn't meet the requirement",
  },
  "desk.quests.received": {
    zh: "获得：{rewards}",
    en: "Received: {rewards}",
  },
  "desk.quests.alreadyClaimed": {
    zh: "已领取",
    en: "Claimed",
  },
  // panels/quests/QuestBoard.tsx
  "desk.quests.groupAria": {
    zh: "{title}，已撕下 {claimed} / {total} 张{more}",
    en: "{title}, {claimed} / {total} torn off{more}",
  },
  "desk.quests.groupAriaMore": {
    zh: "，{n} 张可以撕",
    en: ", {n} ready to tear off",
  },
  "desk.quests.dayAria": {
    zh: "{day} 号{state}{special}",
    en: "Day {day}{state}{special}",
  },
  "desk.quests.daySigned": {
    zh: "，已签",
    en: ", signed",
  },
  "desk.quests.dayToday": {
    zh: "，今天",
    en: ", today",
  },
  "desk.quests.dayMissed": {
    zh: "，漏签",
    en: ", missed",
  },
  "desk.quests.daySpecial": {
    zh: "，有特别奖励",
    en: ", has a special reward",
  },

  // ───── 9. 玩家资料（desk.player.*）─────
  // panels/player/AboutPanel.tsx
  "desk.player.labCardFace": {
    zh: "卡面实验室",
    en: "Card face lab",
  },
  "desk.player.labCardFaceNote": {
    zh: "自动加载 src/lab/faces/ 下所有卡面版本，并排对比材质、尺寸、战斗态和本体卡命座。",
    en: "Auto-loads every card face version under src/lab/faces/ and compares materials, sizes, battle states and signature card constellations side by side.",
  },
  "desk.player.labCardEditor": {
    zh: "卡牌编辑器",
    en: "Card editor",
  },
  "desk.player.labCardEditorNote": {
    zh: "手动拼一张卡，检查字段、卡面和技能排布。",
    en: "Assemble a card by hand and check its fields, face and skill layout.",
  },
  "desk.player.labPool": {
    zh: "卡池实验室",
    en: "Card pool lab",
  },
  "desk.player.labPoolNote": {
    zh: "导入排行榜数据，构建卡池并导出卡定义。",
    en: "Import leaderboard data, build the card pool and export card definitions.",
  },
  "desk.player.labHolo": {
    zh: "全息参考",
    en: "Holo reference",
  },
  "desk.player.labHoloNote": {
    zh: "22 种闪卡全息特效，用游戏里的卡面逐个预览。",
    en: "22 foil holo effects, previewed one by one on in-game card faces.",
  },
  "desk.player.labBattle": {
    zh: "战斗预览",
    en: "Battle preview",
  },
  "desk.player.labBattleNote": {
    zh: "直接进入战斗，遭遇全部可选（含没上架的），不发奖励、不记弱点发现。",
    en: "Jump straight into battle. Every encounter is selectable (including unreleased ones); no rewards are given and no weaknesses are discovered.",
  },
  "desk.player.labSound": {
    zh: "音效实验室",
    en: "Sound lab",
  },
  "desk.player.labSoundNote": {
    zh: "按游戏内的播放链路试听全部音效，对比合成与录音，挑选素材并导出清单。",
    en: "Audition every sound effect through the in-game playback chain, compare synthesized and recorded versions, pick assets and export a list.",
  },
  "desk.player.roleDesign": {
    zh: "策划 / 后端 / 战斗规则",
    en: "Design / backend / battle rules",
  },
  "desk.player.roleLightTheme": {
    zh: "桌面亮色主题 / 分辨率适配",
    en: "Desk light theme / resolution adaptation",
  },
  "desk.player.roleBattleUi": {
    zh: "战斗界面与表现",
    en: "Battle UI & presentation",
  },
  "desk.player.playTerms": {
    zh: "游玩协议",
    en: "Terms of play",
  },
  "desk.player.signAria": {
    zh: "Choke! 标识牌",
    en: "Choke! sign",
  },
  "desk.player.signTagline": {
    zh: "把 osu! 玩家做成卡牌",
    en: "Turn osu! players into cards",
  },
  "desk.player.signLoop": {
    zh: "开包 · 收藏 · 组队 · 远征",
    en: "Open packs · Collect · Build teams · Expedition",
  },
  "desk.player.privacyPolicy": {
    zh: "隐私政策",
    en: "Privacy policy",
  },
  "desk.player.asideAria": {
    zh: "关于 Choke!",
    en: "About Choke!",
  },
  "desk.player.projectInfo": {
    zh: "项目说明",
    en: "About the project",
  },
  "desk.player.projectBlurb": {
    zh: "把 osu! 玩家数据做成卡牌：开包、收藏、组卡、战斗。",
    en: "Turn osu! player data into cards: open packs, collect, build decks, battle.",
  },
  "desk.player.projectDisclaimer": {
    zh: "非官方粉丝作品；玩家数据来自 osu! 公开 API 与公开排行榜。",
    en: "Unofficial fan work. Player data comes from the public osu! API and public leaderboards.",
  },
  "desk.player.contributors": {
    zh: "参与者",
    en: "Contributors",
  },
  "desk.player.labTools": {
    zh: "实验室工具",
    en: "Lab tools",
  },
  "desk.player.devMode": {
    zh: "开发模式",
    en: "Dev mode",
  },
  "desk.player.gotIt": {
    zh: "我知道了",
    en: "Got it",
  },
  // panels/player/AccountPanel.tsx
  "desk.player.kindOsuLong": {
    zh: "已连接 osu!",
    en: "Connected to osu!",
  },
  "desk.player.kindEmailLong": {
    zh: "邮箱账号（未绑定 osu!）",
    en: "Email account (osu! not linked)",
  },
  "desk.player.kindGuestLong": {
    zh: "游客账户（未绑定 osu!）",
    en: "Guest account (osu! not linked)",
  },
  "desk.player.kindEmail": {
    zh: "邮箱号",
    en: "Email",
  },
  "desk.player.kindGuest": {
    zh: "游客",
    en: "Guest",
  },
  "desk.player.tabAccount": {
    zh: "账号",
    en: "Account",
  },
  "desk.player.tabSupport": {
    zh: "支持",
    en: "Support",
  },
  "desk.player.tabAbout": {
    zh: "关于",
    en: "About",
  },
  "desk.player.failAccountProfile": {
    zh: "账号资料",
    en: "Account profile",
  },
  "desk.player.failPendingLink": {
    zh: "待确认绑定",
    en: "Pending link confirmation",
  },
  "desk.player.linkedOpenPack": {
    zh: "已绑定 osu! 账号。去背包开神秘卡包，领取你的本体卡。",
    en: "osu! account linked. Open the Mystery Pack in your Backpack to claim your signature card.",
  },
  "desk.player.linkExpired": {
    zh: "这次绑定的确认已经过期，请重新点一次绑定 osu!",
    en: "This link confirmation has expired. Please click Link osu! again.",
  },
  "desk.player.emailLinked": {
    zh: "已绑定邮箱 {email}，之后可以用它登录这个账号。",
    en: "Email {email} linked. You can use it to log in to this account from now on.",
  },
  "desk.player.emailLinkFailed": {
    zh: "绑定邮箱失败",
    en: "Failed to link email",
  },
  "desk.player.tabsAria": {
    zh: "账号页签",
    en: "Account tabs",
  },
  "desk.player.confirmLinkSubtitle": {
    zh: "确认绑定 osu! 账号",
    en: "Confirm osu! account link",
  },
  "desk.player.linkedArchivedOpenPack": {
    zh: "已绑定 osu! 账号，原来的 osu! 账号已封存。去背包开神秘卡包，领取你的本体卡。",
    en: "osu! account linked, and your previous osu! account has been archived. Open the Mystery Pack in your Backpack to claim your signature card.",
  },
  "desk.player.switchedArchived": {
    zh: "已切换到 osu! 账号，刚才的账号已封存。",
    en: "Switched to your osu! account. Your previous account has been archived.",
  },
  "desk.player.notLoggedIn": {
    zh: "未登录",
    en: "Not logged in",
  },
  "desk.player.profileLoadFailed": {
    zh: "账号资料没读出来",
    en: "Couldn't load account profile",
  },
  "desk.player.loadingProfile": {
    zh: "正在读取……",
    en: "Loading…",
  },
  "desk.player.notLoggedInYet": {
    zh: "还没登录",
    en: "Not logged in yet",
  },
  "desk.player.needLoginText": {
    zh: "用 osu! 或邮箱登录后，抽到的卡都会绑定到你的账号。",
    en: "Log in with osu! or email, and every card you open will be tied to your account.",
  },
  "desk.player.emailLoginSignup": {
    zh: "用邮箱登录 / 注册",
    en: "Log in or sign up with email",
  },
  "desk.player.badgeAria": {
    zh: "我的工作证",
    en: "My ID badge",
  },
  "desk.player.level": {
    zh: "等级",
    en: "Level",
  },
  "desk.player.osuProfile": {
    zh: "osu! 主页",
    en: "osu! profile",
  },
  "desk.player.emailLinkedTag": {
    zh: "已绑定邮箱",
    en: "Email linked",
  },
  "desk.player.heroLabel": {
    zh: "我的本体卡",
    en: "My signature card",
  },
  "desk.player.heroLinked": {
    zh: "本体卡已绑定，抽到自己的镜像卡会单独记进卡册。",
    en: "Signature card linked. Your own mirror cards you open are recorded separately in your album.",
  },
  "desk.player.noHeroCard": {
    zh: "还没有本体卡",
    en: "No signature card yet",
  },
  "desk.player.notObtained": {
    zh: "还没有获得",
    en: "Not obtained yet",
  },
  "desk.player.heroNeedLink": {
    zh: "本体卡来自 osu! 账号数据。在右边绑定 osu! 后会补发神秘卡包，开启就能领到。",
    en: "Your signature card comes from your osu! account data. Link osu! on the right and a Mystery Pack will be issued. Open it to claim the card.",
  },
  "desk.player.heroInBackpack": {
    zh: "本体卡在背包的「神秘卡包」里。开启后才会进入卡册和桌面。",
    en: "Your signature card is in the Mystery Pack in your Backpack. It joins your album and desk once opened.",
  },
  "desk.player.goOpenMystery": {
    zh: "去背包开神秘卡包",
    en: "Open Mystery Pack in Backpack",
  },
  "desk.player.detailsAria": {
    zh: "账号详情",
    en: "Account details",
  },
  "desk.player.loadFailedNote": {
    zh: "读取失败：{loadFailedText}。部分信息可能显示为空。",
    en: "Failed to load: {loadFailedText}. Some info may appear empty.",
  },
  "desk.player.retry": {
    zh: "重试",
    en: "Retry",
  },
  "desk.player.accountInfo": {
    zh: "账号信息",
    en: "Account info",
  },
  "desk.player.publicId": {
    zh: "公开编号",
    en: "Public ID",
  },
  "desk.player.userId": {
    zh: "用户 ID",
    en: "User ID",
  },
  "desk.player.copied": {
    zh: "已复制",
    en: "Copied",
  },
  "desk.player.copy": {
    zh: "复制",
    en: "Copy",
  },
  "desk.player.accountType": {
    zh: "账号类型",
    en: "Account type",
  },
  "desk.player.loadFailed": {
    zh: "读取失败",
    en: "Failed to load",
  },
  "desk.player.loadingShort": {
    zh: "读取中…",
    en: "Loading…",
  },
  "desk.player.notLinked": {
    zh: "未绑定",
    en: "Not linked",
  },
  "desk.player.idCopied": {
    zh: "用户 ID 已复制到剪贴板",
    en: "User ID copied to clipboard",
  },
  "desk.player.idCopyFailed": {
    zh: "复制失败，请手动选中上面的 ID 复制",
    en: "Copy failed. Select the ID above and copy it manually.",
  },
  "desk.player.unreadAria": {
    zh: "有未读",
    en: "Unread",
  },
  "desk.player.loginAndLink": {
    zh: "登录与绑定",
    en: "Login & linking",
  },
  "desk.player.guestProgressNote": {
    zh: "游客进度只存在这台设备上，绑定后换设备也能找回，进度保留。",
    en: "Guest progress is only stored on this device. Link an account to recover it on any device, with your progress kept.",
  },
  "desk.player.osuAccount": {
    zh: "osu! 账号",
    en: "osu! account",
  },
  "desk.player.osuConnectedNote": {
    zh: "已连接，可以聊天发言",
    en: "Connected. You can post in chat.",
  },
  "desk.player.osuLinkNote": {
    zh: "绑定后可以聊天发言，并领取本体卡",
    en: "Link to post in chat and claim your signature card",
  },
  "desk.player.connected": {
    zh: "已连接",
    en: "Connected",
  },
  "desk.player.linkBtn": {
    zh: "绑定",
    en: "Link",
  },
  "desk.player.emailLogin": {
    zh: "邮箱登录",
    en: "Email login",
  },
  "desk.player.emailLinkedNote": {
    zh: "已绑定：换设备也能用邮箱和密码登录",
    en: "Linked: you can log in with email and password on any device",
  },
  "desk.player.emailLinkNote": {
    zh: "绑定后换设备也能用邮箱和密码登录",
    en: "Link to log in with email and password on any device",
  },
  "desk.player.linked": {
    zh: "已绑定",
    en: "Linked",
  },
  "desk.player.collapse": {
    zh: "收起",
    en: "Collapse",
  },
  "desk.player.email": {
    zh: "邮箱",
    en: "Email",
  },
  "desk.player.passwordHint": {
    zh: "密码（至少 8 位）",
    en: "Password (at least 8 characters)",
  },
  "desk.player.password": {
    zh: "密码",
    en: "Password",
  },
  "desk.player.linking": {
    zh: "绑定中…",
    en: "Linking…",
  },
  "desk.player.linkEmail": {
    zh: "绑定邮箱",
    en: "Link email",
  },
  "desk.player.confirmLogout": {
    zh: "确认退出",
    en: "Confirm log out",
  },
  "desk.player.logoutGuestAsk": {
    zh: "退出登录？游客账号没有绑定 osu! 或邮箱，退出后可能找回不了这里的卡册和进度。",
    en: "Log out? A guest account isn't linked to osu! or email, so you may not be able to recover this album and progress after logging out.",
  },
  "desk.player.logoutAsk": {
    zh: "退出登录？卡册和进度都保存在账号里，下次登录就能回来。",
    en: "Log out? Your album and progress are saved in your account. Log in again to get them back.",
  },
  "desk.player.logout": {
    zh: "退出登录",
    en: "Log out",
  },
  // panels/player/AccountSettings.tsx
  "desk.player.themeDark": {
    zh: "暗色",
    en: "Dark",
  },
  "desk.player.themeLight": {
    zh: "亮色",
    en: "Light",
  },
  "desk.player.themeSystem": {
    zh: "跟随系统",
    en: "Follow system",
  },
  "desk.player.settings": {
    zh: "设置",
    en: "Settings",
  },
  "desk.player.appearance": {
    zh: "外观",
    en: "Appearance",
  },
  "desk.player.sound": {
    zh: "音效",
    en: "Sound",
  },
  "desk.player.unmute": {
    zh: "恢复音效",
    en: "Unmute",
  },
  "desk.player.mute": {
    zh: "静音",
    en: "Mute",
  },
  "desk.player.mutedHint": {
    zh: "已静音，点一下恢复",
    en: "Muted. Click to unmute",
  },
  "desk.player.soundVolume": {
    zh: "音效音量",
    en: "Sound volume",
  },
  "desk.player.telemetry": {
    zh: "匿名使用统计（遥测）",
    en: "Anonymous usage stats (telemetry)",
  },
  "desk.player.telemetryOn": {
    zh: "开启",
    en: "On",
  },
  "desk.player.telemetryOff": {
    zh: "关闭",
    en: "Off",
  },
  // panels/player/BindChoice.tsx
  "desk.player.kindGuest2": {
    zh: "游客账号",
    en: "Guest account",
  },
  "desk.player.kindEmail2": {
    zh: "邮箱账号",
    en: "Email account",
  },
  "desk.player.none": {
    zh: "无",
    en: "None",
  },
  "desk.player.playerLevel": {
    zh: "玩家等级",
    en: "Player level",
  },
  "desk.player.tutorialUnfinished": {
    zh: "（引导未完成）",
    en: "(tutorial unfinished)",
  },
  "desk.player.cardCount": {
    zh: "卡牌数量",
    en: "Card count",
  },
  "desk.player.cardCountValue": {
    zh: "{toLocaleString} 张",
    en: "{toLocaleString} cards",
  },
  "desk.player.topRarity": {
    zh: "最高品质",
    en: "Highest rarity",
  },
  "desk.player.coins": {
    zh: "金币",
    en: "Coins",
  },
  "desk.player.lastLogin": {
    zh: "最后登录",
    en: "Last login",
  },
  "desk.player.createdAt": {
    zh: "创建时间",
    en: "Created",
  },
  "desk.player.actionFailed": {
    zh: "操作失败",
    en: "Action failed",
  },
  "desk.player.keepCurrentWarn": {
    zh: "保留当前账号「{username}」，并把 osu! 账号「{osuUsername}」挂过来。原来的 osu! 账号「{username2}」（Lv.{level}，{cardCount} 张卡）会被封存，之后无法找回，进度不会合并。",
    en: "Keep your current account “{username}” and link the osu! account “{osuUsername}” to it. Your original osu! account “{username2}” (Lv.{level}, {cardCount} cards) will be archived and can't be recovered. Progress won't be merged.",
  },
  "desk.player.keepOsuWarn": {
    zh: "保留 osu! 账号「{username}」。当前账号「{username2}」（Lv.{level}，{cardCount} 张卡）会被封存，之后无法找回，进度不会合并。",
    en: "Keep the osu! account “{username}”. Your current account “{username2}” (Lv.{level}, {cardCount} cards) will be archived and can't be recovered. Progress won't be merged.",
  },
  "desk.player.confirmDiscardOther": {
    zh: "确认，另一边不要了",
    en: "Confirm, discard the other",
  },
  "desk.player.keepThisAccount": {
    zh: "保留这个账号",
    en: "Keep this account",
  },
  "desk.player.bothHaveProgressA": {
    zh: "osu! 账号「{osuUsername}」已经有进度了。两个账号",
    en: "The osu! account “{osuUsername}” already has progress. The two accounts",
  },
  "desk.player.bothHaveProgressB": {
    zh: "，只能留一个，另一个会被封存。",
    en: ", so you can only keep one. The other will be archived.",
  },
  "desk.player.cantMerge": {
    zh: "不能合并",
    en: "can't be merged",
  },
  "desk.player.currentAccountTag": {
    zh: "现在登录的账号",
    en: "Currently logged in",
  },
  "desk.player.pickOne": {
    zh: "二选一",
    en: "Pick one",
  },
  "desk.player.existingOsuTag": {
    zh: "已有的 osu! 账号",
    en: "Existing osu! account",
  },
  "desk.player.archiveNote": {
    zh: "封存：不会删除，只是登不上。邮箱和 osu! 号会释放出来，在售的挂单自动下架并退押金，进行中的出征会放弃。这次确认 10 分钟内有效（到 {toLocaleTimeString}）。",
    en: "Archiving doesn't delete anything, it just blocks login. The email and osu! account are released, active listings are delisted automatically with deposits refunded, and expeditions in progress are abandoned. This confirmation is valid for 10 minutes (until {toLocaleTimeString}).",
  },
  "desk.player.skipLink": {
    zh: "先不绑定了",
    en: "Never mind, don't link",
  },
  // panels/player/DeskLedgerList.tsx
  "desk.player.all": {
    zh: "全部",
    en: "All",
  },
  "desk.player.today": {
    zh: "今天",
    en: "Today",
  },
  "desk.player.yesterday": {
    zh: "昨天",
    en: "Yesterday",
  },
  "desk.player.loadFailed2": {
    zh: "流水加载失败",
    en: "Failed to load ledger",
  },
  "desk.player.filterAria": {
    zh: "按类别筛选",
    en: "Filter by category",
  },
  "desk.player.loading": {
    zh: "加载中",
    en: "Loading…",
  },
  "desk.player.emptyFiltered": {
    zh: "还没有{v}的记录",
    en: "No {v} records yet",
  },
  "desk.player.emptyAll": {
    zh: "还没有记录",
    en: "No records yet",
  },
  "desk.player.emptyHint": {
    zh: "开包、战斗之后会记在这里。",
    en: "Packs and battles will be logged here.",
  },
  "desk.player.listAria": {
    zh: "流水列表",
    en: "Ledger list",
  },
  "desk.player.loadingMore": {
    zh: "加载中…",
    en: "Loading…",
  },
  "desk.player.loadEarlier": {
    zh: "加载更早的记录",
    en: "Load earlier records",
  },
  // panels/player/LedgerBox.tsx
  "desk.player.ledger": {
    zh: "流水",
    en: "Ledger",
  },
  "desk.player.ledgerTitle": {
    zh: "货币、道具、卡包、卡牌的增减记录",
    en: "Gains and losses of currency, items, packs and cards",
  },
  "desk.player.close": {
    zh: "关闭",
    en: "Close",
  },
  "desk.player.closeAria": {
    zh: "关闭流水",
    en: "Close ledger",
  },
  "desk.player.sinceLaunch": {
    zh: "只记录上线之后的变化。",
    en: "Only changes made after launch are recorded.",
  },
  // panels/player/bind-return.ts
  "desk.player.alreadyLinked": {
    zh: "这个账号已经绑定过 osu! 了",
    en: "This account is already linked to osu!",
  },
  "desk.player.sessionChanged": {
    zh: "授权回来时登录的账号变了，为了安全这次绑定已取消，请重新绑定",
    en: "The logged-in account changed during authorization, so this link was canceled for safety. Please link again.",
  },
  "desk.player.unknownUser": {
    zh: "找不到当前账号，请重新登录后再试",
    en: "Couldn't find your current account. Please log in again and try again.",
  },
  "desk.player.needLogin": {
    zh: "请先登录，再绑定 osu!",
    en: "Please log in first, then link osu!",
  },
  "desk.player.authDenied": {
    zh: "你在 osu! 授权页取消了授权，账号没有绑定",
    en: "You canceled authorization on the osu! page, so your account wasn't linked.",
  },
  "desk.player.linkFailed": {
    zh: "绑定没有成功，请稍后再试",
    en: "Linking didn't succeed. Please try again later.",
  },
  // panels/player/AboutPanel.tsx
  "desk.player.termsBody1": {
    zh: "Choke! 是非盈利同人项目，与 osu! 官方无关。",
    en: "Choke! is a non-profit fan project and is not affiliated with osu!.",
  },
  "desk.player.termsBody2": {
    zh: "禁止利用漏洞、脚本或市场对倒获取不当利益；违规账号可被限制市场功能或封禁。",
    en: "Exploiting bugs, scripts or wash trading on the market for unfair gain is prohibited. Violating accounts may lose market access or be banned.",
  },
  "desk.player.termsBody3": {
    zh: "市场交易以服务端记录为准；因误操作导致的交易不会回滚。",
    en: "Market trades follow the server's records. Trades made by mistake will not be rolled back.",
  },
  "desk.player.termsBody4": {
    zh: "游戏内所有玩家卡面素材版权归原作者与 osu! 所有，仅用于展示。",
    en: "Copyright of all player card art in the game belongs to the original authors and osu!, and it is used for display only.",
  },
  "desk.player.bindStale": {
    zh: "这次绑定已失效，请重新查看",
    en: "This link request has expired. Please check again",
  },
  "desk.player.monthDay": {
    zh: "{month} 月 {day} 日",
    en: "{month}/{day}",
  },

  // ───── 10. 会话与接口错误提示（desk.session.*）─────
  // session/api.ts
  "desk.session.timeout": {
    zh: "请求超时，请稍后再试",
    en: "Request timed out. Please try again later.",
  },
  "desk.session.networkDown": {
    zh: "网络不通，请检查连接",
    en: "Network unreachable. Check your connection.",
  },
  "desk.session.badResponse": {
    zh: "服务器返回了无法识别的内容",
    en: "The server returned something unrecognizable",
  },
  "desk.session.serviceDown": {
    zh: "服务暂时不可用（{status}）",
    en: "Service temporarily unavailable ({status})",
  },
  "desk.session.requestFailed": {
    zh: "请求失败",
    en: "Request failed",
  },
  // session/store.ts
  "desk.session.yourHeroCard": {
    zh: "你的本体卡",
    en: "Your signature card",
  },
  // session/useDeskSession.ts
  "desk.session.userLoadFail": {
    zh: "账号读取失败",
    en: "Couldn't load your account",
  },
  "desk.session.packLoadFail": {
    zh: "卡包库存读取失败",
    en: "Couldn't load pack stock",
  },

  // ───── 11. 桌面物件与公共工具（desk.lib.*）─────
  // lib/objects.ts
  "desk.lib.albumLabel": {
    zh: "卡册",
    en: "Album",
  },
  "desk.lib.albumThing": {
    zh: "活页夹",
    en: "Binder",
  },
  "desk.lib.codexLabel": {
    zh: "图鉴",
    en: "Codex",
  },
  "desk.lib.codexThing": {
    zh: "书签",
    en: "Bookmark",
  },
  "desk.lib.aboutLabel": {
    zh: "关于",
    en: "About",
  },
  "desk.lib.aboutThing": {
    zh: "便签",
    en: "Sticky note",
  },
  "desk.lib.marketLabel": {
    zh: "市场",
    en: "Market",
  },
  "desk.lib.marketThing": {
    zh: "价签盒",
    en: "Price-tag box",
  },
  "desk.lib.backpackLabel": {
    zh: "背包",
    en: "Backpack",
  },
  "desk.lib.backpackThing": {
    zh: "纸盒",
    en: "Cardboard box",
  },
  "desk.lib.packsLabel": {
    zh: "抽卡",
    en: "Packs",
  },
  "desk.lib.packsThing": {
    zh: "卡包展架",
    en: "Pack rack",
  },
  "desk.lib.dealLabel": {
    zh: "发牌",
    en: "Deal",
  },
  "desk.lib.dealThing": {
    zh: "按钮",
    en: "Button",
  },
  "desk.lib.deckLabel": {
    zh: "配队",
    en: "Lineup",
  },
  "desk.lib.deckThing": {
    zh: "卡套槽",
    en: "Card-sleeve slot",
  },
  "desk.lib.battleLabel": {
    zh: "远征",
    en: "Expedition",
  },
  "desk.lib.battleThing": {
    zh: "对战垫",
    en: "Battle Mat",
  },
  "desk.lib.questsLabel": {
    zh: "任务",
    en: "Quests",
  },
  "desk.lib.questsThing": {
    zh: "公告板",
    en: "Notice board",
  },
  "desk.lib.shopLabel": {
    zh: "商店",
    en: "Shop",
  },
  "desk.lib.shopThing": {
    zh: "小摊位",
    en: "Little stall",
  },
  "desk.lib.accountLabel": {
    zh: "账号",
    en: "Account",
  },
  "desk.lib.accountThing": {
    zh: "工作证",
    en: "ID badge",
  },
  "desk.lib.mailLabel": {
    zh: "邮件",
    en: "Mail",
  },
  "desk.lib.mailThing": {
    zh: "信封",
    en: "Envelope",
  },
  "desk.lib.plantationLabel": {
    zh: "种植园",
    en: "Plantation",
  },
  "desk.lib.plantationThing": {
    zh: "盆栽",
    en: "Potted plant",
  },
  // lib/rarity.ts
  "desk.lib.poolNormalLabel": {
    zh: "普通卡池",
    en: "Normal Pack",
  },
  "desk.lib.poolNormalShort": {
    zh: "普通",
    en: "Normal",
  },
  "desk.lib.poolBulkLabel": {
    zh: "补给卡池",
    en: "Supply Pack",
  },
  "desk.lib.poolBulkShort": {
    zh: "补给",
    en: "Supply",
  },
  "desk.lib.poolGoldenLabel": {
    zh: "黄金卡池",
    en: "Golden Pack",
  },
  "desk.lib.poolGoldenShort": {
    zh: "黄金",
    en: "Golden",
  },
  "desk.lib.poolRadiantLabel": {
    zh: "璀璨卡池",
    en: "Radiant Pack",
  },
  "desk.lib.poolRadiantShort": {
    zh: "璀璨",
    en: "Radiant",
  },
  "desk.lib.poolSkyLabel": {
    zh: "天穹卡池",
    en: "Sky Pack",
  },
  "desk.lib.poolSkyShort": {
    zh: "天穹",
    en: "Sky",
  },
  "desk.lib.poolPrismLabel": {
    zh: "棱彩卡池",
    en: "Prism Pack",
  },
  "desk.lib.poolPrismShort": {
    zh: "棱彩",
    en: "Prism",
  },
  "desk.lib.poolStarterLabel": {
    zh: "新手卡包",
    en: "Starter Pack",
  },
  "desk.lib.poolStarterShort": {
    zh: "新手",
    en: "Starter",
  },
  // lib/skins.ts
  "desk.lib.skinPurpleBlack": {
    zh: "紫黑对战垫",
    en: "Purple-black Battle Mat",
  },

  // ───── 12. 邮件（desk.mail.*）─────
  // panels/mail/MailBox.tsx
  "desk.mail.kindSystem": {
    zh: "系统",
    en: "System",
  },
  "desk.mail.kindExpedition": {
    zh: "出征",
    en: "Expedition",
  },
  "desk.mail.kindReward": {
    zh: "奖励",
    en: "Reward",
  },
  "desk.mail.lineFoil": {
    zh: "{label}（闪）",
    en: "{label} (Foil)",
  },
  "desk.mail.actionFailed": {
    zh: "操作失败",
    en: "Action failed",
  },
  "desk.mail.loadFailed": {
    zh: "邮件加载失败",
    en: "Failed to load mail",
  },
  "desk.mail.claimedToast": {
    zh: "附件已领取",
    en: "Attachments claimed",
  },
  "desk.mail.skippedNote": {
    zh: "（{length} 封跳过）",
    en: "({length} skipped)",
  },
  "desk.mail.claimAllDone": {
    zh: "已领取 {claimed} 封邮件的附件{failNote}",
    en: "Attachments claimed from mail: {claimed}{failNote}",
  },
  "desk.mail.claimAllNone": {
    zh: "没有可领取的附件{failNote}",
    en: "No attachments to claim{failNote}",
  },
  "desk.mail.mailbox": {
    zh: "邮箱",
    en: "Mailbox",
  },
  "desk.mail.mailboxAria": {
    zh: "邮箱，{unread} 封未读，{claimable} 封有附件",
    en: "Mailbox, {unread} unread, {claimable} with attachments",
  },
  "desk.mail.unread": {
    zh: "未读",
    en: "Unread",
  },
  "desk.mail.toClaim": {
    zh: "待领",
    en: "To claim",
  },
  "desk.mail.close": {
    zh: "关闭",
    en: "Close",
  },
  "desk.mail.closeMailbox": {
    zh: "关闭邮箱",
    en: "Close mailbox",
  },
  "desk.mail.listAria": {
    zh: "邮件列表",
    en: "Mail list",
  },
  "desk.mail.loading": {
    zh: "加载中",
    en: "Loading…",
  },
  "desk.mail.retry": {
    zh: "重试",
    en: "Retry",
  },
  "desk.mail.emptyMailbox": {
    zh: "邮箱是空的",
    en: "Your mailbox is empty",
  },
  "desk.mail.pinnedAria": {
    zh: "已置顶",
    en: "Pinned",
  },
  "desk.mail.giftAria": {
    zh: "有未领取的附件",
    en: "Has unclaimed attachments",
  },
  "desk.mail.daysLeft": {
    zh: "还剩 {left} 天",
    en: "{left}d left",
  },
  "desk.mail.pickMail": {
    zh: "选一封邮件查看内容",
    en: "Select a mail to read it",
  },
  "desk.mail.noMailHint": {
    zh: "有新邮件时会在这里显示",
    en: "New mail will show up here",
  },
  "desk.mail.pinnedNoExpire": {
    zh: " · 已置顶，不会过期",
    en: " · Pinned, never expires",
  },
  "desk.mail.attachments": {
    zh: "附件",
    en: "Attachments",
  },
  "desk.mail.claimed": {
    zh: "已领取",
    en: "Claimed",
  },
  "desk.mail.claimAttachments": {
    zh: "领取附件",
    en: "Claim attachments",
  },
  "desk.mail.pinLimitTitle": {
    zh: "最多置顶 {pinLimit} 封（当前 {pinned} 封）",
    en: "Up to {pinLimit} pinned (currently {pinned})",
  },
  "desk.mail.unpin": {
    zh: "取消置顶",
    en: "Unpin",
  },
  "desk.mail.delete": {
    zh: "删除",
    en: "Delete",
  },
  "desk.mail.deleteNeedClaim": {
    zh: "先领取附件才能删除",
    en: "Claim the attachments before deleting",
  },
  "desk.mail.deleteNeedUnpin": {
    zh: "先取消置顶才能删除",
    en: "Unpin it before deleting",
  },
  "desk.mail.deleteMail": {
    zh: "删除这封邮件",
    en: "Delete this mail",
  },
  "desk.mail.retentionNote": {
    zh: "邮件保留 {MAIL_RETENTION_DAYS} 天，置顶的邮件不会过期（最多 {pinLimit} 封）。带附件的邮件到期时会自动领取。",
    en: "Mail is kept for {MAIL_RETENTION_DAYS} days. Pinned mail never expires (up to {pinLimit}). Mail with attachments is claimed automatically when it expires.",
  },
  // panels/mail/MailTray.tsx
  "desk.mail.filterAll": {
    zh: "全部",
    en: "All",
  },
  "desk.mail.filterGift": {
    zh: "有附件",
    en: "With attachments",
  },
  "desk.mail.emptyUnread": {
    zh: "没有未读的信",
    en: "No unread mail",
  },
  "desk.mail.emptyGift": {
    zh: "没有待收的附件",
    en: "No attachments to claim",
  },
  "desk.mail.stageTag": {
    zh: "邮件",
    en: "Mail",
  },
  "desk.mail.stageSubtitle": {
    zh: "出征结算和奖励都会寄到这里",
    en: "Expedition results and rewards are delivered here",
  },
  "desk.mail.guestLockTitle": {
    zh: "登录后才能收信",
    en: "Log in to receive mail",
  },
  "desk.mail.guestLockText": {
    zh: "用 osu! 或游客身份登录后，出征结算和奖励都会寄到这里。",
    en: "Log in with osu! or as a guest, and expedition results and rewards will be delivered here.",
  },
  "desk.mail.statGift": {
    zh: "· 附件待收",
    en: "· Attachments to claim",
  },
  "desk.mail.statPinned": {
    zh: "· 置顶",
    en: "· Pinned",
  },
  "desk.mail.filterAria": {
    zh: "筛选邮件",
    en: "Filter mail",
  },
  "desk.mail.trayAria": {
    zh: "收件托盘",
    en: "Inbox tray",
  },
  "desk.mail.trayRetention": {
    zh: "邮件保留 {MAIL_RETENTION_DAYS} 天；置顶的不过期（最多 {pinLimit} 封）。带附件的信到期会自动收下。",
    en: "Mail is kept for {MAIL_RETENTION_DAYS} days. Pinned mail never expires (up to {pinLimit}). Mail with attachments is claimed automatically when it expires.",
  },
  "desk.mail.switchToAllHint": {
    zh: "换回全部邮件看看。",
    en: "Switch back to all mail to take a look.",
  },
  "desk.mail.viewAll": {
    zh: "查看全部邮件",
    en: "View all mail",
  },
  "desk.mail.pickLetter": {
    zh: "从左边挑一封信拆开",
    en: "Pick a letter from the left to open",
  },
  "desk.mail.noMailYet": {
    zh: "还没有邮件",
    en: "No mail yet",
  },
  "desk.mail.noMailDesc": {
    zh: "出征结算、系统奖励和补发的东西都会寄到这里。",
    en: "Expedition results, system rewards and re-issued items are delivered here.",
  },
  "desk.mail.fetchAgain": {
    zh: "再取一次",
    en: "Fetch again",
  },
  "desk.mail.fetching": {
    zh: "正在取信……",
    en: "Fetching mail…",
  },
  "desk.mail.trayEmpty": {
    zh: "托盘里还没有信",
    en: "No mail in the tray yet",
  },
  "desk.mail.trayEmptyDesc": {
    zh: "出征结算、系统奖励会寄到这里。",
    en: "Expedition results and system rewards are delivered here.",
  },
  "desk.mail.unreadSr": {
    zh: "（未读）",
    en: "(Unread)",
  },
  "desk.mail.expiresAutoClaim": {
    zh: "{left} 天后到期，附件会自动收下",
    en: "Expires in {left}d; attachments are claimed automatically",
  },
  "desk.mail.unclaimedGift": {
    zh: "有附件没收",
    en: "Unclaimed attachments",
  },
  "desk.mail.daysShort": {
    zh: "{left} 天",
    en: "{left}d",
  },
  "desk.mail.detailExpiresIn": {
    zh: "还剩 {left} 天过期",
    en: "Expires in {left}d",
  },
  "desk.mail.detailAutoClaim": {
    zh: "，到期会自动收下附件",
    en: ", attachments will be claimed automatically on expiry",
  },
  "desk.mail.noBody": {
    zh: "（这封信没有正文）",
    en: "(This letter has no body)",
  },
  "desk.mail.claimedBadge": {
    zh: "已收下",
    en: "Claimed",
  },
  "desk.mail.itemKinds": {
    zh: "{length} 样",
    en: "Items: {length}",
  },
  "desk.mail.claimPending": {
    zh: "收取中…",
    en: "Claiming…",
  },
  "desk.mail.claimBtn": {
    zh: "收下附件",
    en: "Claim attachments",
  },
  "desk.mail.working": {
    zh: "处理中…",
    en: "Working…",
  },
  "desk.mail.pinBtn": {
    zh: "置顶",
    en: "Pin",
  },
  "desk.mail.deleting": {
    zh: "删除中…",
    en: "Deleting…",
  },
  "desk.mail.pinFull": {
    zh: "置顶已满 {pinLimit} 封，先取消一封再置顶",
    en: "Pin limit of {pinLimit} reached. Unpin one first",
  },
  // panels/mail/useMail.ts
  "desk.mail.deleteNeedClaim2": {
    zh: "先收下附件才能删除",
    en: "Claim the attachments before deleting",
  },
  "desk.mail.claimedLines": {
    zh: "收下了：{lines}",
    en: "Claimed: {lines}",
  },
  // panels/mail/MailBox.tsx
  "desk.mail.pinnedLabel": {
    zh: "置顶",
    en: "Pinned",
  },
  "desk.mail.claimAll": {
    zh: "一键领取",
    en: "Claim all",
  },
  "desk.mail.claimAllN": {
    zh: "一键领取（{n}）",
    en: "Claim all ({n})",
  },
  "desk.mail.expiresIn": {
    zh: " · 还剩 {left} 天过期",
    en: " · Expires in {left}d",
  },
  "desk.mail.expiresAuto": {
    zh: "，到期会自动领取附件",
    en: ", attachments are claimed automatically on expiry",
  },

  // ───── 13. 桌面外壳（desk.shell.*）─────
  // shell/ConfirmBar.tsx
  "desk.shell.cancel": {
    zh: "取消",
    en: "Cancel",
  },
  // shell/DeskDrawer.tsx
  "desk.shell.drawerEmpty": {
    zh: "把桌上的物件拖进来收好",
    en: "Drag items from the desk in here to stow them",
  },
  "desk.shell.stowedItemAria": {
    zh: "{label}（{thing}）：点开，拖回桌面；回车取出到桌面",
    en: "{label} ({thing}): click to open, drag back to the desk; press Enter to take it out onto the desk",
  },
  "desk.shell.closeDrawer": {
    zh: "合上抽屉",
    en: "Close drawer",
  },
  "desk.shell.openDrawer": {
    zh: "拉开抽屉",
    en: "Open drawer",
  },
  "desk.shell.drawer": {
    zh: "抽屉",
    en: "Drawer",
  },
  // shell/DeskObject.tsx
  "desk.shell.clockDaysHours": {
    zh: "{days} 天 {floor} 时",
    en: "{days}d {floor}h",
  },
  "desk.shell.notLoggedIn": {
    zh: "未登录",
    en: "Not logged in",
  },
  "desk.shell.expSaved": {
    zh: "已保存",
    en: "Saved",
  },
  "desk.shell.onExpedition": {
    zh: "远征中",
    en: "On expedition",
  },
  "desk.shell.settling": {
    zh: "正在结算",
    en: "Settling",
  },
  "desk.shell.stepN": {
    zh: "第 {step} 步",
    en: "Step {step}",
  },
  "desk.shell.timeLeft": {
    zh: " · 剩 {leftMs}",
    en: " · {leftMs} left",
  },
  "desk.shell.matContinue": {
    zh: "点对战垫继续远征",
    en: "Click the Battle Mat to continue your expedition",
  },
  "desk.shell.matBackToMap": {
    zh: "点对战垫回到地图",
    en: "Click the Battle Mat to return to the map",
  },
  "desk.shell.currentPoolSwitch": {
    zh: "当前{label}，切换卡池",
    en: "Current: {label}, switch pack",
  },
  "desk.shell.switchPool": {
    zh: "切换卡池",
    en: "Switch pack",
  },

  // ───── 14. 商店（desk.shop.*）─────
  // panels/shop/GachaPanel.tsx
  "desk.shop.poolStarter": {
    zh: "新手",
    en: "Starter",
  },
  "desk.shop.poolNormal": {
    zh: "普通",
    en: "Normal",
  },
  "desk.shop.poolGolden": {
    zh: "黄金",
    en: "Golden",
  },
  "desk.shop.poolRadiant": {
    zh: "璀璨",
    en: "Radiant",
  },
  "desk.shop.poolSky": {
    zh: "天穹",
    en: "Sky",
  },
  "desk.shop.poolPrism": {
    zh: "棱彩",
    en: "Prism",
  },
  "desk.shop.poolSupply": {
    zh: "补给",
    en: "Supply",
  },
  "desk.shop.openFail": {
    zh: "开包失败",
    en: "Failed to open pack",
  },
  "desk.shop.openedSavedMsg": {
    zh: "卡包已开启，卡牌已收入卡册；{message}。请到卡册查看。",
    en: "Pack opened and the cards were added to your album; {message}. Check your album.",
  },
  "desk.shop.openedSaved": {
    zh: "卡包已开启，卡牌已收入卡册，请到卡册查看。",
    en: "Pack opened and the cards were added to your album. Check your album.",
  },
  "desk.shop.batchFail": {
    zh: "连开失败",
    en: "Batch open failed",
  },
  "desk.shop.loginToOpen": {
    zh: "登录后开包",
    en: "Log in to open packs",
  },
  "desk.shop.cardsSavedToAccount": {
    zh: "抽到的卡会直接写入你的账号。",
    en: "Cards you get are saved straight to your account.",
  },
  "desk.shop.dragToDesk": {
    zh: "拖到桌面",
    en: "Drag to desk",
  },
  "desk.shop.inAlbumDragOut": {
    zh: "已收入卡册。想摆到桌上，就把卡拖出去。",
    en: "Added to your album. Drag a card out to put it on the desk.",
  },
  "desk.shop.dealAllToDesk": {
    zh: "全部发到桌面",
    en: "Deal all to desk",
  },
  "desk.shop.openAnother": {
    zh: "再开一包",
    en: "Open another pack",
  },
  "desk.shop.done": {
    zh: "完成",
    en: "Done",
  },
  "desk.shop.clickToOpenNow": {
    zh: "点一下卡包，直接拆开",
    en: "Click the pack to tear it open right away",
  },
  "desk.shop.clickToTearFront": {
    zh: "点一下卡包，拿到面前撕开",
    en: "Click the pack to bring it front and center and tear it open",
  },
  "desk.shop.stockLoadFail": {
    zh: "库存没读出来",
    en: "Couldn't load stock",
  },
  "desk.shop.noPacksLeft": {
    zh: "没有{name}卡包了",
    en: "No {name} packs left",
  },
  "desk.shop.stockRefreshFail": {
    zh: "库存刷新失败，数量可能不是最新的。",
    en: "Couldn't refresh stock. The counts may be out of date.",
  },
  "desk.shop.open1": {
    zh: "开 1 包",
    en: "Open 1 pack",
  },
  "desk.shop.openMulti": {
    zh: "开 {MULTI_OPEN} 包",
    en: "Open {MULTI_OPEN} packs",
  },
  "desk.shop.opening": {
    zh: "开包中……",
    en: "Opening pack…",
  },
  "desk.shop.claimStarter": {
    zh: "领取新手卡包",
    en: "Claim starter pack",
  },
  "desk.shop.reloadStock": {
    zh: "重新读取库存",
    en: "Reload stock",
  },
  "desk.shop.checkBackpack": {
    zh: "去背包看看",
    en: "Check backpack",
  },
  // panels/shop/GachaRack.tsx
  "desk.shop.close": {
    zh: "关闭",
    en: "Close",
  },
  "desk.shop.openPacksBadge": {
    zh: "抽卡",
    en: "Open packs",
  },
  "desk.shop.packName": {
    zh: "{name}卡包",
    en: "{name} Pack",
  },
  "desk.shop.stock": {
    zh: "库存",
    en: "Stock",
  },
  "desk.shop.packsPerPack": {
    zh: "包 · 每包 {packSize} 张",
    en: "packs · {packSize} cards each",
  },
  "desk.shop.tearOpenPack": {
    zh: "拆开{name}卡包",
    en: "Tear open {name} pack",
  },
  "desk.shop.skipAnimation": {
    zh: "跳过开包动画",
    en: "Skip pack animation",
  },
  "desk.shop.cardOdds": {
    zh: "出卡概率",
    en: "Card odds",
  },
  "desk.shop.foil": {
    zh: "闪卡",
    en: "Foil",
  },
  "desk.shop.oddsNotLoaded": {
    zh: "概率还没读出来。",
    en: "Odds haven't loaded yet.",
  },
  "desk.shop.packPicker": {
    zh: "卡池",
    en: "Pack types",
  },
  "desk.shop.packStockAria": {
    zh: "{name}卡包，库存 {count}",
    en: "{name} Pack, {count} in stock",
  },
  // panels/shop/GachaStage.tsx
  "desk.shop.noteStarter": {
    zh: "一次性 · 必出传奇",
    en: "One-time · guaranteed Legendary",
  },
  "desk.shop.noteNormal": {
    zh: "日常主力",
    en: "Everyday workhorse",
  },
  "desk.shop.noteGolden": {
    zh: "任务产出",
    en: "Quest reward",
  },
  "desk.shop.noteRadiant": {
    zh: "周常奖励",
    en: "Weekly reward",
  },
  "desk.shop.noteSky": {
    zh: "月常奖励",
    en: "Monthly reward",
  },
  "desk.shop.notePrism": {
    zh: "赛季牌面",
    en: "Season cards",
  },
  "desk.shop.noteSupply": {
    zh: "补给箱产出",
    en: "From supply crates",
  },
  "desk.shop.packInfo": {
    zh: "卡池信息",
    en: "Pack info",
  },
  "desk.shop.unitPacks": {
    zh: "包",
    en: "packs",
  },
  "desk.shop.statPerPack": {
    zh: "每包",
    en: "Per pack",
  },
  "desk.shop.unitCards": {
    zh: "张",
    en: "cards",
  },
  // panels/shop/ListingDesk.tsx
  "desk.shop.listingDesk": {
    zh: "上架台",
    en: "Listing desk",
  },
  "desk.shop.lockedBrowseOnly": {
    zh: "{locked}。现在只能浏览。",
    en: "{locked}. Browse only for now.",
  },
  "desk.shop.dragToList": {
    zh: "把卡拖到这里上架",
    en: "Drag a card here to list it",
  },
  "desk.shop.deskOrAlbum": {
    zh: "桌上的卡、卡册里的卡都行",
    en: "Cards from your desk or your album both work",
  },
  "desk.shop.openAlbum": {
    zh: "打开卡册",
    en: "Open album",
  },
  "desk.shop.listedMsg": {
    zh: "{name} 已上架 · {price} 金币",
    en: "{name} listed · {price} coins",
  },
  "desk.shop.listFail": {
    zh: "上架失败",
    en: "Listing failed",
  },
  "desk.shop.foilSuffix": {
    zh: " · 闪",
    en: " · Foil",
  },
  "desk.shop.putBack": {
    zh: "放回桌上",
    en: "Put back on desk",
  },
  "desk.shop.dontSell": {
    zh: "不卖了",
    en: "Don't sell",
  },
  "desk.shop.heroNoList": {
    zh: "本体卡绑定在你的账号上，不能上架",
    en: "Signature cards are bound to your account and can't be listed",
  },
  "desk.shop.localCardNoSell": {
    zh: "这张是本地的旧卡，不在账号的卡册里，卖不了",
    en: "This is an old local card that isn't in your account album, so it can't be sold",
  },
  "desk.shop.refAvg": {
    zh: "参考均价",
    en: "Avg. price",
  },
  "desk.shop.freePricing": {
    zh: "（自由定价）",
    en: "(free pricing)",
  },
  "desk.shop.refFail": {
    zh: "参考价读取失败",
    en: "Couldn't load the reference price",
  },
  "desk.shop.retry": {
    zh: "重试",
    en: "Retry",
  },
  "desk.shop.noSalesYet": {
    zh: "还没有成交记录，价格自己定",
    en: "No sales yet. Set your own price",
  },
  "desk.shop.listPriceAria": {
    zh: "上架价格（金币）",
    en: "Listing price (coins)",
  },
  "desk.shop.coinsUnit": {
    zh: "金币",
    en: "coins",
  },
  "desk.shop.upfront": {
    zh: "预扣",
    en: "Upfront",
  },
  "desk.shop.upfrontDetail": {
    zh: "金币：上架税 {listTax}（不退）· 押金 {deposit}（成交、下架或 7 天到期时退回）。成交时另扣 5% 成交税。",
    en: "coins: listing tax {listTax} (non-refundable) · deposit {deposit} (refunded when it sells, is unlisted or expires after 7 days). A 5% sales tax is charged when it sells.",
  },
  "desk.shop.priceRange": {
    zh: "价格要在 1–{MARKET_MAX_PRICE} 金币之间",
    en: "Price must be between 1–{MARKET_MAX_PRICE} coins",
  },
  "desk.shop.bandRange": {
    zh: "这张卡现在只能挂 {minPrice}–{maxPrice} 金币",
    en: "This card can only be listed for {minPrice}–{maxPrice} coins right now",
  },
  "desk.shop.upfrontShort": {
    zh: "金币不够付预扣：还差 {num}",
    en: "Not enough coins for the upfront cost: {num} short",
  },
  "desk.shop.listing": {
    zh: "上架中…",
    en: "Listing…",
  },
  "desk.shop.confirmList": {
    zh: "再点一次：以 {value} 金币上架",
    en: "Click again to list for {value} coins",
  },
  "desk.shop.list": {
    zh: "上架",
    en: "List",
  },
  // panels/shop/MarketPanel.tsx
  "desk.shop.allKinds": {
    zh: "全部类型",
    en: "All kinds",
  },
  "desk.shop.kindRegular": {
    zh: "普通卡",
    en: "Regular cards",
  },
  "desk.shop.kindMirrorOnly": {
    zh: "只看镜像",
    en: "Mirror only",
  },
  "desk.shop.allRarities": {
    zh: "全部品质",
    en: "All rarities",
  },
  "desk.shop.sortNew": {
    zh: "最新上架",
    en: "Newest",
  },
  "desk.shop.sortPriceAsc": {
    zh: "价格从低到高",
    en: "Price: low to high",
  },
  "desk.shop.sortPriceDesc": {
    zh: "价格从高到低",
    en: "Price: high to low",
  },
  "desk.shop.marketLoadFail": {
    zh: "加载市场失败",
    en: "Failed to load the market",
  },
  "desk.shop.ownLoadFail": {
    zh: "我的上架读取失败",
    en: "Couldn't load your listings",
  },
  "desk.shop.boughtMsg": {
    zh: "买到了 {name} · 花费 {price} 金币",
    en: "Bought {name} · paid {price} coins",
  },
  "desk.shop.tradeLocked": {
    zh: "市场交易暂未解锁",
    en: "Market trading isn't unlocked yet",
  },
  "desk.shop.coinsShortRefreshed": {
    zh: "金币不足，已刷新列表",
    en: "Not enough coins. List refreshed",
  },
  "desk.shop.goneRefreshed": {
    zh: "该挂单已被买走或下架，已刷新列表",
    en: "That listing was sold or taken down. List refreshed",
  },
  "desk.shop.reasonRefreshed": {
    zh: "{reason}，已刷新列表",
    en: "{reason}. List refreshed",
  },
  "desk.shop.unlistedMsg": {
    zh: "{name} 已下架",
    en: "{name} unlisted",
  },
  "desk.shop.notOnShelfRefreshed": {
    zh: "该挂单已不在架上，已刷新列表",
    en: "That listing is no longer on the shelf. List refreshed",
  },
  "desk.shop.unlistFail": {
    zh: "下架失败",
    en: "Unlisting failed",
  },
  "desk.shop.needBindToBuy": {
    zh: "登录并绑定 osu! 账号后才能购买",
    en: "Log in and link your osu! account to buy",
  },
  "desk.shop.browsingStalls": {
    zh: "正在逛摊…",
    en: "Browsing the stalls…",
  },
  "desk.shop.onSale": {
    zh: "在售",
    en: "On sale",
  },
  "desk.shop.listingsRefreshing": {
    zh: "条{refreshing}",
    en: "listings{refreshing}",
  },
  "desk.shop.marketTag": {
    zh: "市场",
    en: "Market",
  },
  "desk.shop.browseOnly": {
    zh: "仅可浏览",
    en: "Browse only",
  },
  "desk.shop.linkToTrade": {
    zh: "绑定 osu! 后可买卖",
    en: "Link osu! to buy and sell",
  },
  "desk.shop.linkOsu": {
    zh: "绑定 osu!",
    en: "Link osu!",
  },
  "desk.shop.walletAria": {
    zh: "我的钱和挂单",
    en: "Your coins and listings",
  },
  "desk.shop.selling": {
    zh: "在卖",
    en: "Selling",
  },
  "desk.shop.cardsOnSale": {
    zh: "在售的卡",
    en: "Cards on sale",
  },
  "desk.shop.searchPlaceholder": {
    zh: "搜卡名",
    en: "Search card name",
  },
  "desk.shop.searchAria": {
    zh: "搜索市场卡牌名称",
    en: "Search market card names",
  },
  "desk.shop.filterKind": {
    zh: "按类型筛选",
    en: "Filter by type",
  },
  "desk.shop.filterRarity": {
    zh: "按品质筛选",
    en: "Filter by rarity",
  },
  "desk.shop.sort": {
    zh: "排序",
    en: "Sort",
  },
  "desk.shop.clearFilters": {
    zh: "清空筛选",
    en: "Clear filters",
  },
  "desk.shop.refreshingList": {
    zh: "正在刷新列表…",
    en: "Refreshing list…",
  },
  "desk.shop.refreshList": {
    zh: "刷新列表",
    en: "Refresh list",
  },
  "desk.shop.retrying": {
    zh: "重试中…",
    en: "Retrying…",
  },
  "desk.shop.stockingShelves": {
    zh: "正在摆货……",
    en: "Stocking the shelves…",
  },
  "desk.shop.noFilterMatch": {
    zh: "没有符合筛选的卡",
    en: "No cards match your filters",
  },
  "desk.shop.shelvesEmpty": {
    zh: "货架还是空的",
    en: "The shelves are empty",
  },
  "desk.shop.emptyNeedLink": {
    zh: "还没有人上架。绑定 osu! 后你也可以把卡挂上来。",
    en: "Nobody has listed anything yet. Link osu! and you can list cards too.",
  },
  "desk.shop.emptyBeFirst": {
    zh: "还没有人上架。把卡拖到右边的上架台，你就是第一个。",
    en: "Nobody has listed anything yet. Drag a card to the listing desk on the right and you'll be the first.",
  },
  "desk.shop.mirror": {
    zh: "镜像",
    en: "Mirror",
  },
  "desk.shop.foilShort": {
    zh: "闪",
    en: "Foil",
  },
  "desk.shop.priceCoins": {
    zh: "{price} 金币",
    en: "{price} coins",
  },
  "desk.shop.mine": {
    zh: "我的",
    en: "Mine",
  },
  "desk.shop.listedByYou": {
    zh: "自己挂的",
    en: "Listed by you",
  },
  "desk.shop.linkBtn": {
    zh: "绑定",
    en: "Link",
  },
  "desk.shop.coinsShortOf": {
    zh: "金币不足：{coins} / {price}",
    en: "Not enough coins: {coins} / {price}",
  },
  "desk.shop.buying": {
    zh: "购买中…",
    en: "Buying…",
  },
  "desk.shop.shortBy": {
    zh: "差 {num}",
    en: "{num} short",
  },
  "desk.shop.buy": {
    zh: "购买",
    en: "Buy",
  },
  "desk.shop.pagerAria": {
    zh: "翻页",
    en: "Pagination",
  },
  "desk.shop.prevPage": {
    zh: "上一页",
    en: "Previous page",
  },
  "desk.shop.pageWord": {
    zh: "第",
    en: "Page",
  },
  "desk.shop.pageOfTotal": {
    zh: "/ {pageCount} 页 · 共",
    en: "/ {pageCount} · Total",
  },
  "desk.shop.listingsUnit": {
    zh: "条",
    en: "listings",
  },
  "desk.shop.nextPage": {
    zh: "下一页",
    en: "Next page",
  },
  "desk.shop.buyFor": {
    zh: "花 {price} 金币买下",
    en: "Buy for {price} coins",
  },
  "desk.shop.confirmBuyHead": {
    zh: "买下 {isMirrorCard}{name}（{rarity}{foil} · Lv.{level}）？将花费",
    en: "Buy {isMirrorCard}{name} ({rarity}{foil} · Lv.{level})? It will cost",
  },
  "desk.shop.noRefund": {
    zh: "。买下后不能退款。",
    en: ". Purchases can't be refunded.",
  },
  "desk.shop.balance": {
    zh: "，余额",
    en: ", balance",
  },
  "desk.shop.tradeDesk": {
    zh: "交易台",
    en: "Trading desk",
  },
  "desk.shop.bindCardAria": {
    zh: "市场交易需要绑定",
    en: "Market trading requires linking",
  },
  "desk.shop.bindCardTitle": {
    zh: "市场交易需绑定 osu! 账号",
    en: "Market trading requires a linked osu! account",
  },
  "desk.shop.bindCardBody": {
    zh: "现在可以随便逛、搜、翻页。买卖要先绑定 osu! 账号：一个真人对应一个账号，防止开小号刷卡砸盘，价格才靠得住。",
    en: "You can browse, search and flip pages freely. To buy or sell, link an osu! account first: one real person, one account, so alt accounts can't farm cards and crash prices, and prices stay reliable.",
  },
  "desk.shop.bindCardPerk": {
    zh: "绑定后进度保留，还会补发神秘卡包，开出你的本体卡。",
    en: "Your progress is kept when you link, and you'll also get a Mystery Pack that opens your signature card.",
  },
  "desk.shop.goLinkOsu": {
    zh: "去绑定 osu!",
    en: "Link osu!",
  },
  "desk.shop.myListings": {
    zh: "我的上架",
    en: "My listings",
  },
  "desk.shop.noOwnListings": {
    zh: "还没有在卖的卡。挂单 7 天没人买会自动下架、退押金。",
    en: "You have nothing on sale. Listings that find no buyer in 7 days are taken down automatically and the deposit is refunded.",
  },
  "desk.shop.mirrorTag": {
    zh: "【镜像】",
    en: "[Mirror]",
  },
  "desk.shop.unlisting": {
    zh: "下架中…",
    en: "Unlisting…",
  },
  "desk.shop.unlist": {
    zh: "下架",
    en: "Unlist",
  },
  "desk.shop.loginToTrade": {
    zh: "登录后才能买卖，现在可以先逛逛。",
    en: "Log in to buy and sell. You can browse for now.",
  },
  // panels/shop/ShopStall.tsx
  "desk.shop.shelfSupply": {
    zh: "日常补给",
    en: "Daily Supply",
  },
  "desk.shop.shelfGamble": {
    zh: "碎片博弈",
    en: "Shard Gamble",
  },
  "desk.shop.shelfPity": {
    zh: "碎片保底",
    en: "Shard Guarantee",
  },
  "desk.shop.resetDaily": {
    zh: "每天 4:00 重置",
    en: "Resets daily at 4:00",
  },
  "desk.shop.resetWeekly": {
    zh: "每周一 4:00 重置",
    en: "Resets Mondays at 4:00",
  },
  "desk.shop.resetMonthly": {
    zh: "每月 1 日 4:00 重置",
    en: "Resets on the 1st at 4:00",
  },
  "desk.shop.periodDaily": {
    zh: "今日",
    en: "Today",
  },
  "desk.shop.periodWeekly": {
    zh: "本周",
    en: "This week",
  },
  "desk.shop.periodMonthly": {
    zh: "本月",
    en: "This month",
  },
  "desk.shop.expPoolTimes": {
    zh: "经验 ×{expPool}",
    en: "EXP ×{expPool}",
  },
  "desk.shop.essenceTimes": {
    zh: "闪卡精华 ×{essence}",
    en: "Foil essence ×{essence}",
  },
  "desk.shop.rarityShards": {
    zh: "{v} 碎片",
    en: "{v} shards",
  },
  "desk.shop.expPool": {
    zh: "经验",
    en: "EXP",
  },
  "desk.shop.foilEssence": {
    zh: "闪卡精华",
    en: "Foil essence",
  },
  "desk.shop.sealedInBackpack": {
    zh: "没拆的盒子已放进背包：{join}",
    en: "Unopened boxes were moved to your backpack: {join}",
  },
  "desk.shop.shopTag": {
    zh: "商店",
    en: "Shop",
  },
  "desk.shop.loginToShopBody": {
    zh: "用 osu! 或游客身份登录后，货架上的补给和碎片盲盒都能买。",
    en: "Log in with osu! or as a guest to buy supplies and shard boxes from the shelves.",
  },
  "desk.shop.loginToShopTitle": {
    zh: "登录后才能买东西",
    en: "Log in to buy things",
  },
  "desk.shop.shelvesLoadFail": {
    zh: "货架取不回来，请稍后再试",
    en: "Couldn't load the shelves. Please try again later.",
  },
  "desk.shop.buyError": {
    zh: "出了点问题，请稍后再试",
    en: "Something went wrong. Please try again later.",
  },
  "desk.shop.boughtGranted": {
    zh: "买到了：{granted}",
    en: "Bought: {granted}",
  },
  "desk.shop.openedGranted": {
    zh: "开出：{granted}",
    en: "Opened: {granted}",
  },
  "desk.shop.shelves": {
    zh: "货架",
    en: "Shelves",
  },
  "desk.shop.stockingShelvesLoad": {
    zh: "正在摆货架……",
    en: "Stocking the shelves…",
  },
  "desk.shop.shelvesFailTitle": {
    zh: "货架取不回来",
    en: "Couldn't load the shelves",
  },
  "desk.shop.shelvesNone": {
    zh: "货架上现在没有东西",
    en: "Nothing on the shelves right now",
  },
  "desk.shop.counter": {
    zh: "柜台",
    en: "Counter",
  },
  "desk.shop.counterSub": {
    zh: "买下的东西会递到这里",
    en: "Things you buy are handed over here",
  },
  "desk.shop.clearCounter": {
    zh: "收拾柜台",
    en: "Clear counter",
  },
  "desk.shop.counterHint": {
    zh: "碎片盲盒合着递过来，要自己点开；卡包能直接拖到桌上撕。",
    en: "Shard boxes are handed over sealed, so click to open them yourself. Packs can be dragged onto the desk and torn open.",
  },
  "desk.shop.counterEmpty": {
    zh: "柜台上还空着",
    en: "The counter is still empty",
  },
  "desk.shop.movedToBackpack": {
    zh: "较早的 {moved} 件已直接存入背包",
    en: "{moved} earlier items went straight to your backpack",
  },
  "desk.shop.walletAriaShop": {
    zh: "手上的钱",
    en: "Money on hand",
  },
  "desk.shop.coinsAmount": {
    zh: "金币 {coins}",
    en: "Coins {coins}",
  },
  "desk.shop.timeLeftShort": {
    zh: "还有 {left}",
    en: "{left} left",
  },
  "desk.shop.restocking": {
    zh: "正在补货",
    en: "Restocking",
  },
  "desk.shop.coinsNeedMore": {
    zh: "金币还差 {num}",
    en: "{num} more coins needed",
  },
  "desk.shop.itemNeedMore": {
    zh: "还差 {num} {itemId} · 分解卡牌可得",
    en: "{num} more {itemId} needed · dismantle cards to get some",
  },
  "desk.shop.gotBought": {
    zh: "买到",
    en: "Bought",
  },
  "desk.shop.periodRemaining": {
    zh: "{v}还能买",
    en: "{v} remaining",
  },
  "desk.shop.qtyAria": {
    zh: "购买数量",
    en: "Quantity",
  },
  "desk.shop.qtyLess": {
    zh: "少买一个",
    en: "Decrease quantity",
  },
  "desk.shop.qtyMore": {
    zh: "多买一个",
    en: "Increase quantity",
  },
  "desk.shop.paying": {
    zh: "付钱中…",
    en: "Paying…",
  },
  "desk.shop.buyCount": {
    zh: "买 {count} 个",
    en: "Buy {count}",
  },
  "desk.shop.buyOne": {
    zh: "买下",
    en: "Buy",
  },
  "desk.shop.oneOfThese": {
    zh: "随机开出其中一项",
    en: "One of these is picked at random",
  },
  "desk.shop.unboxing": {
    zh: "拆开中…",
    en: "Opening…",
  },
  "desk.shop.clickToOpen": {
    zh: "点一下拆开",
    en: "Click to open",
  },
  "desk.shop.gotOpened": {
    zh: "开出",
    en: "Opened",
  },
  "desk.shop.dragToTear": {
    zh: "拖到桌上撕",
    en: "Drag onto the desk to tear open",
  },
  "desk.shop.dragToTearNote": {
    zh: "拖到桌上撕，不拿就留在背包里",
    en: "Drag onto the desk to tear open, or leave it in your backpack",
  },
  "desk.shop.shardsInBackpack": {
    zh: "碎片已放进背包",
    en: "Shards went to your backpack",
  },
  // panels/shop/GachaRack.tsx
  "desk.shop.unknownCount": {
    zh: "未知",
    en: "unknown",
  },
  // panels/shop/MarketPanel.tsx
  "desk.shop.buyFailed": {
    zh: "购买失败",
    en: "Purchase failed",
  },
  "desk.shop.refreshing": {
    zh: " · 刷新中…",
    en: " · Refreshing…",
  },
  // panels/shop/ShopStall.tsx
  "desk.shop.bindToBuy": {
    zh: "绑定 osu! 账号后才能购买",
    en: "Link an osu! account to buy",
  },
  "desk.shop.stallNote": {
    zh: "买到的都是绑定的，不进市场",
    en: "Everything bought here is bound and can't go on the market",
  },
  "desk.shop.restockDaily": {
    zh: "每天 4:00",
    en: "daily at 4:00",
  },
  "desk.shop.restockWeekly": {
    zh: "每周一 4:00",
    en: "Mondays at 4:00",
  },
  "desk.shop.restockMonthly": {
    zh: "每月 1 日 4:00",
    en: "the 1st at 4:00",
  },
  "desk.shop.soldOutRestock": {
    zh: "{period}的买完了，{rule}补货",
    en: "{period}: sold out. Restocks {rule}",
  },

  // ───── 15. 通用控件（desk.ui.*）─────
} satisfies SectionDict
