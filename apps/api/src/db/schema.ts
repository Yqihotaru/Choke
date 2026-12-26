import { sql } from "drizzle-orm"
import {
  bigint,
  bigserial,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import type { OsuDailyMod, OsuDailyScore } from "@choke/shared/osu-daily"
import type { MailAttachment, MailAudience } from "@choke/shared/mail"
import type { ChatCardSnapshot, ReportEvidenceLine } from "@choke/shared/chat"
import type { BattleAction } from "@choke/shared/battle/actions"
import type { EncounterSpec } from "@choke/shared/battle/content"
import type { ExpeditionAllocation } from "@choke/shared/expedition-points"
import type { MapDef, Reward } from "@choke/shared/expedition/content"
import type {
  BattleStatus,
  ExpeditionEnd,
  ExpeditionPoolCard,
  ExpeditionSettlement,
  ExpeditionStatus,
} from "@choke/shared/expedition/view"
import type { SubJob } from "@choke/shared/sub-jobs"
import type { CardSkillRef } from "@choke/shared/types"

export const cards = pgTable(
  "cards",
  {
    id: text("id").primaryKey(),
    osuId: bigint("osu_id", { mode: "number" }).unique(),
    name: text("name").notNull(),
    rarity: text("rarity").notNull(),
    job: text("job").notNull(),
    no: integer("no").notNull(),
    total: integer("total").notNull(),
    country: text("country"),
    globalRank: integer("global_rank"),
    pp: numeric("pp"),
    profileUrl: text("profile_url"),
    art: text("art"),
    banner: text("banner"),
    /** pool / hero / mirror；公共卡池只抽 pool */
    cardType: text("card_type").notNull().default("pool"),
    /** 镜像卡对应的 osu! 账号；公共卡与本体卡为 null */
    originOsuId: bigint("origin_osu_id", { mode: "number" }),
    /** 已废弃：旧版本体卡个人加成，恒为 0；列保留只为兼容旧库 */
    heroBonus: integer("hero_bonus").notNull().default(0),
    /** 后台隐藏的玩家卡：资料已换成占位，不再掉落、不进公共卡池 */
    hidden: boolean("hidden").notNull().default(false),
    version: integer("version").notNull().default(1),
    /** 累计发行数；每发一张 +1，给新实例当序号，不随熔卡减少 */
    pulled: integer("pulled").notNull().default(0),
    /** 本人问卷认领的特质：有值时覆盖所有持卡实例上掷出的特质；null 表示未认领 */
    verifiedTraitId: text("verified_trait_id"),
    /** 上次认领或改认领的时间，用于 30 天冷却 */
    verifiedTraitUpdatedAt: timestamp("verified_trait_updated_at", { withTimezone: true }),
  },
  (table) => [
    index("cards_rarity_idx").on(table.rarity),
    index("cards_rarity_pp_idx").on(table.rarity, table.pp.desc().nullsLast()),
    index("cards_country_pp_idx").on(table.country, table.pp.desc().nullsLast()),
    index("cards_name_idx").on(table.name),
    index("cards_name_trgm_idx").using("gin", table.name.op("gin_trgm_ops")),
    index("cards_pp_idx").on(table.pp.desc().nullsLast()),
    index("cards_type_rarity_idx").on(table.cardType, table.rarity),
    index("cards_type_rarity_pp_idx").on(table.cardType, table.rarity, table.pp.desc().nullsLast(), table.id),
    index("cards_codex_order_idx").on(
      table.cardType,
      sql`(case ${table.rarity} when 'C' then 0 when 'UC' then 1 when 'R' then 2
        when 'E' then 3 when 'L' then 4 when 'Mythic' then 5
        when 'Prismatic' then 6 else -1 end) desc`,
      table.pp.desc().nullsLast(),
      table.id,
    ),
  ],
)

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  // 用户名在库里唯一（lower(username)，封存账号不占名字），由 migrations/0038 的部分唯一索引保证
  osuId: bigint("osu_id", { mode: "number" }).unique(),
  /** 邮箱登录：邮箱唯一，密码只存 scrypt 哈希 */
  email: text("email"),
  passwordHash: text("password_hash"),
  /** 重置密码时 +1，让旧登录态失效（见 migrations/0053） */
  sessionVersion: integer("session_version").notNull().default(0),
  /** 对外展示的 Choke! 数字 ID，与 osu! id 解耦 */
  publicId: integer("public_id")
    .notNull()
    .default(sql`nextval('users_public_id_seq')`),
  /** 是否完成新手引导；完成前不发新手包 */
  onboarded: boolean("onboarded").notNull().default(false),
  /** 已废弃：旧版个人加成，恒为 0；列保留只为兼容旧库 */
  heroBonus: integer("hero_bonus").notNull().default(0),
  /** 闪卡精华：只来自闪卡，只用于镀闪 */
  essence: integer("essence").notNull().default(0),
  /** 经验池：可以随意分给任何一张卡，不能交易、不能转赠 */
  expPool: integer("exp_pool").notNull().default(0),
  /** 市场用金币 */
  coins: integer("coins").notNull().default(100),
  /** MOD 升级素材：远征掉落的芯片和分解芯片得到，只能用于升级芯片 */
  modMaterial: integer("mod_material").notNull().default(0),
  /** 玩家等级 / 教程进度（由前端同步，市场等服务端校验） */
  playerLevel: integer("player_level").notNull().default(1),
  playerExp: integer("player_exp").notNull().default(0),
  tutorialStep: text("tutorial_step").notNull().default("idle"),
  tutorialDone: boolean("tutorial_done").notNull().default(false),
  progressUpdatedAt: bigint("progress_updated_at", { mode: "number" }).notNull().default(0),
  /** 进度版本号：教程、等级经验、绑定状态每次变化原子加 1，前端按它取较新的快照（见 migrations/0047） */
  progressVersion: bigint("progress_version", { mode: "number" }).notNull().default(0),
  /** 回归玩家补发的一次性教程包 */
  tutorialPackClaimed: boolean("tutorial_pack_claimed").notNull().default(false),
  /** 已弃用：体力系统已取消，列保留不用，日后统一清 */
  stamina: integer("stamina").notNull().default(240),
  staminaUpdatedAt: bigint("stamina_updated_at", { mode: "number" }).notNull().default(0),
  /** 最近一次活跃（/auth/me 刷新）；镜像池按它筛活跃账号 */
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  /** 已弃用：挂机包已取消，onlineDay / onlineSeconds 两列保留不用，日后统一清 */
  onlineDay: text("online_day"),
  onlineSeconds: integer("online_seconds").notNull().default(0),
  /** 管理员：只能在数据库里改（scripts/set-admin.ts），没有任何接口能设置 */
  isAdmin: boolean("is_admin").notNull().default(false),
  /** 账号绑定时落选而被封存：不能登录，osu! id 和邮箱已释放，原值存在 sealed_*（见 migrations/0016） */
  sealedAt: timestamp("sealed_at", { withTimezone: true }),
  sealedInto: text("sealed_into"),
  sealedOsuId: bigint("sealed_osu_id", { mode: "number" }),
  sealedEmail: text("sealed_email"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  // 与 migrations/0002_email_auth.sql 保持一致：邮箱不区分大小写唯一（空邮箱不算重复）
  uniqueIndex("users_email_unique_idx")
    .on(sql`lower(${table.email})`)
    .where(sql`${table.email} is not null`),
])

