import { useCallback, useEffect, useMemo, useState } from "react"

import {
  ELEMENT_COLOR,
  ELEMENT_INK,
  ELEMENT_LABEL,
  JOB_LABEL,
  battlePower,
  flagUrl,
  formatNo,
} from "@/card/data"
import { FOIL_COST, FOIL_REROLL_COST, dismantleCoins, essenceOf } from "@/card/economy"
import { GameCardFace } from "@/card/GameCardFace"
import { CardDetail } from "@/desk/panels/cards/CardDetail"
import { CardStatsBars } from "@/desk/panels/cards/CardStatsBars"
import { ModChipPanel } from "@/desk/panels/cards/ModChipPanel"
import {
  enhanceCard,
  fetchCardByUuid,
  levelUpCard,
  markUserCards,
  toFace,
  type PublicCardDetail,
} from "@/desk/session/api"
import { emitDeskData } from "@/desk/session/events"
import { FLAT_ROUTES, matchCardUuid, navigate, useRoutePath } from "@/flat/router"
import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { TRAITS } from "@choke/shared/content"
import { CONSTELLATION_BONUS } from "@choke/shared/config"
import { npcRecycleValue } from "@choke/shared/economy"
import { SHARDS_PER_DISMANTLE } from "@choke/shared/items"
import {
  SUB_STATS,
  SUB_STAT_CARD_CAP,
  SYNERGIES,
  activeSynergies,
  chipSubValue,
  subStatTotals,
} from "@choke/shared/mod-chips/rules"
import {
  breakthroughCoinCost,
  constellationCap,
  expToNext,
  investedExp,
  isHeroCardId,
  levelCap,
  refundExpOf,
} from "@choke/shared/progression"
import {
  RESONANCE_ATTRIBUTES,
  RESONANCE_ATTR_CAP,
  RESONANCE_TOTAL_CAP,
} from "@choke/shared/resonance"
import { describeSkill } from "@choke/shared/skill-check"
import { skillById } from "@choke/shared/skills"
import { isTraitId } from "@choke/shared/traits"

import "./card-inspect.css"

const SUB_STAT_LABEL: Record<string, string> = {
  atk: "攻击",
  def: "防御",
  hp: "生命",
  crit: "暴击率",
  critDmg: "暴击伤害",
  upkeep: "回合维护",
  interrupt: "打断",
  pen: "穿透",
}

const RESONANCE_LABEL: Record<string, string> = {
  ATK: "攻击",
  DEF: "防御",
  SPD: "速度",
  CRIT: "暴击",
}

