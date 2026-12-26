import { faceFromDef, type CardDef } from "@/card/def"
import type { CardFaceData, CardSkillRef, Element as CardElement, Job, Rarity } from "@/card/types"
import type { EncounterSpec, EncounterSummary } from "@choke/shared/battle/content"

import type { ItemId, ItemStack } from "@choke/shared/items"
import type { MailAttachmentLine, MailView } from "@choke/shared/mail"
import type { LedgerKind, LedgerPage } from "@choke/shared/ledger"
import type {
  OsuDailyCheckResult,
  OsuDailyLeaderboard,
  OsuDailyView,
} from "@choke/shared/osu-daily"
import type { QuestsOverview } from "@choke/shared/quests"
import { resetDayKey } from "@choke/shared/reset"
import type { ResonanceRecord, ResonanceSummary, ResonanceSummaryMap } from "@choke/shared/resonance"
import type { SubJob } from "@choke/shared/sub-jobs"
import type { ModChipListingView, ModChipView } from "@choke/shared/mod-chips/view"
import type { ChipSnapshot } from "@choke/shared/mod-chips/rules"
import { translate } from "@/i18n/messages"
import { getLocale } from "@/i18n/locale"

export type ItemWallet = Partial<Record<ItemId, number>>
/** `/users/:id/cards` 和 `/users/:id/deck` 共用的卡行 */
export interface ApiUserCard {
  id: string
  cardType?: "pool" | "hero" | "mirror"
  name: string
  rarity: Rarity
  job: Job
  no: number
  total: number
  country: string | null
  globalRank: number | null
  pp: string | null
  profileUrl: string | null
  art: string | null
  banner: string | null
  skillRefs: CardSkillRef[]
  version: number
  userCardId: number
  uuid?: string
  level: number
  constellation: number
  exp: number
  foil?: boolean
  /** 闪卡的全息特效 id；非闪卡为 null */
  foilEffect?: string | null
  /** 实例发行序号；pulled 是该卡定义的累计发行数 */
  serial?: number
  pulled?: number
  /** 实例个体值，千分比 970–1030 */
  rollBp?: number
  /** 实例特质词条 id；旧卡为 null。不在卡面上展示 */
  trait?: string | null
  /** 子职业流派（属于本大职业下 14 选 1） */
  subJob?: SubJob | null
  /** 单卡已解锁的子职业列表 */
  unlockedSubJobs?: SubJob[]
  /** 本人认领的特质（覆盖抽卡特质）；卡面显示「本人认领」徽章 */
  traitVerified?: boolean
  /** 装备的芯片快照（槽位顺序）：卡面 MOD 标签和战力加成由它算出 */
  chips?: ChipSnapshot[]
  /** 本体吞噬共鸣各属性累计 bp */
  resonance?: ResonanceSummaryMap | null
  /** 正在市场挂单（卡牌列表接口返回，编队页据此禁用） */
  listed?: boolean
  /** 正在出征中（卡牌列表接口返回，编队页据此禁用） */
  locked?: boolean
  /** 玩家手动锁定保护（禁止分解/回收/吞噬/上架） */
  isProtected?: boolean
  /** 玩家收藏星标 */
  isFavorite?: boolean
  /** 获得时间 ISO 字符串 */
  obtainedAt?: string
  /** 开启重复折叠时，该堆叠包含的总张数 */
  stackCount?: number
}

export type CardSort = "recent" | "rarity" | "pp" | "level" | "name"
export type SortOrder = "asc" | "desc"

export interface CardPage<T = ApiUserCard> {
  rows: T[]
  total: number
  limit: number
  offset: number
}

export interface DeckSlot {
  slot: number
  card: ApiUserCard | null
}

export interface ApiDeck {
  name: string
  slots: DeckSlot[]
  updatedAt: string | null
}

function toCardDef(row: ApiCardDef): CardDef {
  return {
    id: row.id,
    osuId: null,
    name: row.name,
    rarity: row.rarity,
    job: row.job,
    no: row.no,
    total: row.total,
    country: row.country ?? undefined,
    globalRank: row.globalRank,
    pp: row.pp == null ? null : Number(row.pp),
    profileUrl: row.profileUrl ?? undefined,
    art: row.art ?? undefined,
    banner: row.banner ?? undefined,
    version: row.version ?? 1,
  }
}

export function toFace(row: ApiUserCard): CardFaceData {
  return faceFromDef(toCardDef(row), {
    level: row.level,
    constellation: row.constellation,
    subJob: row.subJob,
    foil: row.foil,
    foilEffect: row.foilEffect,
    rollBp: row.rollBp,
    trait: row.trait,
    traitVerified: row.traitVerified,
    chips: row.chips,
    resonance: row.resonance,
    serial: row.serial,
    pulled: row.pulled,
    skillRefs: row.skillRefs,
  })
}

/** 图鉴按基础数值显示；扁平页可以附上玩家的一个实际技能配置。 */
export function defToFace(row: ApiCardDef, preview?: OwnedCodexPreview | null): CardFaceData {
  return faceFromDef(toCardDef(row), preview ? {
    skillRefs: preview.skillRefs,
    serial: preview.serial || undefined,
    pulled: row.pulled,
  } : undefined)
}

const REQUEST_TIMEOUT_MS = 15_000

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  let res: Response
  try {
    res = await fetch(url, { credentials: "include", ...init, signal })
  } catch (err) {
    if (init?.signal?.aborted) throw err
    if (timeout.aborted) throw new ApiError(translate(getLocale(), "desk.session.timeout"), "timeout")
    throw new ApiError(translate(getLocale(), "desk.session.networkDown"), "network")
  }
  let data: { ok?: boolean; data?: unknown; error?: ErrorBody }
  try {
    data = await res.json()
  } catch {
    throw new ApiError(res.ok ? translate(getLocale(), "desk.session.badResponse") : translate(getLocale(), "desk.session.serviceDown", { status: res.status }), "bad_response")
  }
  if (!res.ok || !data.ok) {
    const body: ErrorBody = data.error ?? {}
    const { message, code, ...extra } = body
    throw new ApiError(message ?? translate(getLocale(), "desk.session.requestFailed"), code, extra)
  }
  return data.data as T
}

type ErrorBody = { message?: string; code?: string } & Record<string, unknown>