export const userCards = pgTable(
  "user_cards",
  {
    id: serial("id").primaryKey(),
    uuid: uuid("uuid").defaultRandom().notNull(),
    userId: text("user_id").notNull(),
    cardId: text("card_id").notNull(),
    level: integer("level").notNull().default(1),
    constellation: integer("constellation").notNull().default(0),
    /** 当前等级内累计的经验；升级时扣除 */
    exp: integer("exp").notNull().default(0),
    /** 闪卡：实例属性，任何卡都可能出 */
    foil: boolean("foil").notNull().default(false),
    /** 闪卡的全息特效 id（packages/shared/src/holo.ts）：成为闪卡时掷一次，可用精华重抽；非闪卡为 null */
    foilEffect: text("foil_effect"),
    /** 这张卡的第几张：发行时从 cards.pulled 领号，熔卡、转手都不变 */
    serial: integer("serial").notNull().default(0),
    /** 实例个体值，千分比：970–1030；抽到时掷一次，之后不变 */
    rollBp: integer("roll_bp").notNull().default(1000),
    /** 这张卡自己的技能 id：[{ skillId }]；发卡时掷一次，可消耗碎片+金币重洗 */
    skillRefs: jsonb("skill_refs").$type<CardSkillRef[]>().notNull().default(sql`'[]'::jsonb`),
    /** 单卡技能重洗保底计数：0..(pityInterval-2) 为随机洗，达到 pityInterval-1 时下一次触发自选并归零 */
    skillRerollCount: integer("skill_reroll_count").notNull().default(0),
    /** 这张卡实例自带的特质词条 id：抽卡时掷一次，不可重洗；旧卡为 null */
    trait: text("trait_id"),
    /** 子职业流派（属于大职业下 14 选 1），决定四维权重分配 */
    subJob: text("sub_job").$type<SubJob | null>(),
    /** 这张卡已解锁的子职业列表（单卡独立解锁） */
    unlockedSubJobs: jsonb("unlocked_sub_jobs").$type<SubJob[]>().notNull().default(sql`'[]'::jsonb`),
    /** 玩家手动锁定保护：禁止分解、回收、吞噬或上架 */
    isProtected: boolean("is_protected").notNull().default(false),
    /** 玩家收藏星标 */
    isFavorite: boolean("is_favorite").notNull().default(false),
    /** 战力（BP）缓存：输入变了由触发器置 NULL，读取前由 ensureUserCardBp 补算；不要手写 */
    bp: integer("bp"),
    obtainedAt: timestamp("obtained_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("user_cards_uuid_idx").on(table.uuid),
    index("user_cards_user_bp_idx").on(table.userId, table.bp),
    index("user_cards_user_obtained_idx").on(table.userId, table.obtainedAt.desc()),
    index("user_cards_user_card_idx").on(table.userId, table.cardId),
    index("user_cards_card_idx").on(table.cardId),
  ],
)

export const decks = pgTable("decks", {
  userId: text("user_id").primaryKey(),
  name: text("name").notNull().default("主卡组"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
})

export const deckSlots = pgTable(
  "deck_slots",
  {
    userId: text("user_id").notNull(),
    /** 主队槽位 1–7 */
    slot: integer("slot").notNull(),
    userCardId: integer("user_card_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.slot] })],
)

export const userPacks = pgTable(
  "user_packs",
  {
    userId: text("user_id").notNull(),
    pool: text("pool").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.userId, table.pool] })],
)

/** 碎片、经验道具等可堆叠物品；item_id 见 @choke/shared/items */
export const userItems = pgTable(
  "user_items",
  {
    userId: text("user_id").notNull(),
    itemId: text("item_id").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.userId, table.itemId] })],
)

