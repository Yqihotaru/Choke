import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { LuTrash2 } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { ModChipPanel } from "./ModChipPanel"
import { ElementGlyph, JobGlyph } from "@/card/CardFace"
import { GameCardFace } from "@/card/GameCardFace"
import { CardStatsBars } from "./CardStatsBars"
import { TRAITS } from "@choke/shared/content"
import { isTraitId } from "@choke/shared/traits"
import {
  ELEMENT_COLOR,
  ELEMENT_INK,
  CONSTELLATION_BONUS,
  ELEMENT_LABEL,
  JOB_LABEL,
  battlePower,
  formatNo,
} from "@/card/data"
import { FOIL_COST, FOIL_REROLL_COST, MARKET_MAX_PRICE } from "@/card/economy"
import { SHARDS_PER_DISMANTLE } from "@choke/shared/items"
import { skillById } from "@choke/shared/skills"
import { describeSkill } from "@choke/shared/skill-check"
import { RESONANCE_ATTRIBUTES, RESONANCE_ATTR_CAP, RESONANCE_TOTAL_CAP } from "@choke/shared/resonance"

import { lockHintOf } from "@/tutorial/unlocks"

import "@/desk/book-surface.css"
import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import "./desk-card-detail.css"
import "@/desk/panels/cards/card-detail-fx.css"
import { HudIcon, type HudIconName } from "@/desk/hud/HudIcon"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import "@/desk/hud/hud.css"
import "@/desk/hud/hud-compat.css"
import "@/desk/panels/cards/card-detail-hud.css"

import { useCardDetail, type CardDetailProps } from "./useCardDetail"

type DetailTab = "train" | "stars" | "skills" | "manage"

const DETAIL_TABS: readonly { id: DetailTab; label: string; icon: HudIconName }[] = [
  { id: "train", label: "养成", icon: "level" },
  { id: "stars", label: "命座", icon: "star" },
  { id: "skills", label: "技能", icon: "bolt" },
  { id: "manage", label: "交易 / 处置", icon: "tag" },
]

/** 每个区块同一种小标题：图标 + 标题 + 一条延长线，右端可以挂一句说明或数字 */
function SectionHead({ icon, title, children }: { icon: HudIconName; title: string; children?: ReactNode }) {
  return (
    <div className="card-detail__sec">
      <span className="card-detail__sec-icon">
        <HudIcon name={icon} />
      </span>
      <h3>{title}</h3>
      {children != null && children !== false && <span className="card-detail__sec-aside">{children}</span>}
    </div>
  )
}