/** 带机器码的接口错误，调用方可以按 code 分支处理（例如 NO_PACK）。 */
export class ApiError extends Error {
  code?: string
  /** 服务端错误里 code、message 以外的字段：need、coins、cooldownSeconds、remaining、feature…… */
  extra: Record<string, unknown>

  constructor(message: string, code?: string, extra: Record<string, unknown> = {}) {
    super(message)
    this.name = "ApiError"
    this.code = code
    this.extra = extra
  }
}

/** 两套界面读取整本卡册时共用的每页上限及防止异常总数导致无限翻页的保护值。 */
export const CARD_PAGE_SIZE = 60
export const MAX_CARD_PAGES = 200

export function fetchUserCards(
  userId: string,
  params: {
    /** 可多选：逗号分隔（下同） */
    rarity?: string
    job?: Job | string
    /** 带这些属性技能的卡 */
    element?: CardElement | string
    /** 带这个技能的卡 */
    skill?: string
    minLevel?: number
    minPower?: number
    trait?: string
    isProtected?: boolean
    /** 只看收藏（星标）的卡 / 只看未收藏的卡 */
    isFavorite?: boolean
    inExpedition?: boolean
    cardType?: "pool" | "hero" | "mirror"
    foil?: boolean
    q?: string
    /** 国家 / 地区代码，可多选：逗号分隔 */
    country?: string
    sort?: CardSort | "bp"
    order?: SortOrder
    page?: number
    /** 一次读取的连续页数，默认 1，最多 4。返回的 limit 为本批容量。 */
    pages?: number
    limit?: number
    signal?: AbortSignal
    /** 只取这些 user_cards 实例 */
    ids?: number[]
    /** 只取这一类卡：公共卡 / 本体卡 / 镜像卡 */
    type?: "pool" | "hero" | "mirror"
    /** 按 cardId + foil 折叠重复卡 */
    groupDuplicates?: boolean
    /** 只看有重复的卡 */
    duplicatesOnly?: boolean
  } = {},
): Promise<CardPage> {
  const { rarity, job, element, skill, minLevel, minPower, trait, isProtected, isFavorite, inExpedition, cardType, foil, q, country, sort = "recent", order, page = 0, limit = 24, signal, ids, type, groupDuplicates, duplicatesOnly } = params
  const search = new URLSearchParams({
    sort,
    limit: String(limit),
    offset: String(page * limit),
  })
  if (params.pages != null) search.set("pages", String(params.pages))
  if (rarity) search.set("rarity", rarity)
  if (job) search.set("job", job)
  if (element) search.set("element", element)
  if (skill) search.set("skill", skill)
  if (minLevel != null && minLevel > 1) search.set("minLevel", String(minLevel))
  if (minPower != null && minPower > 0) search.set("minPower", String(minPower))
  if (trait) search.set("trait", trait)
  if (isProtected !== undefined) search.set("isProtected", String(isProtected))
  if (isFavorite !== undefined) search.set("isFavorite", String(isFavorite))
  if (inExpedition !== undefined) search.set("inExpedition", String(inExpedition))
  if (cardType) search.set("cardType", cardType)
  if (foil !== undefined) search.set("foil", String(foil))
  if (q) search.set("q", q)
  if (country) search.set("country", country)
  if (order) search.set("order", order)
  if (ids?.length) search.set("ids", ids.join(","))
  if (type) search.set("type", type)
  if (groupDuplicates) search.set("groupDuplicates", "1")
  if (duplicatesOnly) search.set("duplicatesOnly", "1")
  return request<CardPage>(`/api/users/${userId}/cards?${search.toString()}`, { signal })
}

export function fetchDeck(userId: string, signal?: AbortSignal): Promise<ApiDeck> {
  return request<ApiDeck>(`/api/users/${userId}/deck`, { signal })
}

export function saveDeck(
  userId: string,
  slots: (number | null)[],
  expectedSlots?: readonly (number | null)[],
): Promise<ApiDeck> {
  return request<ApiDeck>(`/api/users/${userId}/deck`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slots, expectedSlots }),
  })
}

export function fetchFuel(
  userId: string,
  userCardId: number,
  signal?: AbortSignal,
): Promise<{ rows: ApiUserCard[] }> {
  return request<{ rows: ApiUserCard[] }>(
    `/api/users/${userId}/cards/${userCardId}/fuel`,
    { signal },
  )
}

export function levelUpCard(
  userId: string,
  userCardId: number,
  options?: { count?: number; usePool?: boolean },
): Promise<{
  card: ApiUserCard
  spent: number
  coinsSpent: number
  levelsGained?: number
  coins: number
  expPool?: number
  items: ItemWallet
}> {
  return request(
    `/api/users/${userId}/cards/${userCardId}/level`,
    options
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(options),
        }
      : { method: "POST" },
  )
}