/** 统一商店周期限购计数（日/周/月重置周期见 @choke/shared/reset） */
export const shopPurchases = pgTable(
  "shop_purchases",
  {
    userId: text("user_id").notNull(),
    itemId: text("item_id").notNull(),
    periodKey: text("period_key").notNull(),
    count: integer("count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.itemId, table.periodKey] })],
)

export const packTokens = pgTable(
  "pack_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    pool: text("pool").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("pack_tokens_user_idx").on(table.userId)],
)

export const packOpenings = pgTable(
  "pack_openings",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    pool: text("pool").notNull(),
    count: integer("count").notNull(),
    seed: text("seed").notNull(),
    results: jsonb("results").notNull(),
    pityBefore: integer("pity_before").notNull(),
    pityAfter: integer("pity_after").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("pack_openings_user_idx").on(table.userId)],
)

export const pity = pgTable(
  "pity",
  {
    userId: text("user_id").notNull(),
    pool: text("pool").notNull(),
    counter: integer("counter").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.userId, table.pool] })],
)

export const marketListings = pgTable(
  "market_listings",
  {
    id: serial("id").primaryKey(),
    sellerId: text("seller_id").notNull(),
    userCardId: integer("user_card_id").notNull(),
    price: integer("price").notNull(),
    deposit: integer("deposit").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("market_listings_status_idx").on(table.status),
    // 同一张卡同时只能有一条 active 上架；sold / cancelled 留作历史
    uniqueIndex("market_listings_active_card_idx")
      .on(table.userCardId)
      .where(sql`${table.status} = 'active'`),
  ],
)

/** 求购单：价款在下单时冻结（已从买家金币里扣掉），见 migrations/0033 */
export const marketBids = pgTable(
  "market_bids",
  {
    id: serial("id").primaryKey(),
    buyerId: text("buyer_id").notNull(),
    cardId: text("card_id").notNull(),
    price: integer("price").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("market_bids_status_idx").on(table.status),
    index("market_bids_card_price_idx")
      .on(table.cardId, table.price.desc())
      .where(sql`${table.status} = 'active'`),
    index("market_bids_buyer_idx")
      .on(table.buyerId)
      .where(sql`${table.status} = 'active'`),
    uniqueIndex("market_bids_active_buyer_card_idx")
      .on(table.buyerId, table.cardId)
      .where(sql`${table.status} = 'active'`),
  ],
)