export function CardInspectPage({ guest = false }: { guest?: boolean }) {
  const path = useRoutePath()
  const uuid = matchCardUuid(path)
  const [data, setData] = useState<PublicCardDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [copied, setCopied] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  const load = useCallback(
    (signal?: AbortSignal) => {
      if (!uuid) {
        setError("无效的卡牌编号")
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      fetchCardByUuid(uuid, signal)
        .then((res) => {
          setData(res)
          setLoading(false)
        })
        .catch((err) => {
          if (signal?.aborted) return
          setError(err instanceof Error ? err.message : "加载卡牌档案失败")
          setLoading(false)
        })
    },
    [uuid],
  )

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const card = data?.card ?? null
  const face = useMemo(() => (card ? toFace(card) : null), [card])

  if (loading && !data) {
    return (
      <div className="card-inspect">
        <div className="card-inspect__state">正在读取卡牌档案…</div>
      </div>
    )
  }

  if (error || !data || !card || !face) {
    return (
      <div className="card-inspect">
        <div className="card-inspect__state is-error">
          <p>{error ?? "找不到这张卡牌"}</p>
          <button
            type="button"
            className="bk-btn"
            onClick={() => (guest ? window.location.assign("/home") : navigate(FLAT_ROUTES.album))}
          >
            {guest ? "回到首页" : "返回卡册"}
          </button>
        </div>
      </div>
    )
  }

  const isOwner = data.isOwner
  const ownerId = data.owner.userId
  const hero = card.cardType === "hero" || isHeroCardId(card.id)
  const cap = levelCap(hero)
  const conCap = constellationCap(hero)
  const needExp = expToNext(card.level, card.rarity, hero)
  const bp = battlePower(face)
  const flag = flagUrl(card.country ?? undefined)
  const chips = card.chips ?? []
  const modKinds = chips.map((c) => c.kind)
  const synergies = activeSynergies(modKinds)
  const subTotals = subStatTotals(chips)
  const subSum = SUB_STATS.reduce((acc, s) => acc + subTotals[s], 0)
  const totalInvested = investedExp(card.level, card.exp, card.rarity, hero)
  const refundExp = refundExpOf(card.level, card.exp, card.rarity, hero)
  const recycleCoins = npcRecycleValue(card.rarity, card.level, card.exp, hero)
  const breakCost = breakthroughCoinCost(card.level, hero)
  const cardTypeLabel = hero ? "本体卡 (HERO)" : card.cardType === "mirror" ? "镜像卡 (MIRROR)" : "公共卡池"

  const copyLink = () => {
    const url = `${window.location.origin}/cards/${card.uuid ?? uuid}`
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    })
  }

  const doLevelUp = async (usePool: boolean) => {
    if (!ownerId || busy) return
    setBusy(usePool ? "pool-lv" : "lv")
    setNotice(null)
    try {
      const res = await levelUpCard(ownerId, card.userCardId, { count: 1, usePool })
      setNotice({ text: `升级成功！当前 Lv.${res.card.level}` })
      emitDeskData("cards")
      load()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "升级失败", error: true })
    } finally {
      setBusy(null)
    }
  }

  const doEnhance = async (action: "foil" | "reroll") => {
    if (!ownerId || busy) return
    setBusy(action)
    setNotice(null)
    try {
      await enhanceCard(ownerId, card.userCardId, action)
      setNotice({ text: action === "foil" ? "镀闪成功！" : "已重抽全息特效！" })
      emitDeskData("cards")
      load()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "操作失败", error: true })
    } finally {
      setBusy(null)
    }
  }

  const toggleMark = async (field: "isProtected" | "isFavorite") => {
    if (!ownerId || busy) return
    setBusy(field)
    setNotice(null)
    try {
      const next = field === "isProtected" ? !card.isProtected : !card.isFavorite
      await markUserCards(ownerId, [card.userCardId], { [field]: next })
      emitDeskData("cards")
      load()
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "标记失败", error: true })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="card-inspect">
      <header className="card-inspect__topbar">
        <div className="card-inspect__crumbs">
          <button
            type="button"
            className="bk-btn bk-btn--sm"
            onClick={() => (guest ? window.location.assign("/home") : navigate(FLAT_ROUTES.album))}
          >
            ← {guest ? "回到首页 / 登录" : "返回卡册"}
          </button>
          <span className="card-inspect__uuid" title="卡牌唯一编号">
            UUID: {card.uuid ?? uuid}
          </span>
        </div>
        <div className="card-inspect__top-actions">
          <button type="button" className="bk-btn bk-btn--sm" onClick={copyLink}>
            {copied ? "已复制链接" : "复制分享链接"}
          </button>
          {isOwner && (
            <button type="button" className="bk-btn bk-btn--sm bk-btn--primary" onClick={() => setDrawerOpen(true)}>
              完整培养操作台
            </button>
          )}
        </div>
      </header>

      {notice && (
        <div className={`card-inspect__notice${notice.error ? " is-error" : ""}`} role="status">
          {notice.text}
        </div>
      )}

      <div className="card-inspect__grid">
        {/* 左栏：卡面 + 持有者 + osu! 档案 */}
        <aside className="card-inspect__aside">
          <div className="card-inspect__face-wrap">
            <GameCardFace card={face} eager />
          </div>

          <section className="card-inspect__panel">
            <h3>档案与归属</h3>
            <dl className="card-inspect__kv">
              <div>
                <dt>持有者</dt>
                <dd>
                  {data.owner.username} <small>#{data.owner.publicId}</small>
                  {isOwner && <span className="card-inspect__badge is-owner">我的卡</span>}
                </dd>
              </div>
              <div>
                <dt>卡型</dt>
                <dd>{cardTypeLabel}</dd>
              </div>
              <div>
                <dt>图鉴编号</dt>
                <dd>{formatNo(card.no, card.total)}</dd>
              </div>
              <div>
                <dt>发行序号</dt>
                <dd>
                  {card.serial ? `#${card.serial}` : "—"}
                  {card.pulled ? ` / 累计发行 ${card.pulled}` : ""}
                </dd>
              </div>
              <div>
                <dt>闪卡特效</dt>
                <dd>{card.foil ? card.foilEffect ?? "闪卡" : "未镀闪"}</dd>
              </div>
              <div>
                <dt>获得时间</dt>
                <dd>{card.obtainedAt ? new Date(card.obtainedAt).toLocaleString("zh-CN") : "—"}</dd>
              </div>
            </dl>

            {data.listing && (
              <div className="card-inspect__market-banner">
                <span>正在市场挂牌：{data.listing.price.toLocaleString("en-US")} 金币</span>
                {!guest && (
                  <button
                    type="button"
                    className="bk-btn bk-btn--sm"
                    onClick={() => navigate(FLAT_ROUTES.market)}
                  >
                    前往市场
                  </button>
                )}
              </div>
            )}

            {isOwner && (
              <div className="card-inspect__owner-flags">
                <button
                  type="button"
                  className={`bk-btn bk-btn--sm${card.isProtected ? " is-active" : ""}`}
                  disabled={busy !== null}
                  onClick={() => void toggleMark("isProtected")}
                >
                  {card.isProtected ? "已锁定保护" : "锁定保护"}
                </button>
                <button
                  type="button"
                  className={`bk-btn bk-btn--sm${card.isFavorite ? " is-active" : ""}`}
                  disabled={busy !== null}
                  onClick={() => void toggleMark("isFavorite")}
                >
                  {card.isFavorite ? "★ 已收藏" : "☆ 收藏"}
                </button>
                {data.deckSlot != null && <span className="card-inspect__badge">编队中 · 槽位 {data.deckSlot}</span>}
                {card.locked && <span className="card-inspect__badge">远征中</span>}
              </div>
            )}
          </section>

          <section className="card-inspect__panel">
            <h3>osu! 选手信息</h3>
            <dl className="card-inspect__kv">
              <div>
                <dt>地区</dt>
                <dd className="card-inspect__country">
                  {flag && <img src={flag} alt={card.country ?? ""} width={18} height={13} />}
                  {card.country ?? "未知"}
                </dd>
              </div>
              <div>
                <dt>世界排名</dt>
                <dd>{card.globalRank != null ? `#${card.globalRank.toLocaleString("en-US")}` : "—"}</dd>
              </div>
              <div>
                <dt>PP</dt>
                <dd>{card.pp != null ? `${Math.round(Number(card.pp)).toLocaleString("en-US")} pp` : "—"}</dd>
              </div>
            </dl>
            {card.profileUrl && (
              <a
                className="bk-btn bk-btn--sm card-inspect__ext"
                href={card.profileUrl}
                target="_blank"
                rel="noreferrer"
              >
                打开 osu! 个人主页 ↗
              </a>
            )}
          </section>
        </aside>

        {/* 右栏：全量数值、特质、技能、MOD、共鸣、养成 */}
        <main className="card-inspect__main">
          <section className="card-inspect__hero-header card-inspect__panel">
            <div>
              <div className="card-inspect__eyebrow">
                {rarityName(card.rarity, getLocale())} · {JOB_LABEL[card.job]}
                {card.foil ? " · ✦ FLASH" : ""}
              </div>
              <h1 className="card-inspect__title">{card.name}</h1>
            </div>
            <div className="card-inspect__kpis">
              <div>
                <span>战力 BP</span>
                <b>{bp.toLocaleString("en-US")}</b>
              </div>
              <div>
                <span>等级</span>
                <b>
                  Lv.{card.level} <small>/ {cap}</small>
                </b>
              </div>
              <div>
                <span>命座</span>
                <b>
                  {card.constellation} <small>/ {conCap}</small>
                </b>
              </div>
            </div>
          </section>

          {/* 战斗属性条状图 + 公式拆解 */}
          <CardStatsBars face={face} chips={chips} compact={false} />

          {/* 原生特质 */}
          <section className="card-inspect__panel">
            <h3>原生特质</h3>
            {isTraitId(face.trait) ? (
              <div className="card-inspect__trait">
                <div className="card-inspect__trait-head">
                  <b>{TRAITS[face.trait].name}</b>
                  {face.traitVerified && <span className="card-inspect__badge is-owner">本人认领</span>}
                </div>
                <p className="card-inspect__trait-effect">{TRAITS[face.trait].effect}</p>
                <p className="card-inspect__trait-quip">「{TRAITS[face.trait].quip}」</p>
              </div>
            ) : (
              <p className="card-inspect__muted">该卡暂无原生特质。</p>
            )}
          </section>

          {/* 等级与养成（主人可直接操作） */}
          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>等级与闪卡</h3>
              <span className="card-inspect__muted">
                已投入总经验 {totalInvested.toLocaleString("en-US")} · 单星命座 +{Math.round(CONSTELLATION_BONUS[card.rarity] * 100)}%
              </span>
            </div>
            <div className="card-inspect__exp-row">
              <span>
                当前进度：{card.level >= cap ? "已满级" : `EXP ${card.exp.toLocaleString("en-US")} / ${needExp.toLocaleString("en-US")}`}
              </span>
              {breakCost > 0 && <span>下级需突破金币：{breakCost}</span>}
            </div>
            {isOwner && (
              <div className="card-inspect__btn-row">
                {card.level < cap && (
                  <>
                    <button
                      type="button"
                      className="bk-btn bk-btn--sm bk-btn--primary"
                      disabled={busy !== null || card.exp < needExp}
                      onClick={() => void doLevelUp(false)}
                    >
                      升 1 级
                    </button>
                    <button
                      type="button"
                      className="bk-btn bk-btn--sm"
                      disabled={busy !== null}
                      onClick={() => void doLevelUp(true)}
                    >
                      用经验池升 1 级
                    </button>
                  </>
                )}
                {!card.foil ? (
                  <button
                    type="button"
                    className="bk-btn bk-btn--sm"
                    disabled={busy !== null}
                    onClick={() => void doEnhance("foil")}
                  >
                    消耗 {FOIL_COST} 精华镀闪
                  </button>
                ) : (
                  <button
                    type="button"
                    className="bk-btn bk-btn--sm"
                    disabled={busy !== null}
                    onClick={() => void doEnhance("reroll")}
                  >
                    消耗 {FOIL_REROLL_COST} 精华重抽全息特效
                  </button>
                )}
                <button type="button" className="bk-btn bk-btn--sm" onClick={() => setDrawerOpen(true)}>
                  命座 / 洗技能 / 挂牌与分解…
                </button>
              </div>
            )}
          </section>

          {/* 技能列表 */}
          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>技能配置（{face.skills.length} 个）</h3>
              {isOwner && typeof card.skillRerollCount === "number" && !hero && (
                <span className="card-inspect__muted">洗技能保底：{card.skillRerollCount} / 4</span>
              )}
            </div>
            <div className="card-inspect__skills">
              {face.skills.map((skill) => {
                const def = skillById(skill.id)
                const desc = def ? describeSkill(def) : "技能数据暂缺"
                return (
                  <div className="card-inspect__skill" key={skill.id}>
                    <div className="card-inspect__skill-head">
                      <span
                        className="card-inspect__el"
                        style={{
                          background: ELEMENT_COLOR[skill.element],
                          color: ELEMENT_INK[skill.element],
                        }}
                      >
                        {ELEMENT_LABEL[skill.element]}
                      </span>
                      <b>{skill.name}</b>
                      <span className="card-inspect__skill-tag">{skill.passive ? "被动 · 0 AP" : `${skill.ap} AP`}</span>
                    </div>
                    <p>{desc}</p>
                  </div>
                )
              })}
            </div>
          </section>

          {/* MOD 胚子与联合机制 */}
          <section className="card-inspect__panel">
            <div className="card-inspect__panel-head">
              <h3>MOD 胚子与联合机制</h3>
              <span className="card-inspect__muted">
                小词条总计 +{(subSum * 100).toFixed(1)}% / 上限 +{(SUB_STAT_CARD_CAP * 100).toFixed(0)}%
              </span>
            </div>

            {chips.length === 0 ? (
              <p className="card-inspect__muted">尚未装备任何 MOD 胚子。</p>
            ) : (
              <div className="card-inspect__chips">
                {chips.map((chip, idx) => (
                  <div className="card-inspect__chip" key={chip.id ?? idx}>
                    <div className="card-inspect__chip-head">
                      <b>
                        {chip.kind} · {"★".repeat(chip.stars)}
                      </b>
                      <span>Lv.{chip.level}</span>
                    </div>
                    <div className="card-inspect__chip-subs">
                      {chip.subs.map((sub, sIdx) => (
                        <span key={sIdx}>
                          {SUB_STAT_LABEL[sub.stat] ?? sub.stat} +{(chipSubValue(sub, chip.stars, chip.level) * 100).toFixed(2)}%
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="card-inspect__synergies">
              {SYNERGIES.map((syn) => {
                const on = synergies.includes(syn.id)
                return (
                  <span key={syn.id} className={`card-inspect__syn${on ? " is-on" : ""}`}>
                    {syn.mods.join("+")} · {syn.name}
                  </span>
                )
              })}
            </div>

            {isOwner && ownerId && (
              <div className="card-inspect__mod-editor">
                <ModChipPanel userId={ownerId} userCardId={card.userCardId} onChanged={load} />
              </div>
            )}
          </section>

          {/* 本体卡共鸣详情 */}
          {hero && data.resonance && (
            <section className="card-inspect__panel">
              <div className="card-inspect__panel-head">
                <h3>本体吞噬共鸣</h3>
                <span className="card-inspect__muted">
                  已用槽位 {data.resonance.summary.totalSlots} / {RESONANCE_TOTAL_CAP}
                </span>
              </div>
              <div className="card-inspect__res-grid">
                {RESONANCE_ATTRIBUTES.map((attr) => {
                  const count = data.resonance!.summary.countsByAttr[attr]
                  const bpAdd = data.resonance!.summary.totalBpByAttr[attr]
                  return (
                    <div className="card-inspect__res-item" key={attr}>
                      <span>{RESONANCE_LABEL[attr] ?? attr}</span>
                      <b>+{(bpAdd / 100).toFixed(1)}%</b>
                      <small>
                        {count} / {RESONANCE_ATTR_CAP} 层
                      </small>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* 主人处置与资产估值 */}
          {isOwner && !hero && (
            <section className="card-inspect__panel">
              <h3>资产与处置估值</h3>
              <dl className="card-inspect__kv">
                <div>
                  <dt>分解可得</dt>
                  <dd>
                    同品质碎片 ×{SHARDS_PER_DISMANTLE} · {dismantleCoins(card.rarity)} 金币
                    {card.foil ? ` · ${essenceOf(card.rarity, true)} 精华` : ""}
                  </dd>
                </div>
                <div>
                  <dt>NPC 回收可得</dt>
                  <dd>
                    {recycleCoins} 金币 · 返还 {refundExp.toLocaleString("en-US")} 经验至经验池（75% 折算）
                  </dd>
                </div>
              </dl>
            </section>
          )}
        </main>
      </div>

      {drawerOpen && isOwner && ownerId && (
        <CardDetail
          card={card}
          userId={ownerId}
          onClose={() => setDrawerOpen(false)}
          onChanged={() => {
            emitDeskData("cards")
            load()
          }}
        />
      )}
    </div>
  )
}