export function allocateExpPool(
  userId: string,
  userCardId: number,
  amount: number,
): Promise<{ card: ApiUserCard; spent: number; expPool: number }> {
  return request(`/api/users/${userId}/exp-pool/allocate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userCardId, amount }),
  })
}

export function feedCardShards(
  userId: string,
  userCardId: number,
  shardRarity: Rarity,
  count: number,
): Promise<{ card: ApiUserCard; items: Partial<Record<ItemId, number>>; expGained: number }> {
  return request(`/api/users/${userId}/cards/${userCardId}/feed-shards`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ shardRarity, count }),
  })
}

export function feedCardsToCard(
  userId: string,
  userCardId: number,
  fodderIds: number[],
): Promise<{
  card: ApiUserCard
  expGained: number
  essenceGained: number
  essence?: number
  consumedIds: number[]
}> {
  return request(`/api/users/${userId}/cards/${userCardId}/feed-cards`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fodderIds }),
  })
}

/** `/users/:id/cards/fodder-candidates` 的精简行：只有狗粮列表与筛选用到的字段 */
export interface ApiFodderCandidate {
  userCardId: number
  /** 图鉴卡 id */
  cardId: string
  no: number
  name: string
  art: string | null
  rarity: Rarity
  level: number
  exp: number
  /** 个体值，千分比 */
  rollBp: number
  foil: boolean
  isFavorite: boolean
  obtainedAt: string
  /** 按目标卡稀有度折算的喂卡经验；没传 targetCardId 时为 null */
  feedExp: number | null
  /** 这个图鉴卡除候选外没有别的底卡 */
  isLastCopy: boolean
}

export function fetchFodderCandidates(
  userId: string,
  targetCardId?: number,
  signal?: AbortSignal,
): Promise<{ rows: ApiFodderCandidate[]; total: number }> {
  const search = targetCardId != null ? `?targetCardId=${targetCardId}` : ""
  return request(`/api/users/${userId}/cards/fodder-candidates${search}`, { signal })
}

export interface AscendResult {
  card: ApiUserCard
  consumedUserCardId: number
  /** 以下只有本体卡吞噬镜像卡时才有 */
  constellation?: number
  resonance?: ResonanceRecord[]
  summary?: ResonanceSummary
  /** 这次新增的共鸣；属性或总槽位已满时为 null（只升命座） */
  addedResonance?: ResonanceRecord | null
  capped?: boolean
}
export function ascendCard(
  userId: string,
  userCardId: number,
  materialOrOpts?: number | { materialUserCardId?: number; useShards?: boolean },
): Promise<{
  card: ApiUserCard
  consumedUserCardId: number
  resonance?: ResonanceRecord[]
  summary?: ResonanceSummary
  addedResonance?: ResonanceRecord | null
  capped?: boolean
}> {
  const payload =
    typeof materialOrOpts === "number"
      ? { materialUserCardId: materialOrOpts }
      : materialOrOpts
  return request(
    `/api/users/${userId}/cards/${userCardId}/constellation`,
    {
      method: "POST",
      ...(payload !== undefined
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }
        : {}),
    },
  )
}

export interface ResonanceOverview {
  records: ResonanceRecord[]
  summary: ResonanceSummary
}

export function fetchResonance(userId: string, signal?: AbortSignal): Promise<ResonanceOverview> {
  return request<ResonanceOverview>(`/api/users/${userId}/resonance`, { signal })
}

export interface PackInventory {
  packs: Record<string, number>
  heroClaimed: boolean
  /** 序章通关后才能开神秘卡包 */
  prologueCleared?: boolean
}

export interface PackCatalogEntry {
  id: string
  cardType?: "pool" | "hero" | "mirror"
  name: string
  short: string
  color: string
  weights: Record<string, number>
  foilRate: number
  /** 活动包：库存为 0 时前端隐藏 */
  event?: boolean
}

export interface GameConfig {
  packs: PackCatalogEntry[]
  packSize: number
  deckSize: number
  starterPacks: { id: string; count: number; name: string }[]
  mirrorRate: number
}

let configPromise: Promise<GameConfig> | null = null

/** 规则配置是静态的；同一次会话里多处要用，缓存一份。 */
export function fetchGameConfig(): Promise<GameConfig> {
  if (!configPromise) {
    configPromise = request<GameConfig>("/api/config").catch((error) => {
      configPromise = null
      throw error
    })
  }
  return configPromise
}

export interface CardStats {
  total: number
  byRarity: Record<string, number>
}

let statsPromise: Promise<CardStats> | null = null

export function fetchCardStats(): Promise<CardStats> {
  if (!statsPromise) {
    statsPromise = request<CardStats>("/api/cards/stats").catch((error) => {
      statsPromise = null
      throw error
    })
  }
  return statsPromise
}

let encountersPromise: Promise<EncounterSummary[]> | null = null

/** 全部遭遇的摘要（选关、桌面战斗面板用）；内容是静态的，缓存一份 */
export function fetchEncounters(): Promise<EncounterSummary[]> {
  if (!encountersPromise) {
    encountersPromise = request<EncounterSummary[]>("/api/battle/encounters").catch((error) => {
      encountersPromise = null
      throw error
    })
  }
  return encountersPromise
}

const encounterCache = new Map<string, Promise<EncounterSpec>>()

/** 一场遭遇的完整数据（敌人、AI、支援、三星），开战直接交给引擎 */
export function fetchEncounter(id: string): Promise<EncounterSpec> {
  let promise = encounterCache.get(id)
  if (!promise) {
    promise = request<EncounterSpec>(`/api/battle/encounters/${encodeURIComponent(id)}`).catch((error) => {
      encounterCache.delete(id)
      throw error
    })
    encounterCache.set(id, promise)
  }
  return promise
}

export function fetchPackInventory(userId: string, signal?: AbortSignal): Promise<PackInventory> {
  return request<PackInventory>(`/api/users/${userId}/packs`, { signal })
}

export function openMysteryPack(
  userId: string,
  prefs: { job: string; style: string; mode: string; trait?: string },
): Promise<{ hero: ApiUserCard | null; packs: Record<string, number> }> {
  return request<{ hero: ApiUserCard | null; packs: Record<string, number> }>(
    `/api/users/${userId}/packs/mystery/open`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(prefs),
    },
  )
}

export interface AccountMe {
  id: string
  publicId: number | null
  username: string
  osuId: number | null
  email?: string | null
  /** 游客：既没有 osu! 也没有邮箱 */
  isGuest?: boolean
  /** osu：绑定了 osu!（可能同时有邮箱）；email：只有邮箱；guest：游客。旧后端没有 */
  kind?: AccountKind
  hasEmail?: boolean
  /** 只决定要不要显示后台入口；真正的权限在服务端 */
  isAdmin?: boolean
  isSuperAdmin?: boolean
  avatarUrl: string | null
  profileUrl: string | null
  onboarded: boolean
  /** 服务端是否已记录「扔不掉的邀请函」（隐藏成就 ach-hidden-2） */
  inviteTossed?: boolean
  essence: number
  /** 远征累计的自由经验池；旧后端没有这个字段 */
  expPool?: number
  /** 碎片等；旧后端没有这个字段 */
  items?: ItemWallet
  coins: number
  hero: ApiUserCard | null
}

export function emailRegister(
  email: string,
  password: string,
  code: string,
  username?: string,
): Promise<{ id: string; username: string; email: string; onboarded: boolean }> {
  return request("/auth/email/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, code, username }),
  })
}

export type EmailCodePurpose = "register" | "bind" | "reset"

export function sendEmailCode(email: string, purpose: EmailCodePurpose): Promise<null> {
  return request("/auth/email/code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, purpose }),
  })
}

export function emailResetPassword(
  email: string,
  password: string,
  code: string,
): Promise<{ id: string; username: string; email: string; onboarded: boolean }> {
  return request("/auth/email/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, code }),
  })
}

export function emailLogin(
  email: string,
  password: string,
): Promise<{ id: string; username: string; email: string; onboarded: boolean }> {
  return request("/auth/email/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  })
}

export function fetchMe(signal?: AbortSignal): Promise<AccountMe> {
  return request<AccountMe>("/auth/me", { signal })
}

/** 创建游客账号并写登录态；成功后由调用方跳回桌面 */
export function createGuest(): Promise<{ id: string }> {
  return request("/auth/guest", { method: "POST" })
}

/* ============================ 账号绑定 ============================ */

export type AccountKind = "guest" | "email" | "osu"

/** 二选一界面里一边账号的对比数据 */
export interface BindAccountSummary {
  id: string
  username: string
  kind: AccountKind
  level: number
  tutorialDone: boolean
  coins: number
  cardCount: number
  bestRarity: string | null
  lastSeenAt: string
  createdAt: string
}

export interface PendingBind {
  /** 这次待确认的尝试 ID：确认、取消时原样带回；被新的授权顶掉会返回 bind_attempt_stale */
  attemptId: string
  osuId: number
  osuUsername: string
  /** 毫秒时间戳，过了要重新点绑定 */
  expiresAt: number
  /** 现在登录的账号 */
  current: BindAccountSummary
  /** 已经占着这个 osu! 号的账号 */
  osu: BindAccountSummary
}

export function fetchPendingBind(signal?: AbortSignal): Promise<{ pending: PendingBind | null }> {
  return request("/auth/bind/pending", { signal })
}

export function resolveBind(
  attemptId: string,
  choice: "keep-current" | "keep-osu",
): Promise<{ userId: string; sealedUserId: string; kept: "current" | "osu" }> {
  return request("/auth/bind/resolve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ attemptId, choice, confirm: true }),
  })
}

export function cancelBind(attemptId: string): Promise<null> {
  return request("/auth/bind/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ attemptId }),
  })
}

/** 给没有邮箱的账号补邮箱和密码 */
export function bindEmail(email: string, password: string, code: string): Promise<{ email: string }> {
  return request("/auth/email/bind", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, code }),
  })
}

export function enhanceCard(
  userId: string,
  userCardId: number,
  action: "foil" | "reroll",
): Promise<{
  card: ApiUserCard
  cost: number
  essence: number
  action: "foil" | "reroll"
}> {
  return request(`/api/users/${userId}/cards/${userCardId}/enhance`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  })
}

export interface ModChipsPayload {
  material: number
  chips: ModChipView[]
}

export function fetchModChips(userId: string, signal?: AbortSignal): Promise<ModChipsPayload> {
  return request(`/api/users/${userId}/mod-chips`, { signal })
}

export function upgradeModChip(userId: string, chipId: number): Promise<ModChipView> {
  return request(`/api/users/${userId}/mod-chips/${chipId}/upgrade`, { method: "POST" })
}

export function dismantleModChip(userId: string, chipId: number): Promise<{ id: number; material: number }> {
  return request(`/api/users/${userId}/mod-chips/${chipId}/dismantle`, { method: "POST" })
}

/** 一次写满 3 个槽位；null 表示空槽 */
export function setModSlots(
  userId: string,
  userCardId: number,
  slots: (number | null)[],
): Promise<{ userCardId: number; mods: string[] }> {
  return request(`/api/users/${userId}/user-cards/${userCardId}/mod-slots`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slots }),
  })
}

export function listModChip(userId: string, chipId: number, price: number): Promise<{ id: number }> {
  return request(`/api/users/${userId}/mod-chips/${chipId}/list`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ price }),
  })
}

export function unlistModChip(userId: string, listingId: number): Promise<{ id: number }> {
  return request(`/api/users/${userId}/mod-chips/listings/${listingId}`, { method: "DELETE" })
}

export function fetchModChipListings(signal?: AbortSignal): Promise<ModChipListingView[]> {
  return request(`/api/mod-chips/listings`, { signal })
}

export function buyModChipListing(userId: string, listingId: number): Promise<{ id: number; chipId: number }> {
  return request(`/api/users/${userId}/mod-chips/listings/${listingId}/buy`, { method: "POST" })
}

export interface MarketListing {
  id: number
  price: number
  sellerId: string
  sellerName: string
  sellerPublicId: number | null
  expiresAt: string
  card: ApiUserCard
}

export interface OwnMarketListing {
  id: number
  price: number
  deposit: number
  expiresAt: string
  card: ApiUserCard
}

export type MarketSort = "new" | "asc" | "desc"
export type MarketCardType = "pool" | "mirror"

export function fetchMarketPage({ q, rarity, type, sort, limit, offset, signal }: {
  q: string
  rarity: Rarity | ""
  type: MarketCardType | ""
  sort: MarketSort
  limit: number
  offset: number
  signal?: AbortSignal
}): Promise<CardPage<MarketListing>> {
  const query = new URLSearchParams({ sort, limit: String(limit), offset: String(offset) })
  if (q) query.set("q", q)
  if (rarity) query.set("rarity", rarity)
  if (type) query.set("type", type)
  return request(`/api/market/listings/page?${query}`, { signal })
}

export interface MarketPriceBand {
  avgPrice: number
  minPrice: number
  maxPrice: number
  sampleCount: number
}

export interface MarketRarityBand {
  avgPrice: number
  minPrice: number
  maxPrice: number
  medianPrice: number
  sampleCount: number
}

export interface MarketSaleEntry {
  id: number
  cardId: string
  cardName?: string
  rarity?: Rarity
  price: number
  createdAt?: string
}

export interface MarketHistory {
  priceBand: MarketPriceBand | null
  sales: MarketSaleEntry[]
  rarityBand?: MarketRarityBand | null
  raritySales?: MarketSaleEntry[]
}

export function fetchMarketHistory(
  cardId: string,
  signal?: AbortSignal,
  rarity?: Rarity,
): Promise<MarketHistory> {
  const params = new URLSearchParams({ cardId })
  if (rarity) params.set("rarity", rarity)
  return request(`/api/market/history?${params}`, { signal })
}

export function fetchOwnListings(
  userId: string,
  signal?: AbortSignal,
): Promise<OwnMarketListing[]> {
  return request<OwnMarketListing[]>(`/api/users/${userId}/market/listings`, { signal })
}

export function listMarketCard(
  userId: string,
  userCardId: number,
  price: number,
): Promise<{ id: number; price: number; coins: number; listTax: number; deposit: number; card: ApiUserCard }> {
  return request(`/api/users/${userId}/market/list`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userCardId, price }),
  })
}

export function unlistMarketCard(
  userId: string,
  listingId: number,
): Promise<{ id: number; depositRefunded: number; coins?: number }> {
  return request(`/api/users/${userId}/market/listings/${listingId}`, {
    method: "DELETE",
  })
}

export function buyMarketListing(
  userId: string,
  listingId: number,
): Promise<{ card: ApiUserCard; price: number; coins: number }> {
  return request(`/api/users/${userId}/market/buy/${listingId}`, {
    method: "POST",
  })
}

/* ---------- 求购单 ---------- */

/** 求购单上的卡只有定义、没有实例（买家要的是「这张卡」，不限哪一份） */
export type MarketBidCard = Omit<
  ApiUserCard,
  | "userCardId"
  | "uuid"
  | "level"
  | "constellation"
  | "exp"
  | "skillRefs"
  | "serial"
  | "rollBp"
  | "trait"
  | "traitVerified"
  | "chips"
  | "foil"
  | "foilEffect"
>

export interface MarketBid {
  id: number
  price: number
  buyerId: string
  buyerName: string
  buyerPublicId: number | null
  expiresAt: string
  card: MarketBidCard
}

export interface MarketBidTop {
  id: number
  price: number
  buyerId: string
  buyerName: string
  expiresAt: string
}

export interface MarketBidSummary {
  /** 同一张卡的求购：条数、最高价、最高的前几条 */
  card: { count: number; highest: number | null; bids: MarketBidTop[] }
  /** 同品质所有卡的求购行情 */
  rarity: { count: number; highest: number | null; average: number | null }
}

/** 求购单没有具体实例：卡面按 1 级、无技能的定义卡画 */
export function bidCardFace(card: MarketBidCard): CardFaceData {
  return toFace({ ...card, userCardId: 0, level: 1, constellation: 0, exp: 0, skillRefs: [] })
}

export function fetchMarketBidPage({ q, rarity, type, sort, limit, offset, signal }: {
  q: string
  rarity: Rarity | ""
  type: MarketCardType | ""
  sort: MarketSort
  limit: number
  offset: number
  signal?: AbortSignal
}): Promise<CardPage<MarketBid>> {
  const query = new URLSearchParams({ sort, limit: String(limit), offset: String(offset) })
  if (q) query.set("q", q)
  if (rarity) query.set("rarity", rarity)
  if (type) query.set("type", type)
  return request(`/api/market/bids/page?${query}`, { signal })
}

export function fetchMarketBidSummary(cardId: string, signal?: AbortSignal): Promise<MarketBidSummary> {
  return request(`/api/market/bids/summary?${new URLSearchParams({ cardId })}`, { signal })
}

export function fetchOwnBids(userId: string, signal?: AbortSignal): Promise<MarketBid[]> {
  return request(`/api/users/${userId}/market/bids`, { signal })
}

/** 我手里能立刻卖给这张卡求购单的实例（排除锁定、卡组、出征、已挂单的） */
export function fetchSellableCopies(
  userId: string,
  cardId: string,
  signal?: AbortSignal,
): Promise<{ owned: number; eligible: ApiUserCard[] }> {
  return request(`/api/users/${userId}/market/sellable?${new URLSearchParams({ cardId })}`, { signal })
}

export function placeMarketBid(
  userId: string,
  cardId: string,
  price: number,
): Promise<{ id: number; cardId: string; price: number; coins: number; expiresAt: string }> {
  return request(`/api/users/${userId}/market/bids`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cardId, price }),
  })
}

export function cancelMarketBid(
  userId: string,
  bidId: number,
): Promise<{ id: number; refunded: number; coins?: number }> {
  return request(`/api/users/${userId}/market/bids/${bidId}`, { method: "DELETE" })
}

export function fillMarketBid(
  userId: string,
  bidId: number,
  userCardId: number,
): Promise<{ price: number; tradeTax: number; proceeds: number; coins?: number; cardName: string }> {
  return request(`/api/users/${userId}/market/bids/${bidId}/fill`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userCardId }),
  })
}

/* ---------- 私下定向交易 ---------- */

export type PrivateTradeStatus = "pending" | "completed" | "rejected" | "cancelled" | "expired"

/** 交易里的一张卡：带底价（私下交易按它防倾销） */
export type PrivateTradeCard = ApiUserCard & { floor: number }

export interface PrivateTrade {
  id: number
  /** initiator = 我发起的，recipient = 别人发给我的 */
  role: "initiator" | "recipient"
  status: PrivateTradeStatus
  counterpart: { publicId: number; username: string }
  /** 我给出的卡 */
  give: PrivateTradeCard[]
  /** 我收到的卡 */
  receive: PrivateTradeCard[]
  /** 正数 = 我收到的金币，负数 = 我付出的金币 */
  coins: number
  /** 我收到金币时要被扣的成交税 */
  tradeTax: number
  note: string
  createdAt: string
  expiresAt: string
  resolvedAt: string | null
}

export interface PrivateTradeBoard {
  incoming: PrivateTrade[]
  outgoing: PrivateTrade[]
  history: PrivateTrade[]
}

export interface PrivateTradeOwner {
  publicId: number
  username: string
  isSelf: boolean
}

export function fetchPrivateTrades(userId: string, signal?: AbortSignal): Promise<PrivateTradeBoard> {
  return request(`/api/users/${userId}/private-trades`, { signal })
}

/** 小红点：别人发给我、还没处理的请求数 */
export function fetchPrivateTradeSummary(userId: string, signal?: AbortSignal): Promise<{ incoming: number }> {
  return request(`/api/users/${userId}/private-trades/summary`, { signal })
}

/** 挑卡：不带 publicId 是自己能拿出来的卡，带了是对方能被点名的卡 */
export function fetchPrivateTradeCards(
  userId: string,
  params: { publicId?: number; q?: string; rarity?: Rarity | ""; limit: number; offset: number; signal?: AbortSignal },
): Promise<{ owner: PrivateTradeOwner; rows: PrivateTradeCard[]; total: number; limit: number; offset: number }> {
  const query = new URLSearchParams({ limit: String(params.limit), offset: String(params.offset) })
  if (params.publicId !== undefined) query.set("publicId", String(params.publicId))
  if (params.q) query.set("q", params.q)
  if (params.rarity) query.set("rarity", params.rarity)
  return request(`/api/users/${userId}/private-trades/cards?${query}`, { signal: params.signal })
}

export function createPrivateTrade(
  userId: string,
  body: { recipientPublicId: number; giveCardIds: number[]; wantCardIds: number[]; coins: number; note?: string },
): Promise<{ trade: PrivateTrade; coins: number; fee: number; escrow: number }> {
  return request(`/api/users/${userId}/private-trades`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

export function acceptPrivateTrade(
  userId: string,
  tradeId: number,
): Promise<{ trade: PrivateTrade; tradeTax: number; coins: number }> {
  return request(`/api/users/${userId}/private-trades/${tradeId}/accept`, { method: "POST" })
}

export function rejectPrivateTrade(userId: string, tradeId: number): Promise<{ trade: PrivateTrade; coins?: number }> {
  return request(`/api/users/${userId}/private-trades/${tradeId}/reject`, { method: "POST" })
}

export function cancelPrivateTrade(userId: string, tradeId: number): Promise<{ trade: PrivateTrade; coins?: number }> {
  return request(`/api/users/${userId}/private-trades/${tradeId}`, { method: "DELETE" })
}

/* ============================ 认证 ============================ */

export function logout(): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>("/auth/logout", { method: "POST" })
}

export function onboard(): Promise<{ onboarded: boolean }> {
  return request<{ onboarded: boolean }>("/auth/onboard", { method: "POST" })
}

export function claimTutorialPack(): Promise<{ granted: boolean; packs: Record<string, number> }> {
  return request("/auth/tutorial-pack", { method: "POST" })
}

/* ============================ 卡包 ============================ */

export interface OpenPackCard {
  cardId: string
  subJob?: SubJob
  rarity?: Rarity
  userCardId: number
  uuid?: string
  foil: boolean
  foilEffect?: string | null
  serial: number
  pulled: number
  rollBp?: number
  /** 这张卡掷出的技能；技能挂在卡实例上 */
  skillRefs: CardSkillRef[]
  /** 卡定义，开包接口顺带返回 */
  card?: ApiCardDef
}

export interface OpenPackResult {
  results: OpenPackCard[]
  /** 额外第 6 张镜像卡 */
  bonus?: OpenPackCard | null
  packs?: Record<string, number>
}

export function takePack(
  userId: string,
  pool: string,
): Promise<{ token: string; packs: Record<string, number> }> {
  return request(`/api/users/${userId}/packs/${pool}/take`, { method: "POST" })
}

export function returnPack(
  userId: string,
  token: string,
): Promise<{ pool: string; packs: Record<string, number> }> {
  return request(`/api/users/${userId}/packs/return`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  })
}

export function openPack(
  pool: string,
  count: number,
  token?: string,
): Promise<OpenPackResult> {
  return request<OpenPackResult>(`/api/packs/${pool}/open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ count, token }),
  })
}