/** 私下定向交易：coins 为正是发起方付给接收方，为负是接收方付给发起方；见 migrations/0034 */
export const privateTrades = pgTable(
  "private_trades",
  {
    id: serial("id").primaryKey(),
    initiatorId: text("initiator_id").notNull(),
    recipientId: text("recipient_id").notNull(),
    initiatorCardIds: jsonb("initiator_card_ids").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
    recipientCardIds: jsonb("recipient_card_ids").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
    coins: integer("coins").notNull().default(0),
    status: text("status").notNull().default("pending"),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [
    index("private_trades_initiator_idx").on(table.initiatorId, table.id.desc()),
    index("private_trades_recipient_idx").on(table.recipientId, table.id.desc()),
    index("private_trades_pending_idx")
      .on(table.expiresAt)
      .where(sql`${table.status} = 'pending'`),
  ],
)

export const userModChips = pgTable(
  "user_mod_chips",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    /** 芯片类型（osu! Mod 缩写），掉落时定死 */
    kind: text("kind").notNull(),
    /** 星级 1–5，掉落时定死；决定小词条数量与强化上限 */
    stars: integer("stars").notNull(),
    /** 强化等级 0–5；升级只拉满既有小词条数值 */
    level: integer("level").notNull().default(0),
    /** 掉落时掷定的明牌小词条：[{ stat, init }]，init 是 Lv0 的数值 */
    subs: jsonb("subs").$type<{ stat: string; init: number }[]>().notNull(),
    /** 强化到 Lv1 即绑定，不可交易 */
    bound: boolean("bound").notNull().default(false),
    obtainedAt: timestamp("obtained_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("user_mod_chips_user_idx").on(table.userId)],
)

/** 卡上的 3 个芯片槽：一张卡一个槽位一颗芯片；一颗芯片同一时间只能在一个槽里 */
export const userCardModSlots = pgTable(
  "user_card_mod_slots",
  {
    userCardId: integer("user_card_id").notNull(),
    slot: integer("slot").notNull(),
    chipId: integer("chip_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userCardId, table.slot] }),
    uniqueIndex("user_card_mod_slots_chip_idx").on(table.chipId),
  ],
)

export const modChipListings = pgTable(
  "mod_chip_listings",
  {
    id: serial("id").primaryKey(),
    sellerId: text("seller_id").notNull(),
    chipId: integer("chip_id").notNull(),
    price: integer("price").notNull(),
    deposit: integer("deposit").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("mod_chip_listings_status_idx").on(table.status),
    uniqueIndex("mod_chip_listings_active_chip_idx")
      .on(table.chipId)
      .where(sql`${table.status} = 'active'`),
  ],
)

export const dungeonRuns = pgTable(
  "dungeon_runs",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    dungeon: text("dungeon").notNull(),
    cost: integer("cost").notNull(),
    rewards: jsonb("rewards").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("dungeon_runs_user_idx").on(table.userId, table.createdAt.desc())],
)

export const mails = pgTable(
  "mails",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull().default("system"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** null = 没有附件；格式见 @choke/shared/mail */
    attachment: jsonb("attachment").$type<MailAttachment | null>(),
    readAt: timestamp("read_at", { withTimezone: true }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    pinned: boolean("pinned").notNull().default(false),
    /** 后台群发的批次；系统自动发的为 null */
    batchId: integer("batch_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("mails_user_created_idx").on(table.userId, table.createdAt.desc())],
)

/** 后台发信记录：谁、发给谁、发了什么 */
export const adminMailBatches = pgTable(
  "admin_mail_batches",
  {
    id: serial("id").primaryKey(),
    adminId: text("admin_id").notNull(),
    audience: jsonb("audience").$type<MailAudience>().notNull(),
    recipientCount: integer("recipient_count").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    attachment: jsonb("attachment").$type<MailAttachment | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("admin_mail_batches_created_idx").on(table.createdAt.desc())],
)

/** 流水：所有货币、道具、卡包、卡牌的增减，正数是得到、负数是失去 */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    ref: text("ref").notNull().default(""),
    delta: integer("delta").notNull(),
    source: text("source").notNull(),
    sourceRef: text("source_ref"),
    userCardId: integer("user_card_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ledger_user_idx").on(table.userId, table.id.desc()),
    index("ledger_kind_ref_idx").on(table.kind, table.ref),
    index("ledger_created_idx").on(table.createdAt),
    index("ledger_user_card_idx")
      .on(table.userCardId)
      .where(sql`${table.userCardId} is not null`),
  ],
)

/** 后台隐藏的玩家；originals 按卡 id 备份被抹掉的资料，撤销时写回。见 migrations/0054 */
export const hiddenPlayers = pgTable("hidden_players", {
  osuId: bigint("osu_id", { mode: "number" }).primaryKey(),
  reason: text("reason").notNull().default(""),
  hiddenBy: text("hidden_by").notNull(),
  originals: jsonb("originals").$type<Record<string, HiddenCardFields>>().notNull().default(sql`'{}'::jsonb`),
  hiddenAt: timestamp("hidden_at", { withTimezone: true }).defaultNow().notNull(),
})

export interface HiddenCardFields {
  name: string
  art: string | null
  banner: string | null
  profileUrl: string | null
  country: string | null
  globalRank: number | null
  pp: string | null
}

/** 远征：一次出征的全部进度。同一玩家最多一个未结束（active / suspended）的 */
export interface ExpeditionSnapshotBattleRecord {
  nodeId: string
  status: BattleStatus
  encounter: EncounterSpec
  seed: string
  apMax: number
  hpRatioStart: number
  lineup: number[]
  bench: number[]
  actions: BattleAction[]
  retries: number
  stars: number | null
}

export interface ExpeditionSnapshotRecord {
  slot: 1 | 2 | 3
  position: string
  nodeDone: boolean
  flags: string[]
  hpRatio: number
  threat: number
  drops: { node: string; reward: Reward }[]
  battles: ExpeditionSnapshotBattleRecord[]
  savedAt: string
}

export const expeditions = pgTable(
  "expeditions",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    mapId: text("map_id").notNull(),
    status: text("status").$type<ExpeditionStatus>().notNull().default("active"),
    seed: text("seed").notNull(),
    contentVersion: text("content_version").notNull(),
    map: jsonb("map").$type<MapDef>().notNull(),
    pool: jsonb("pool").$type<ExpeditionPoolCard[]>().notNull(),
    allocation: jsonb("allocation").$type<ExpeditionAllocation>().notNull(),
    position: text("position").notNull(),
    nodeDone: boolean("node_done").notNull().default(false),
    flags: jsonb("flags").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    hpRatio: doublePrecision("hp_ratio").notNull().default(1),
    /** 威胁值：只在走进带威胁的格子、做事件选择时变；档位由它和地图的阈值算出，战斗中不变 */
    threat: integer("threat").notNull().default(0),
    drops: jsonb("drops").$type<{ node: string; reward: Reward }[]>().notNull().default(sql`'[]'::jsonb`),
    snapshots: jsonb("snapshots").$type<ExpeditionSnapshotRecord[]>().notNull().default(sql`'[]'::jsonb`),
    /** 已弃用：体力系统已取消，列保留不用，日后统一清 */
    staminaCost: integer("stamina_cost").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endReason: text("end_reason").$type<ExpeditionEnd>(),
    settlement: jsonb("settlement").$type<ExpeditionSettlement>(),
  },
  (table) => [
    index("expeditions_user_idx").on(table.userId, table.id.desc()),
    index("expeditions_clears_idx")
      .on(table.mapId, table.userId, table.endedAt.desc())
      .where(sql`${table.endReason} = 'cleared'`),
    uniqueIndex("expeditions_one_open_idx")
      .on(table.userId)
      .where(sql`${table.status} in ('active', 'suspended')`),
  ],
)

export const expeditionBattles = pgTable(
  "expedition_battles",
  {
    id: serial("id").primaryKey(),
    expeditionId: integer("expedition_id").notNull(),
    nodeId: text("node_id").notNull(),
    status: text("status").$type<BattleStatus>().notNull().default("preparing"),
    encounter: jsonb("encounter").$type<EncounterSpec>().notNull(),
    seed: text("seed").notNull(),
    apMax: integer("ap_max").notNull(),
    hpRatioStart: doublePrecision("hp_ratio_start").notNull(),
    lineup: jsonb("lineup").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
    bench: jsonb("bench").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
    actions: jsonb("actions").$type<BattleAction[]>().notNull().default(sql`'[]'::jsonb`),
    retries: integer("retries").notNull().default(0),
    stars: integer("stars"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("expedition_battles_node_idx").on(table.expeditionId, table.nodeId)],
)

/** 每打完一场远征战斗记一行；重试和放弃都不会覆盖，用来看玩家输了之后改了什么。见 migrations/0055 */
export const battleAttempts = pgTable(
  "battle_attempts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: text("user_id").notNull(),
    expeditionId: integer("expedition_id").notNull(),
    mapId: text("map_id").notNull(),
    nodeId: text("node_id").notNull(),
    enemyId: text("enemy_id").notNull(),
    won: boolean("won").notNull(),
    stars: integer("stars"),
    cards: jsonb("cards").$type<AttemptCard[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("battle_attempts_created_idx").on(table.createdAt)],
)

export interface AttemptCard {
  userCardId: number
  rarity: string
  level: number
  constellation: number
  hero: boolean
  skills: string[]
}

/** 离线补给箱存档：从 accrued_from 起继续攒，stock 是已结算还没领的数量（可带小数）；stock_hours 是 stock 折算的小时数 */
export const supplyBoxes = pgTable(
  "supply_boxes",
  {
    userId: text("user_id").notNull(),
    boxId: text("box_id").notNull(),
    accruedFrom: timestamp("accrued_from", { withTimezone: true }).notNull(),
    stockHours: doublePrecision("stock_hours").notNull().default(0),
    stock: jsonb("stock").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
  },
  (table) => [primaryKey({ columns: [table.userId, table.boxId] })],
)

/** 补给箱倾向：玩家选的资源 id（所有箱子共用），null 是不偏 */
export const supplyPrefs = pgTable("supply_prefs", {
  userId: text("user_id").primaryKey(),
  focus: text("focus"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
})

export const mapClears = pgTable(
  "map_clears",
  {
    userId: text("user_id").notNull(),
    mapId: text("map_id").notNull(),
    bestStars: integer("best_stars").notNull().default(0),
    /** 通关目标最多一次达成几个（地图没写目标就一直是 0） */
    bestObjectives: integer("best_objectives").notNull().default(0),
    clears: integer("clears").notNull().default(0),
    firstClearedAt: timestamp("first_cleared_at", { withTimezone: true }).defaultNow().notNull(),
    lastClearedAt: timestamp("last_cleared_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.mapId] })],
)

/** 主线节点星级一次性领奖掩码（bit 0/1/2 对应 1/2/3 星）；经验可重复获得，其余按位去重 */
export const expeditionNodeStars = pgTable(
  "expedition_node_stars",
  {
    userId: text("user_id").notNull(),
    mapId: text("map_id").notNull(),
    nodeId: text("node_id").notNull(),
    claimedMask: integer("claimed_mask").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.mapId, table.nodeId] })],
)

/** 图鉴数据：每个敌人击败过几次、揭开过哪些隐藏弱点 */
export const bestiary = pgTable(
  "bestiary",
  {
    userId: text("user_id").notNull(),
    enemyId: text("enemy_id").notNull(),
    defeated: integer("defeated").notNull().default(0),
    hiddenFound: jsonb("hidden_found").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  },
  (table) => [primaryKey({ columns: [table.userId, table.enemyId] })],
)

/** 任务进度与签到记录：按周期编号分开存，换周期自然从 0 开始（见 migrations/0011） */
export const questProgress = pgTable(
  "quest_progress",
  {
    userId: text("user_id").notNull(),
    questId: text("quest_id").notNull(),
    periodKey: text("period_key").notNull(),
    progress: integer("progress").notNull().default(0),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    autoClaimed: boolean("auto_claimed").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.questId, table.periodKey] })],
)