export function CardDetail(props: CardDetailProps & { hud?: boolean }) {
  const { userId, onChanged, hud = false, readOnly = false } = props
  const [tab, setTab] = useState<DetailTab>(readOnly ? "skills" : "train")
  const {
    progress, marketUnlocked, listingNote, dialogRef, face, loadFailures, close, hero, cap, conCap,
    need, maxed, canLevel, btCoins, ownShardCount, sameCardFuel, resonatedSources,
    availableMirrors, canAscend, expPct, expRoom, dismantleEssence, dismantleExp, bp, levelUp, allocateExp,
    doReroll, askList, confirmPending, current, busy, message, pending,
    listed, essence, expPool, expAllocInput, items, coins, rerollInfo, fuelLoadFailed,
    resonance, mirrorCards, mirrorPickerOpen, selectingSlot, price, isClosing, setPending,
    setExpAllocInput, retry, setMirrorPickerOpen, setSelectingSlot, setPrice,
  } = useCardDetail(props)
  const nextStarBp = battlePower({ ...face, constellation: current.constellation + 1 })

  return createPortal(
    <div
      className={`${hud ? "card-detail hud is-hud" : "card-detail"}${isClosing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={current.name}
      ref={dialogRef}
      onClick={close}
    >
      <div className="card-detail__panel" data-light onClick={(event) => event.stopPropagation()}>

        <div className="card-detail__face">
          <GameCardFace card={face} />
        </div>

        <div
          className="card-detail__info"
          style={
            {
              "--rc": RARITY_COLOR[current.rarity],
              "--rc-ink": current.rarity === "Mythic" ? "#fff" : "#1c1216",
            } as CSSProperties
          }
        >
          <div className="card-detail__head">
            <h2 className="card-detail__name">{current.name}</h2>
            <div className="card-detail__tags">
              <span className="card-detail__tag card-detail__tag--rarity">
                <i style={{ "--c": RARITY_COLOR[current.rarity] } as CSSProperties} aria-hidden />
                {rarityName(current.rarity, getLocale())}
              </span>
              <span className="card-detail__tag card-detail__tag--job">
                <JobGlyph job={current.job} />
                {JOB_LABEL[current.job]}
              </span>
              {current.foil && (
                <span className="card-detail__tag card-detail__tag--foil">
                  <HudIcon name="sparkle" aria-hidden />
                  闪卡
                </span>
              )}
              {current.uuid && (
                <button
                  type="button"
                  className="bk-btn bk-btn--sm"
                  style={{ marginLeft: "auto" }}
                  onClick={() => {
                    window.location.assign(`/cards/${current.uuid}`)
                  }}
                >
                  完整详情 / 养成 ↗
                </button>
              )}
            </div>
          </div>

          {isTraitId(face.trait) && (
            <div className="card-detail__trait">
              <div className="card-detail__trait-head">
                <b>{TRAITS[face.trait].name}</b>
                {face.traitVerified && <span className="card-detail__verified">本人认领</span>}
              </div>
              <p>{TRAITS[face.trait].effect}</p>
            </div>
          )}

          <div className="card-detail__stats">
            <div className="bk-stat card-detail__stat">
              <span>
                <HudIcon name="swords" />
                战力
              </span>
              <b key={bp}>{bp.toLocaleString("en-US")}</b>
            </div>
            {readOnly ? (
              <div className="bk-stat card-detail__stat">
                <span>
                  <HudIcon name="codex" />
                  图鉴编号
                </span>
                <b>{formatNo(current.no, current.total).replace("/", " / ")}</b>
              </div>
            ) : (
              <>
                <div className="bk-stat card-detail__stat">
                  <span>
                    <HudIcon name="level" />
                    等级
                  </span>
                  <b key={current.level}>
                    Lv.{current.level}
                    <small> / {cap}</small>
                  </b>
                </div>
                <div className="bk-stat card-detail__stat">
                  <span>
                    <HudIcon name="star" />
                    命座
                  </span>
                  <b key={current.constellation}>
                    {current.constellation}
                    <small> / {conCap}</small>
                  </b>
                  <em className="card-detail__pips" aria-hidden>
                    {Array.from({ length: conCap }, (_, i) => (
                      <i key={i} className={i < current.constellation ? "is-on" : undefined} />
                    ))}
                  </em>
                </div>
              </>
            )}
          </div>

          <CardStatsBars face={face} chips={current.chips ?? []} compact />

          {!readOnly && (
            <div className="card-detail__tabs" role="tablist" aria-label="卡牌操作分区">
              {DETAIL_TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  className="card-detail__tab"
                  aria-selected={tab === item.id}
                  onClick={() => {
                    if (tab === item.id) return
                    playSfx("tick")
                    setTab(item.id)
                  }}
                >
                  <HudIcon name={item.icon} />
                  <span>{item.label}</span>
                  {item.id === "skills" && rerollInfo?.selectReady && (
                    <HudIcon name="star" className="card-detail__tab-star" aria-label="可以自选技能" />
                  )}
                </button>
              ))}
            </div>
          )}

          <div className="card-detail__body" key={readOnly ? "codex" : tab}>
            {message && (
              <p
                className={`card-detail__message ${message.error ? "is-error" : ""}`}
                role={message.error ? "alert" : "status"}
              >
                <HudIcon name={message.error ? "warn" : "check"} />
                {message.text}
              </p>
            )}

            {loadFailures.length > 0 && (
              <p className="card-detail__load-error" role="alert">
                <span>读取失败：{loadFailures.join("、")}，相关按钮可能被误判为不可用。</span>
                <button
                  type="button"
                  className="bk-btn bk-btn--sm"
                  onClick={retry}
                >
                  重试
                </button>
              </p>
            )}

            {!readOnly && tab === "train" && (
              <>
                <section className="card-detail__group card-detail__level">
                  <SectionHead icon="level" title="等级">
                    {maxed ? (
                      "已满级"
                    ) : (
                      <>
                        EXP <b className="bk-num">{current.exp.toLocaleString("en-US")}</b> /{" "}
                        {need.toLocaleString("en-US")}
                      </>
                    )}
                  </SectionHead>
                  <div className="bk-bar card-detail__exp" style={{ "--p": expPct } as CSSProperties}>
                    <i />
                  </div>
                  {canLevel ? (
                    <div className="card-detail__actions">
                      <button
                        type="button"
                        className="bk-btn bk-btn--main"
                        data-tutorial-id="card-detail-upgrade"
                        onClick={() => void levelUp()}
                        disabled={busy !== null}
                      >
                        {busy === "level"
                          ? "突破中…"
                          : btCoins > 0
                            ? `突破升级（${btCoins} 金币）`
                            : `升到 Lv.${current.level + 1} · ${need} EXP`}
                      </button>
                    </div>
                  ) : (
                    <p className="bk-note">
                      {maxed
                        ? `已经是 Lv.${cap}，不能再升了。`
                        : `还差 ${Math.max(0, need - current.exp).toLocaleString("en-US")} EXP 升到 Lv.${current.level + 1}，可以从下面的经验池补。`}
                    </p>
                  )}
                </section>

                <section className="card-detail__group">
                  <SectionHead icon="orb" title="经验池">
                    远征累计获得，可分给任意卡
                  </SectionHead>
                  <div className="card-detail__pool">
                    <b className="bk-num card-detail__pool-num">
                      {expPool != null ? expPool.toLocaleString("en-US") : "—"}
                      <small>EXP</small>
                    </b>
                    {!maxed && expRoom > 0 && (expPool ?? 0) > 0 && !listed && (
                      <div className="card-detail__actions">
                        {!canLevel && (
                          <button
                            type="button"
                            className="bk-btn bk-btn--sm bk-btn--main"
                            data-tutorial-id="card-detail-pool-alloc"
                            disabled={busy !== null}
                            onClick={() =>
                              void allocateExp(Math.min(expPool ?? 0, Math.max(1, need - current.exp)))
                            }
                          >
                            {busy === "exp-pool"
                              ? "分配中…"
                              : `补到下一级 (+${Math.min(expPool ?? 0, Math.max(1, need - current.exp)).toLocaleString("en-US")})`}
                          </button>
                        )}
                        <button
                          type="button"
                          className="bk-btn bk-btn--sm"
                          disabled={busy !== null}
                          onClick={() => setPending({ kind: "exp", amount: Math.min(expPool ?? 0, expRoom) })}
                        >
                          {expPool! >= expRoom
                            ? `一次喂到满级 (+${expRoom.toLocaleString("en-US")})`
                            : `全部投入 (+${(expPool ?? 0).toLocaleString("en-US")})`}
                        </button>
                        <div className="card-detail__market-row">
                          <input
                            className="bk-input bk-num"
                            type="number"
                            min={1}
                            max={Math.min(expPool ?? 0, expRoom)}
                            placeholder="自定义"
                            value={expAllocInput}
                            onChange={(event) => setExpAllocInput(event.target.value)}
                            aria-label="自定义分配经验值"
                          />
                          <button
                            type="button"
                            className="bk-btn bk-btn--sm"
                            disabled={busy !== null || !expAllocInput.trim()}
                            onClick={() => void allocateExp(Number(expAllocInput))}
                          >
                            分配
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  {pending?.kind === "exp" && (
                    <ConfirmBar
                      busy={busy !== null}
                      confirmLabel="确认分配"
                      message={`从经验池分 ${pending.amount.toLocaleString("en-US")} EXP 给 ${current.name}（经验池 ${(expPool ?? 0).toLocaleString("en-US")} → ${Math.max(0, (expPool ?? 0) - pending.amount).toLocaleString("en-US")}）。分出去的经验不能直接收回，分解这张卡时会按比例返还到经验池（回收不返还经验池）。`}
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                </section>

                <section className="card-detail__group">
                  <SectionHead icon="sparkle" title="镀闪">
                    {current.foil ? "重抽这张卡的全息特效" : "镀成闪卡，卡面带闪光"}
                  </SectionHead>
                  <div className="card-detail__pool">
                    <span className="card-detail__wallet">
                      <HudIcon name="essence" />
                      <span>闪卡精华</span>
                      <b className="bk-num">{essence ?? "—"}</b>
                      <em>/ 需要 {current.foil ? FOIL_REROLL_COST : FOIL_COST}</em>
                    </span>
                    <button
                      type="button"
                      className="bk-btn"
                      onClick={() => setPending({ kind: current.foil ? "reroll" : "foil" })}
                      disabled={busy !== null || (essence ?? 0) < (current.foil ? FOIL_REROLL_COST : FOIL_COST)}
                    >
                      <HudIcon name="sparkle" />
                      {current.foil ? `重抽特效 · ${FOIL_REROLL_COST}` : `精华镀闪 · ${FOIL_COST}`}
                    </button>
                  </div>
                  {!current.foil && (
                    <p className="bk-note">精华只来自分解闪卡，用于镀闪和重抽特效。</p>
                  )}
                  {pending?.kind === "reroll" && (
                    <ConfirmBar
                      busy={busy !== null}
                      confirmLabel="确认重抽"
                      message={`消耗 ${FOIL_REROLL_COST} 闪卡精华（${(essence ?? 0).toLocaleString("en-US")} → ${Math.max(0, (essence ?? 0) - FOIL_REROLL_COST).toLocaleString("en-US")}），给 ${current.name} 随机换一种全息特效。只改外观，抽到哪种算哪种。`}
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                  {pending?.kind === "foil" && (
                    <ConfirmBar
                      busy={busy !== null}
                      confirmLabel="确认镀闪"
                      message={`消耗 ${FOIL_COST} 闪卡精华（${(essence ?? 0).toLocaleString("en-US")} → ${Math.max(0, (essence ?? 0) - FOIL_COST).toLocaleString("en-US")}），把 ${current.name} 镀成闪卡。镀闪后不能撤销。`}
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                </section>
                {userId && (
                  <section className="card-detail__group">
                    <SectionHead icon="sparkle" title="MOD 芯片" />
                    <ModChipPanel
                      userId={userId}
                      userCardId={current.userCardId}
                      onChanged={() => {
                        retry()
                        onChanged?.()
                      }}
                    />
                  </section>
                )}
              </>
            )}

            {!readOnly && tab === "stars" && (
              <>
                <section className="card-detail__group">
                  <SectionHead icon="star" title="命座">
                    <b className="bk-num">{current.constellation}</b> / {conCap}
                  </SectionHead>
                  <ol className="card-detail__stars" aria-label={`命座 ${current.constellation} / ${conCap}`}>
                    {Array.from({ length: conCap }, (_, i) => (
                      <li
                        key={i}
                        className={
                          i < current.constellation ? "is-on" : i === current.constellation ? "is-next" : undefined
                        }
                      >
                        <HudIcon name="star" />
                      </li>
                    ))}
                  </ol>
                  {current.constellation >= conCap ? (
                    <p className="bk-note">命座已满。</p>
                  ) : (
                    <>
                      <div className="card-detail__preview">
                        <span>升到 {current.constellation + 1} 命</span>
                        <b className="bk-num">{bp.toLocaleString("en-US")}</b>
                        <HudIcon name="arrow-right" />
                        <b className="bk-num is-up">{nextStarBp.toLocaleString("en-US")}</b>
                        {!hero && <em>战力 +{Math.round(CONSTELLATION_BONUS[current.rarity] * 100)}% / 命</em>}
                      </div>
                      {hero && (
                        <p className="bk-note">
                          本体卡升命座消耗 1 张镜像卡，同时触发一次共鸣，随机加一项属性。每张镜像卡只能共鸣一次。
                        </p>
                      )}
                    </>
                  )}
                  {current.constellation < conCap && (
                    <div className="card-detail__actions">
                      <button
                        type="button"
                        className="bk-btn bk-btn--main"
                        onClick={() => {
                          if (hero) setMirrorPickerOpen((open) => !open)
                          else setPending({ kind: "ascend" })
                        }}
                        disabled={!canAscend || busy !== null}
                      >
                        <HudIcon name="star" />
                        {busy === "ascend"
                          ? "升命中…"
                          : hero && mirrorPickerOpen
                            ? "收起镜像卡"
                            : `升命座 ${current.constellation} → ${current.constellation + 1}`}
                      </button>
                      <span className="card-detail__fuel">
                        {hero
                          ? `可用镜像卡 ${availableMirrors.length} 张`
                          : fuelLoadFailed
                            ? "同名卡读取失败，点上方「重试」"
                            : `消耗 1 张同名卡 · 持有 ${sameCardFuel} 张`}
                      </span>
                    </div>
                  )}
                  {hero && mirrorPickerOpen && current.constellation < conCap && (
                    <div className="card-detail__mirror-picker">
                      <div className="card-detail__resonance-head">
                        <span>选一张镜像卡消耗（同时触发共鸣）</span>
                      </div>
                      {mirrorCards.length === 0 ? (
                        <p className="card-detail__resonance-empty">背包/卡册里还没有镜像卡。</p>
                      ) : (
                        <div className="card-detail__mirror-list">
                          {mirrorCards.map((m) => {
                            const alreadyUsed = resonatedSources.has(m.id)
                            return (
                              <button
                                key={m.userCardId}
                                type="button"
                                className="bk-btn bk-btn--sm"
                                disabled={alreadyUsed || busy !== null}
                                title={alreadyUsed ? "该镜像卡已提供过共鸣" : `消耗 ${m.name} 升命座`}
                                onClick={() => setPending({ kind: "ascend", material: m })}
                              >
                                {m.name} · {rarityName(m.rarity, getLocale())} Lv.{m.level}
                                {alreadyUsed ? "（已共鸣）" : ""}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  {pending?.kind === "ascend" && (
                    <ConfirmBar
                      busy={busy !== null}
                      confirmLabel="确认升命座"
                      message={
                        pending.material
                          ? `升命座：消耗镜像卡「${pending.material.name}」（Lv.${pending.material.level}），${current.name} 的命座 ${current.constellation} → ${current.constellation + 1}，并触发共鸣。消耗的卡不会返还。`
                          : `升命座：消耗 1 张同名卡（还剩 ${sameCardFuel} 张），${current.name} 的命座 ${current.constellation} → ${current.constellation + 1}。消耗的卡不会返还。`
                      }
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                </section>

                {hero && resonance && (
                  <section className="card-detail__group card-detail__resonance">
                    <SectionHead icon="link" title="本体共鸣">
                      <b className="bk-num">{resonance.summary.totalSlots}</b> / {RESONANCE_TOTAL_CAP}
                    </SectionHead>
                    <div className="card-detail__resonance-grid">
                      {RESONANCE_ATTRIBUTES.map((attr) => {
                        const bp = resonance.summary.totalBpByAttr[attr]
                        const cnt = resonance.summary.countsByAttr[attr]
                        return (
                          <div key={attr} className="card-detail__resonance-stat">
                            <span>{attr}</span>
                            <b className="bk-num">+{(bp / 100).toFixed(1)}%</b>
                            <em>
                              {cnt}/{RESONANCE_ATTR_CAP}
                            </em>
                          </div>
                        )
                      })}
                    </div>
                    {resonance.records.length > 0 ? (
                      <ul className="card-detail__resonance-list">
                        {resonance.records.map((rec) => (
                          <li key={rec.slot}>
                            <span>#{rec.slot}</span>
                            <b>{rec.sourceCardId}</b>
                            <em className="bk-num">
                              +{(rec.valueBp / 100).toFixed(1)}% {rec.attribute}
                            </em>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="card-detail__resonance-empty">
                        尚无共鸣记录，升命座吞噬镜像卡可获得属性加成。
                      </p>
                    )}
                  </section>
                )}
              </>
            )}

            {(readOnly || tab === "skills") && (
              <section className="card-detail__group card-detail__skills" data-tutorial-id="card-detail-skills">
                <SectionHead icon="bolt" title="技能">
                  {!readOnly && !hero && rerollInfo && (
                    <span className="card-detail__reroll-pity">
                      {rerollInfo.selectReady ? (
                        <>
                          <HudIcon name="star" aria-hidden />
                          已触发逢 {rerollInfo.pityInterval} 自选
                        </>
                      ) : (
                        `洗技能保底 ${rerollInfo.skillRerollCount}/${rerollInfo.pityInterval - 1}`
                      )}
                      {" · "}
                      {rerollInfo.cost.shards} {rarityName(current.rarity, getLocale())} 碎片 + {rerollInfo.cost.coins} 金币
                    </span>
                  )}
                </SectionHead>
                {!readOnly && !hero && (
                  <div className="card-detail__wallet">
                    <HudIcon name="gem" />
                    <span>{rarityName(current.rarity, getLocale())} 碎片</span>
                    <b className="bk-num">{items ? ownShardCount : "—"}</b>
                    <em>洗技能消耗；分解同品质的卡获得</em>
                  </div>
                )}
                {face.skills.map((skill, i) => {
                  const def = skillById(skill.id)
                  const descText = def ? describeSkill(def) : ""
                  const canReroll = !readOnly && !hero && rerollInfo && rerollInfo.candidates.length > 0
                  const isPicking = selectingSlot === i && rerollInfo?.selectReady
                  return (
                    <div
                      className="card-detail__skill"
                      key={`${skill.id}-${i}`}
                      style={
                        {
                          "--el": ELEMENT_COLOR[skill.element],
                          "--el-ink": ELEMENT_INK[skill.element],
                        } as CSSProperties
                      }
                    >
                      <div className="card-detail__skill-head">
                        <span className="card-detail__element" title={`${ELEMENT_LABEL[skill.element]}属性`}>
                          <ElementGlyph element={skill.element} />
                        </span>
                        <b>{skill.name}</b>
                        <span className="card-detail__cost">
                          {ELEMENT_LABEL[skill.element]} · {skill.passive ? "被动" : `主动 ${skill.ap} AP`}
                        </span>
                        {canReroll && (
                          <button
                            type="button"
                            className={`bk-btn bk-btn--sm ${rerollInfo.selectReady ? "bk-btn--main" : "bk-btn--ghost"}`}
                            disabled={busy !== null || listed}
                            title={listed ? "已上架市场的卡不能洗技能" : undefined}
                            onClick={() => {
                              if (rerollInfo.selectReady) {
                                setSelectingSlot(isPicking ? null : i)
                              } else {
                                void doReroll(i)
                              }
                            }}
                          >
                            {busy === `reroll-${i}`
                              ? "洗技能中…"
                              : rerollInfo.selectReady
                                ? isPicking
                                  ? "收起自选"
                                  : "自选替换"
                                : "重洗"}
                          </button>
                        )}
                      </div>
                      {descText && <p className="card-detail__skill-desc">{descText}</p>}
                      {isPicking && rerollInfo && (
                        <div className="card-detail__reroll-pool">
                          {rerollInfo.candidates.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              className="card-detail__reroll-opt"
                              style={
                                {
                                  "--el": ELEMENT_COLOR[cand.element],
                                  "--el-ink": ELEMENT_INK[cand.element],
                                } as CSSProperties
                              }
                              disabled={busy !== null}
                              onClick={() => void doReroll(i, cand.id)}
                            >
                              <div className="card-detail__reroll-opt-top">
                                <span className="card-detail__element" title={`${ELEMENT_LABEL[cand.element]}属性`}>
                                  <ElementGlyph element={cand.element} />
                                </span>
                                <b>{cand.name}</b>
                                <span className="card-detail__cost">
                                  {ELEMENT_LABEL[cand.element]} · {cand.passive ? "被动" : `主动 ${cand.ap} AP`}
                                </span>
                              </div>
                              {cand.desc && <p>{cand.desc}</p>}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
                {!readOnly && (hero || listed) && (
                  <p className="bk-note">
                    {hero ? "本体卡的技能由问卷决定，不能洗技能。" : "已上架市场的卡不能洗技能，下架后才能洗。"}
                  </p>
                )}
              </section>
            )}

            {!readOnly && tab === "manage" && !hero && (
              <>
                <section className="card-detail__group card-detail__market">
                  <SectionHead icon="market" title="上架市场">
                    <HudIcon name="coin" />
                    <b className="bk-num">{coins != null ? coins.toLocaleString("en-US") : "—"}</b> 金币
                  </SectionHead>
                  {marketUnlocked ? (
                    <>
                      <div className="card-detail__market-row">
                        <input
                          className="bk-input bk-num"
                          type="number"
                          min={1}
                          max={MARKET_MAX_PRICE}
                          value={price}
                          onChange={(event) => setPrice(event.target.value)}
                          aria-label="上架价格"
                        />
                        <span>金币</span>
                        <button
                          type="button"
                          className="bk-btn"
                          onClick={askList}
                          disabled={busy !== null || listed}
                        >
                          {busy === "list" ? "上架中…" : listed ? "已上架" : "上架市场"}
                        </button>
                      </div>
                      {pending?.kind === "list" && (
                        <ConfirmBar
                          busy={busy !== null}
                          confirmLabel="确认上架"
                          message={`以 ${pending.value.toLocaleString("en-US")} 金币上架 ${current.name}？上架后其他玩家可以直接买下，你可以随时下架。`}
                          onCancel={() => setPending(null)}
                          onConfirm={confirmPending}
                        />
                      )}
                      <p className="bk-note">{listingNote}</p>
                    </>
                  ) : (
                    <p className="bk-note">{lockHintOf("market", progress)}，现在不能上架。</p>
                  )}
                </section>

                <section className="card-detail__group card-detail__dispose">
                  <SectionHead icon="trash" title="分解" />
                  <div className="card-detail__actions">
                    <button
                      type="button"
                      className="bk-btn bk-btn--danger"
                      onClick={() => setPending({ kind: "dismantle" })}
                      disabled={busy !== null || listed}
                      title={listed ? "已上架市场的卡不能分解" : undefined}
                    >
                      <LuTrash2 size={14} aria-hidden />
                      {busy === "dismantle" ? "分解中…" : `分解此卡 · 得 ${SHARDS_PER_DISMANTLE} 个${rarityName(current.rarity, getLocale())}碎片`}
                    </button>
                  </div>
                  {pending?.kind === "dismantle" && (
                    <ConfirmBar
                      danger
                      busy={busy !== null}
                      confirmLabel="确认分解"
                      message={`分解这张 ${current.name}？获得 ${SHARDS_PER_DISMANTLE} 个 ${rarityName(current.rarity, getLocale())} 碎片${dismantleExp > 0 ? ` + ${dismantleExp.toLocaleString("en-US")} 经验池` : ""}${dismantleEssence > 0 ? ` + ${dismantleEssence} 精华` : ""}，卡会消失。`}
                      onCancel={() => setPending(null)}
                      onConfirm={confirmPending}
                    />
                  )}
                  <p className="bk-note">
                    分解得到 {SHARDS_PER_DISMANTLE} 个{rarityName(current.rarity, getLocale())}
                    碎片，碎片用于洗技能，洗技能要消耗同品质碎片。闪卡另给精华，精华只用于镀闪。已投入的经验按比例返还到经验池。
                  </p>
                </section>
              </>
            )}

            {(readOnly || tab === "manage") && (
              <section className="card-detail__group card-detail__profile">
                <SectionHead icon="user" title="osu! 资料" />
                <dl className="card-detail__meta">
                  {current.country && (
                    <div>
                      <dt>国家 / 地区</dt>
                      <dd>{current.country}</dd>
                    </div>
                  )}
                  {current.globalRank != null && (
                    <div>
                      <dt>全球排名</dt>
                      <dd className="bk-num">#{current.globalRank.toLocaleString("en-US")}</dd>
                    </div>
                  )}
                  {current.pp != null && (
                    <div>
                      <dt>表现分</dt>
                      <dd className="bk-num">{Math.round(Number(current.pp)).toLocaleString("en-US")} pp</dd>
                    </div>
                  )}
                </dl>
                {current.profileUrl && (
                  <a
                    className="bk-btn bk-btn--ghost card-detail__link"
                    href={current.profileUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    查看 osu! 主页
                    <HudIcon name="external" />
                  </a>
                )}
                {(readOnly || hero) && (
                <p className="bk-note">
                  {readOnly
                    ? "图鉴数据 · 基础数值（Lv.1 / 0 命座），实际养成的卡面以卡册为准。"
                    : "本体卡绑定在你的账号上，不能上架或分解。"}
                </p>
                )}
              </section>
            )}
          </div>
          {/* 关闭键挂在信息面板里：图鉴的面板矮、上下居中时也贴在面板右上角。
              放在最后，不打乱面板子元素的入场顺序 */}
          <button
            type="button"
            className={hud ? "card-detail__close hud-icon-btn" : "card-detail__close"}
            onClick={close}
            aria-label="关闭"
          >
            {hud ? <HudIcon name="close" /> : "×"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