/** 桌面与扁平开包页共用的连开包数。 */
export const MULTI_OPEN = 5

export interface OpenPackBatchResult {
  opens: OpenPackResult[]
  packs: Record<string, number>
}

/** 连开多包：服务端一个事务里整批结算，任何一包失败都不会扣包 */
export function openPackBatch(
  pool: string,
  count: number,
): Promise<OpenPackBatchResult> {
  return request<OpenPackBatchResult>(`/api/packs/${pool}/open-batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ count }),
  })
}

/* ============================ 卡牌详情 / 图鉴 ============================ */

export interface OwnedCodexPreview {
  skillRefs: CardSkillRef[]
  serial: number
}

export interface ApiCardDef {
  id: string
  cardType?: "pool" | "hero" | "mirror"
  name: string
  rarity: Rarity
  job: Job
  no: number
  total: number
  country: string | null
  globalRank: number | null
  pp: string | null
  profileUrl: string | null
  art: string | null
  banner: string | null
  version: number
  pulled?: number
  owned?: boolean
  ownedPreview?: OwnedCodexPreview | null
}

export function fetchCardDetail(id: string, signal?: AbortSignal): Promise<ApiCardDef> {
  return request<ApiCardDef>(`/api/cards/${encodeURIComponent(id)}`, { signal })
}

export function fetchCardCountries(
  signal?: AbortSignal,
): Promise<{ code: string; total: number }[]> {
  return request(`/api/cards/countries`, { signal })
}

export interface CodexStats {
  total: number
  owned: number
  byRarity: Record<string, { total: number; owned: number }>
  countries: { code: string; total: number; owned: number }[]
}

export function fetchUserCodexStats(userId: string, signal?: AbortSignal): Promise<CodexStats> {
  return request(`/api/users/${userId}/codex/stats`, { signal })
}

export function fetchCodexPage(
  params: {
    userId?: string | null
    rarity?: string
    q?: string
    country?: string
    sort?: string
    owned?: string
    limit?: number
    offset?: number
    signal?: AbortSignal
  } = {},
): Promise<CardPage<ApiCardDef> & { ownedTotal?: number }> {
  const { userId, rarity, q, country, sort = "rarity", owned, limit = 24, offset = 0, signal } = params
  const search = new URLSearchParams({ sort, limit: String(limit), offset: String(offset) })
  if (rarity) search.set("rarity", rarity)
  if (q) search.set("q", q)
  if (country) search.set("country", country)
  if (userId && owned) search.set("owned", owned)
  const url = userId
    ? `/api/users/${userId}/codex?${search.toString()}`
    : `/api/cards?${search.toString()}`
  return request<CardPage<ApiCardDef> & { ownedTotal?: number }>(url, { signal })
}

/* ============================ 教程进度 ============================ */

export interface ServerProgress {
  level: number
  exp: number
  tutorialStep: string
  tutorialDone: boolean
  linkedAccount?: boolean
  /** 序章有通关记录；教程的序章步骤靠它自动推进 */
  prologueCleared?: boolean
  updatedAt: number
  /** 进度版本号：教程、等级经验、绑定状态每变一次加 1 */
  version: number
}

export function fetchProgress(userId: string, signal?: AbortSignal): Promise<ServerProgress | null> {
  return request<ServerProgress | null>(`/api/users/${userId}/progress`, { signal })
}

/** 请求把教程从 from 推进一步；下一步和经验由服务端决定。进度已变化时抛 step_mismatch */
export function advanceTutorialStep(
  userId: string,
  from: string,
): Promise<ServerProgress & { gained: number }> {
  return request(`/api/users/${userId}/tutorial/advance`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from }),
  })
}

export function skipTutorialRemote(userId: string): Promise<ServerProgress> {
  return request(`/api/users/${userId}/tutorial/skip`, { method: "POST" })
}


/* ============================ 签到 / 任务 ============================ */

export function fetchQuests(userId: string, signal?: AbortSignal): Promise<QuestsOverview> {
  return request<QuestsOverview>(`/api/users/${userId}/quests`, { signal })
}

export function signIn(userId: string): Promise<{ day: number; rewards: MailAttachmentLine[] }> {
  return request(`/api/users/${userId}/sign-in`, { method: "POST" })
}

/** 邀请函被扔出桌子：记隐藏成就；这次刚解锁时返回成就名 */
export function reportInviteToss(userId: string): Promise<{ achievement?: string }> {
  return request(`/api/users/${userId}/quests/invite-toss`, { method: "POST" })
}

export function claimAllQuests(
  userId: string,
): Promise<{ claimed: string[]; rewards: MailAttachmentLine[] }> {
  return request(`/api/users/${userId}/quests/claim-all`, { method: "POST" })
}

/** 领一条完成了的任务 */
export function claimQuest(
  userId: string,
  questId: string,
): Promise<{ questId: string; rewards: MailAttachmentLine[] }> {
  return request(`/api/users/${userId}/quests/${encodeURIComponent(questId)}/claim`, { method: "POST" })
}

// 大厅背景和今日任务同时加载时共享读取，不缓存结果。带取消信号的请求保持独立。
const dailyReads = new Map<string, { day: string; read: Promise<OsuDailyView> }>()

/** 今天的推荐谱面和通过状态 */
export function fetchOsuDaily(userId: string, signal?: AbortSignal): Promise<OsuDailyView> {
  const path = `/api/users/${userId}/osu-daily`
  if (signal) return request<OsuDailyView>(path, { signal })
  const day = resetDayKey(Date.now())
  const pending = dailyReads.get(userId)
  if (pending?.day === day) return pending.read
  const read = request<OsuDailyView>(path).finally(() => {
    if (dailyReads.get(userId)?.read === read) dailyReads.delete(userId)
  })
  dailyReads.set(userId, { day, read })
  return read
}

/** 去 osu! 查今天有没有打过推荐谱面；有冷却，太快会报 cooldown（extra.cooldownSeconds） */
export function checkOsuDaily(userId: string): Promise<OsuDailyCheckResult> {
  dailyReads.delete(userId)
  return request<OsuDailyCheckResult>(`/api/users/${userId}/osu-daily/check`, { method: "POST" })
    .finally(() => dailyReads.delete(userId))
}

/** 某天的推歌排行榜：前 50 名和自己；day 传 null 就是今天 */
export function fetchOsuDailyLeaderboard(
  userId: string,
  day: string | null,
  signal?: AbortSignal,
): Promise<OsuDailyLeaderboard> {
  const query = day === null ? "" : `?day=${encodeURIComponent(day)}`
  return request<OsuDailyLeaderboard>(`/api/users/${userId}/osu-daily/leaderboard${query}`, { signal })
}

export function dismantleCard(
  userId: string,
  userCardId: number,
): Promise<{
  removedUserCardId: number
  itemsGained: ItemStack[]
  essenceGained: number
  coinsGained: number
  expGained: number
  items: ItemWallet
  essence: number
  coins: number
  expPool: number
}> {
  return request(`/api/users/${userId}/cards/${userCardId}/dismantle`, {
    method: "POST",
  })
}

export function dismantleCardsBatch(
  userId: string,
  userCardIds: number[],
): Promise<{
  removedUserCardIds: number[]
  skipped?: { userCardId: number; reason: string }[]
  itemsGained: ItemStack[]
  essenceGained: number
  coinsGained: number
  expGained: number
  items: ItemWallet
  essence: number
  coins: number
  expPool: number
}> {
  return request(`/api/users/${userId}/cards/dismantle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userCardIds }),
  })
}