/** 每日推荐谱面用过的 osu! 成绩：score_id 唯一，同一条成绩只能用一次（见 migrations/0015） */
export const osuScoreClaims = pgTable(
  "osu_score_claims",
  {
    scoreId: bigint("score_id", { mode: "number" }).primaryKey(),
    userId: text("user_id").notNull(),
    beatmapId: integer("beatmap_id").notNull(),
    dayKey: text("day_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("osu_score_claims_user_day_idx").on(table.userId, table.dayKey)],
)

/** 每位玩家每天的最好成绩，beatmapId 是实际打过的难度。 */
export const osuDailyScores = pgTable(
  "osu_daily_scores",
  {
    dayKey: text("day_key").notNull(),
    userId: text("user_id").notNull(),
    scoreId: bigint("score_id", { mode: "number" }).notNull().unique(),
    beatmapId: integer("beatmap_id").notNull(),
    version: text("version"),
    stars: doublePrecision("stars"),
    accuracy: doublePrecision("accuracy").notNull(),
    rank: text("rank").notNull(),
    pp: doublePrecision("pp"),
    maxCombo: integer("max_combo"),
    totalScore: bigint("total_score", { mode: "number" }),
    statistics: jsonb("statistics").$type<NonNullable<OsuDailyScore["statistics"]>>(),
    perfectCombo: boolean("perfect_combo"),
    mods: jsonb("mods").$type<OsuDailyMod[]>().notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.dayKey, table.userId] }),
    index("osu_daily_scores_rank_idx").on(
      table.dayKey, table.pp.desc().nullsLast(), table.accuracy.desc(), table.endedAt, table.scoreId,
    ),
  ],
)

/** 本体卡吞噬镜像卡获得的共鸣属性（每个 mirror-<osuId> 只能吃 1 次，最多 8 条） */
export const heroResonance = pgTable(
  "hero_resonance",
  {
    userId: text("user_id").notNull(),
    sourceCardId: text("source_card_id").notNull(),
    attribute: text("attribute").notNull(),
    valueBp: integer("value_bp").notNull(),
    slot: integer("slot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.sourceCardId] }),
    index("hero_resonance_user_attr_idx").on(table.userId, table.attribute),
  ],
)

export interface PlantationWorkerRow {
  slot: number
  userCardId: number
}

export const plantationStates = pgTable("plantation_states", {
  userId: text("user_id").primaryKey(),
  unlockedPlots: integer("unlocked_plots").notNull().default(4),
  whipDay: text("whip_day").notNull().default(""),
  whipUsed: integer("whip_used").notNull().default(0),
  stealDay: text("steal_day").notNull().default(""),
  stealUsed: integer("steal_used").notNull().default(0),
  swollenUntil: bigint("swollen_until", { mode: "number" }).notNull().default(0),
  /** 个人签名，好友侧栏展示；玩家自己在侧栏里修改 */
  signature: text("signature").notNull().default(""),
  workers: jsonb("workers").$type<PlantationWorkerRow[]>().notNull().default(sql`'[]'::jsonb`),
  /** 看门狗席位：存放 user_cards.id，没有则为 null；卡被分解或卖掉后读取时自动清空 */
  guardUserCardId: integer("guard_user_card_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
})

export const plantationPlots = pgTable(
  "plantation_plots",
  {
    userId: text("user_id").notNull(),
    slot: integer("slot").notNull(),
    cropId: text("crop_id").notNull(),
    plantedAt: bigint("planted_at", { mode: "number" }).notNull(),
    boostMs: bigint("boost_ms", { mode: "number" }).notNull().default(0),
    stolenPercent: integer("stolen_percent").notNull().default(0),
    stolenBy: jsonb("stolen_by").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  },
  (table) => [primaryKey({ columns: [table.userId, table.slot] })],
)

export const plantationFriends = pgTable(
  "plantation_friends",
  {
    userId: text("user_id").notNull(),
    friendUserId: text("friend_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.friendUserId] })],
)

export const plantationLogs = pgTable(
  "plantation_logs",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("plantation_logs_user_id_idx").on(table.userId, table.id.desc())],
)

/** 单向关注：互相关注 = 好友；见 migrations/0037 */
export const userFollows = pgTable(
  "user_follows",
  {
    followerId: text("follower_id").notNull(),
    followeeId: text("followee_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.followerId, table.followeeId] }),
    index("user_follows_followee_idx").on(table.followeeId, table.followerId),
  ],
)

/** 频道消息：kind = text / pull；card 是发出时的卡牌快照；mentions 是被 @ 的用户 id；软删除 */
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    channel: text("channel").notNull(),
    senderId: text("sender_id").notNull(),
    kind: text("kind").notNull().default("text"),
    body: text("body").notNull().default(""),
    card: jsonb("card").$type<ChatCardSnapshot>(),
    mentions: jsonb("mentions").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by"),
    /** 发言人自己撤回的时间；和管理员删除分开，正文留着给举报取证（见 migrations/0049） */
    recalledAt: timestamp("recalled_at", { withTimezone: true }),
    /** 引用回复的同频道消息 id，不加外键 */
    replyToId: bigint("reply_to_id", { mode: "number" }),
  },
  (table) => [index("chat_messages_channel_idx").on(table.channel, table.id.desc())],
)

export const directMessages = pgTable(
  "direct_messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    senderId: text("sender_id").notNull(),
    recipientId: text("recipient_id").notNull(),
    body: text("body").notNull().default(""),
    card: jsonb("card").$type<ChatCardSnapshot>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    /** 发件人自己撤回的时间，正文留着给举报取证（见 migrations/0049） */
    recalledAt: timestamp("recalled_at", { withTimezone: true }),
    /** 引用回复的同一对话里的消息 id，不加外键 */
    replyToId: bigint("reply_to_id", { mode: "number" }),
  },
  (table) => [
    index("direct_messages_pair_idx").on(table.senderId, table.recipientId, table.id.desc()),
    index("direct_messages_inbox_idx").on(table.recipientId, table.senderId, table.id.desc()),
  ],
)

/** 已读游标：scope 是 channel:<频道> 或 dm:<对方用户 id> */
export const chatReadCursors = pgTable(
  "chat_read_cursors",
  {
    userId: text("user_id").notNull(),
    scope: text("scope").notNull(),
    lastReadId: bigint("last_read_id", { mode: "number" }).notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.userId, table.scope] })],
)