export function markUserCards(
  userId: string,
  userCardIds: number[],
  marks: { isProtected?: boolean; isFavorite?: boolean },
): Promise<{
  updatedIds: number[]
  isProtected?: boolean
  isFavorite?: boolean
}> {
  return request(`/api/users/${userId}/cards/marks`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userCardIds, ...marks }),
  })
}

export interface RecycleQuota {
  dailyLimit: number
  usedToday: number
  remaining: number
}

export interface RecycleResult extends RecycleQuota {
  recycledCount: number
  skipped?: { userCardId: number; reason: string }[]
  coinsGained: number
  expGained: number
  coins: number
  expPool: number
}

export function fetchRecycleQuota(userId: string, signal?: AbortSignal): Promise<RecycleQuota> {
  return request<RecycleQuota>(`/api/users/${userId}/cards/recycle`, { signal })
}

/** 把卡卖给 NPC 换金币；每天有张数上限，本体卡不收 */
export function recycleCardsBatch(userId: string, userCardIds: number[]): Promise<RecycleResult> {
  return request<RecycleResult>(`/api/users/${userId}/cards/recycle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userCardIds }),
  })
}

export const recycleCards = recycleCardsBatch

export interface SkillRerollCandidate {
  id: string
  cardType?: "pool" | "hero" | "mirror"
  name: string
  element: CardElement
  ap: number
  passive?: boolean
  desc: string
}

export interface SkillRerollInfo {
  userCardId: number
  skillRerollCount: number
  pityInterval: number
  remainingUntilSelect: number
  selectReady: boolean
  cost: {
    coins: number
    shards: number
    shardItemId: ItemId
  }
  candidates: SkillRerollCandidate[]
}

export interface SkillRerollResult {
  card: ApiUserCard
  slot: number
  mode: "random" | "select"
  previousSkillId: string
  newSkillId: string
  skillRerollCount: number
  pityInterval: number
  selectReady: boolean
  coinsSpent: number
  shardsSpent: number
  shardItemId: ItemId
  coins: number
  items: ItemWallet
}

export function fetchSkillRerollInfo(
  userId: string,
  userCardId: number,
  signal?: AbortSignal,
): Promise<SkillRerollInfo> {
  return request<SkillRerollInfo>(`/api/users/${userId}/cards/${userCardId}/reroll-skill`, { signal })
}

export function rerollCardSkill(
  userId: string,
  userCardId: number,
  input: { slot: number; skillId?: string },
): Promise<SkillRerollResult> {
  return request<SkillRerollResult>(`/api/users/${userId}/cards/${userCardId}/reroll-skill`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
}

export interface MailBoxData {
  mails: MailView[]
  summary: MailSummary
  pinLimit: number
}

export interface MailSummary {
  unread: number
  claimable: number
  pinned: number
}

export function fetchMails(userId: string, signal?: AbortSignal): Promise<MailBoxData> {
  return request<MailBoxData>(`/api/users/${userId}/mails`, { signal })
}

export function fetchMailSummary(userId: string, signal?: AbortSignal): Promise<MailSummary> {
  return request<MailSummary>(`/api/users/${userId}/mails/summary`, { signal })
}

export function readMail(userId: string, mailId: number): Promise<unknown> {
  return request(`/api/users/${userId}/mails/${mailId}/read`, { method: "POST" })
}

export function claimMail(userId: string, mailId: number): Promise<unknown> {
  return request(`/api/users/${userId}/mails/${mailId}/claim`, { method: "POST" })
}

export function claimAllMails(userId: string): Promise<{ claimed: number; failed?: { id: number; reason: string }[] }> {
  return request(`/api/users/${userId}/mails/claim-all`, { method: "POST" })
}

export function pinMail(userId: string, mailId: number, pinned: boolean): Promise<unknown> {
  return request(`/api/users/${userId}/mails/${mailId}/pin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pinned }),
  })
}