export const chatMutes = pgTable("chat_mutes", {
  userId: text("user_id").primaryKey(),
  mutedUntil: timestamp("muted_until", { withTimezone: true }).notNull(),
  reason: text("reason").notNull().default(""),
  mutedBy: text("muted_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
})

/** 拉黑：blocker 看不到 blocked 的频道发言，blocked 不能私聊、关注 blocker；见 migrations/0039 */
export const userBlocks = pgTable(
  "user_blocks",
  {
    blockerId: text("blocker_id").notNull(),
    blockedId: text("blocked_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.blockerId, table.blockedId] }),
    index("user_blocks_blocked_idx").on(table.blockedId, table.blockerId),
  ],
)

/** 贴表情：scope = channel / dm，message_id 指向对应的消息表；emoji 是表情编号；见 migrations/0046 */
export const chatReactions = pgTable(
  "chat_reactions",
  {
    scope: text("scope").notNull(),
    messageId: bigint("message_id", { mode: "number" }).notNull(),
    userId: text("user_id").notNull(),
    emoji: text("emoji").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.scope, table.messageId, table.userId, table.emoji] }),
    index("chat_reactions_message_idx").on(table.scope, table.messageId),
  ],
)

/** 每条消息表情状态的版本：贴 / 撤改了数据就 +1，没有这一行当 0；见 migrations/0048 */
export const chatReactionVersions = pgTable(
  "chat_reaction_versions",
  {
    scope: text("scope").notNull(),
    messageId: bigint("message_id", { mode: "number" }).notNull(),
    version: bigint("version", { mode: "number" }).notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.scope, table.messageId] })],
)