export function deleteMail(userId: string, mailId: number): Promise<unknown> {
  return request(`/api/users/${userId}/mails/${mailId}`, { method: "DELETE" })
}

export function fetchLedger(
  userId: string,
  options: { kind?: LedgerKind; before?: number; signal?: AbortSignal } = {},
): Promise<LedgerPage> {
  const query = new URLSearchParams()
  if (options.kind) query.set("kind", options.kind)
  if (options.before) query.set("before", String(options.before))
  const suffix = query.size > 0 ? `?${query}` : ""
  return request<LedgerPage>(`/api/users/${userId}/ledger${suffix}`, { signal: options.signal })
}

/* ============================ 商店 ============================ */

export type ShopSection = "supply" | "gamble" | "pity"

export interface ShopCost {
  coins?: number
  essence?: number
  items?: ItemStack[]
}

export interface ShopRewardPayload {
  items?: ItemStack[]
  packs?: { pool: string; count: number }[]
  expPool?: number
  essence?: number
}

export type ShopReward =
  | ({ kind: "fixed" } & ShopRewardPayload)
  | { kind: "gamble"; pool: ({ weight: number } & ShopRewardPayload)[] }

export interface ShopItemView {
  id: string
  name: string
  summary: string
  section: ShopSection
  period: "daily" | "weekly" | "monthly"
  limit: number
  /** 这个周期里已经买了几次 */
  used: number
  remaining: number
  /** 限购下一次重置的时间戳（毫秒） */
  nextResetAt: number
  cost: ShopCost
  reward: ShopReward
}