/** 举报：kind = channel / dm / player；evidence 是举报当时存下的被举报消息和前后几条；见 migrations/0039 */
export const chatReports = pgTable(
  "chat_reports",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    reporterId: text("reporter_id").notNull(),
    kind: text("kind").notNull(),
    targetUserId: text("target_user_id").notNull(),
    /** 举报当时被举报人的用户名：冒充名字之类的举报，事后对方改了名也能看到 */
    targetName: text("target_name").notNull().default(""),
    messageId: bigint("message_id", { mode: "number" }),
    channel: text("channel"),
    reason: text("reason").notNull(),
    note: text("note").notNull().default(""),
    evidence: jsonb("evidence").$type<ReportEvidenceLine[]>().notNull().default(sql`'[]'::jsonb`),
    status: text("status").notNull().default("open"),
    action: text("action"),
    handledBy: text("handled_by"),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    handledNote: text("handled_note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("chat_reports_status_idx").on(table.status, table.id.desc()),
    index("chat_reports_reporter_idx").on(table.reporterId, table.createdAt.desc()),
  ],
)

/** 匿名 UI 遥测：没有 user_id / IP；anon_session_id 是浏览器标签页里的一次性随机 id；见 migrations/0045 */
export const telemetryEvents = pgTable(
  "telemetry_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    anonSessionId: text("anon_session_id").notNull(),
    eventType: text("event_type").notNull(),
    page: text("page").notNull(),
    target: text("target"),
    durationMs: integer("duration_ms"),
    uiMode: text("ui_mode").notNull(),
    meta: jsonb("meta").$type<Record<string, string> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("telemetry_events_created_idx").on(table.createdAt),
    index("telemetry_events_type_page_idx").on(table.eventType, table.page, table.createdAt),
  ],
)

/** 在线人数采样：每 5 分钟一行；见 migrations/0045 */
export const onlineSnapshots = pgTable(
  "online_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    onlineCount: integer("online_count").notNull(),
    wsCount: integer("ws_count").notNull(),
    sampledAt: timestamp("sampled_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("online_snapshots_sampled_idx").on(table.sampledAt)],
)

/** 后台可改的运行设置；见 migrations/0050 */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
})