export function fetchShop(userId: string, signal?: AbortSignal): Promise<{ items: ShopItemView[] }> {
  return request<{ items: ShopItemView[] }>(`/api/users/${userId}/shop`, { signal })
}

export interface ShopBuyResult {
  itemId: string
  count: number
  used: number
  remaining: number
  coins: number
  essence?: number
  expPool?: number
  items: ItemWallet
  /** 这次实际拿到的东西；盲盒开出什么看这里 */
  granted: {
    items: ItemStack[]
    packs: { pool: string; count: number }[]
    expPool?: number
    essence?: number
  }
}

export function buyShopItem(userId: string, itemId: string, count = 1): Promise<ShopBuyResult> {
  return request<ShopBuyResult>(`/api/users/${userId}/shop/buy`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemId, count }),
  })
}

export interface CardCirculationStats {
  pulledTotal: number
  activeTotal: number
  activeHolders: number
  everPulledUsers: number
  ownerTorn: {
    total: number
    dismantled: number
    recycled: number
    fused: number
  } | null
}

export interface CardHistoryEntry {
  id: number
  kind: string
  delta: number
  source: string
  actorName: string | null
  actorPublicId: number | null
  createdAt: string
}

export interface PublicCardDetail {
  card: ApiUserCard & { skillRerollCount?: number }
  isOwner: boolean
  owner: {
    username: string
    publicId: number
    userId?: string
  }
  listing: {
    id: number
    price: number
    createdAt: string
  } | null
  deckSlot: number | null
  resonance: (Omit<ResonanceOverview, "records"> & {
    records: (ResonanceOverview["records"][number] & { sourceCardName?: string })[]
  }) | null
  circulation: CardCirculationStats
  history: CardHistoryEntry[]
}

export function fetchCardByUuid(uuid: string, signal?: AbortSignal): Promise<PublicCardDetail> {
  return request<PublicCardDetail>(`/api/cards/by-uuid/${encodeURIComponent(uuid)}`, { signal })
}

export function unlockCardSubJob(
  userId: string,
  userCardId: number,
  subJob: SubJob,
): Promise<{ userCardId: number; subJob: SubJob; unlockedSubJobs: SubJob[]; coins: number; cost: number }> {
  return request(`/api/users/${userId}/cards/${userCardId}/sub-job/unlock`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subJob }),
  })
}

export function switchCardSubJob(
  userId: string,
  userCardId: number,
  subJob: SubJob,
): Promise<{ userCardId: number; subJob: SubJob; unlockedSubJobs: SubJob[]; achievement?: string }> {
  return request(`/api/users/${userId}/cards/${userCardId}/sub-job`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subJob }),
  })
}
