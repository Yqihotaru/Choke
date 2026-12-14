import { getLocale } from "@/i18n/locale"
import { rarityName } from "@/i18n/rarity"
import { useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { LuTrash2 } from "react-icons/lu"

import { playSfx } from "@/audio/sfx"
import { CardStatsBars } from "./CardStatsBars"
import { ModChipPanel } from "./ModChipPanel"
import { GameCardFace } from "@/card/GameCardFace"
import { ELEMENT_COLOR, ELEMENT_LABEL, JOB_LABEL, formatNo } from "@/card/data"
import { FOIL_COST, FOIL_REROLL_COST, MARKET_MAX_PRICE } from "@/card/economy"
import { SHARDS_PER_DISMANTLE } from "@choke/shared/items"
import { skillById } from "@choke/shared/skills"
import { describeSkill } from "@choke/shared/skill-check"
import { TRAITS } from "@choke/shared/content"
import { isTraitId } from "@choke/shared/traits"
import { RESONANCE_ATTRIBUTES, RESONANCE_ATTR_CAP, RESONANCE_TOTAL_CAP } from "@choke/shared/resonance"

import { lockHintOf } from "@/tutorial/unlocks"

import "@/ui/book.css"
import { ConfirmBar } from "@/desk/shell/ConfirmBar"
import "@/desk/panels/cards/card-detail.css"
import "@/desk/panels/cards/card-detail-fx.css"

import { useCardDetail, type CardDetailProps } from "./useCardDetail"

export function CardDetail(props: CardDetailProps) {
  const { userId, onChanged, readOnly = false } = props
  const [tab, setTab] = useState<"train" | "skills" | "manage">(readOnly ? "skills" : "train")
  const {
    progress, marketUnlocked, listingNote, dialogRef, face, loadFailures, close, hero, cap, conCap,
    need, maxed, canLevel, btCoins, ownShardCount, sameCardFuel, resonatedSources,
    availableMirrors, canAscend, expPct, expRoom, dismantleEssence, dismantleExp, bp, levelUp, allocateExp,
    doReroll, enhance, reroll, askList, confirmPending, current, busy, message,
    pending, listed, essence, expPool, expAllocInput, items, coins, rerollInfo, fuelLoadFailed,
    resonance, mirrorCards, mirrorPickerOpen, selectingSlot, price, isClosing, setPending,
    setExpAllocInput, retry, setMirrorPickerOpen, setSelectingSlot, setPrice,
  } = useCardDetail(props)

  return createPortal(
    <div
      className={`card-detail${isClosing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={current.name}
      ref={dialogRef}
      onClick={close}
    >
      <div className="card-detail__panel" data-light onClick={(event) => event.stopPropagation()}>
        <button type="button" className="card-detail__close" onClick={close} aria-label="关闭">
          ×
        </button>

        <div className="card-detail__face">
          <GameCardFace card={face} />
        </div>

        <div className="card-detail__info">
          <div className="card-detail__eyebrow">
            {rarityName(current.rarity, getLocale())} · {JOB_LABEL[current.job]}
            {current.foil ? " · ✦ FLASH" : ""}
            {current.uuid && (
              <button
                type="button"
                className="bk-btn bk-btn--sm"
                style={{ marginLeft: "auto" }}
                onClick={() => {
                  window.open(`/cards/${current.uuid}`, "_blank", "noopener,noreferrer")
                }}
              >
                完整详情 / 养成 ↗
              </button>
            )}
          </div>
          <h2 className="card-detail__name">{current.name}</h2>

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
            {readOnly ? (
              <>
                <div className="bk-stat">
                  <span>品质</span>
                  <b>{rarityName(current.rarity, getLocale())}</b>
                </div>
                <div className="bk-stat">
                  <span>战力</span>
                  <b>{bp.toLocaleString("en-US")}</b>
                </div>
                <div className="bk-stat">
                  <span>图鉴编号</span>
                  <b>{formatNo(current.no, current.total).replace("/", " / ")}</b>
                </div>
              </>
            ) : (
              <>
                <div className="bk-stat">
                  <span>等级</span>
                  <b>
                    Lv.{current.level} / {cap}
                  </b>
                </div>
                <div className="bk-stat">
                  <span>命座</span>
                  <b>
                    {current.constellation} / {conCap}
                  </b>
                </div>
                <div className="bk-stat">
                  <span>战力</span>
                  <b>{bp.toLocaleString("en-US")}</b>
                </div>
              </>
            )}
          </div>

          <CardStatsBars face={face} chips={current.chips ?? []} compact />

          {!readOnly && (
            <div className="card-detail__tabs" role="tablist" aria-label="卡牌操作分区">
              <button
                type="button"
                role="tab"
                className="card-detail__tab"
                aria-selected={tab === "train"}
                onClick={() => {
                  playSfx("tick")
                  setTab("train")
                }}
              >
                养成
                <small>
                  Lv.{current.level}/{cap}
                </small>
              </button>
              <button
                type="button"
                role="tab"
                className="card-detail__tab"
                aria-selected={tab === "skills"}
                onClick={() => {
                  playSfx("tick")
                  setTab("skills")
                }}
              >
                技能{rerollInfo?.selectReady ? " ★" : ""}
                <small>{face.skills.length} 个</small>
              </button>
              <button
                type="button"
                role="tab"
                className="card-detail__tab"
                aria-selected={tab === "manage"}
                onClick={() => {
                  playSfx("tick")
                  setTab("manage")
                }}
              >
                交易 / 处置
              </button>
            </div>
          )}

          {message && (
            <p
              className={`card-detail__message ${message.error ? "is-error" : ""}`}
              role={message.error ? "alert" : "status"}
            >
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
            <div className="bk-box card-detail__level">
              <div className="card-detail__level-head">
                <span>{maxed ? "MAX LEVEL" : `EXP ${current.exp} / ${need}`}</span>
                <em>{maxed ? "已满级" : `${Math.round(expPct)}%`}</em>
              </div>
              <div className="bk-bar card-detail__exp" style={{ "--p": expPct } as CSSProperties}>
                <i />
              </div>
              <div className="card-detail__actions">
                {canLevel && (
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
                        : `升级 · ${need} EXP`}
                  </button>
                )}
                <button
                  type="button"
                  className="bk-btn"
                  onClick={() => {
                    if (hero) setMirrorPickerOpen((open) => !open)
                    else setPending({ kind: "ascend" })
                  }}
                  disabled={!canAscend || busy !== null}
                  title={
                    hero
                      ? availableMirrors.length > 0
                        ? `选择 1 张镜像卡升命座（可用 ${availableMirrors.length} 张）`
                        : "没有可用的未共鸣镜像卡"
                      : fuelLoadFailed
                        ? "可熔卡读取失败，点上方「重试」"
                        : sameCardFuel > 0
                          ? `消耗 1 张同名卡（剩余 ${sameCardFuel}）`
                          : "没有同名卡"
                  }
                >
                  {busy === "ascend" ? "升命中…" : `升命座 ${current.constellation}/${conCap}`}
                </button>
              </div>
              <div className="card-detail__wallet">
                <span>经验池</span>
                <b className="bk-num">{expPool != null ? expPool.toLocaleString("en-US") : "—"}</b>
                <em>远征累计获得，可自由分给任意卡</em>
              </div>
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
                    onClick={() => void allocateExp(Math.min(expPool ?? 0, expRoom))}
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
              {!hero && (
                <div className="card-detail__wallet">
                  <span>{rarityName(current.rarity, getLocale())} 碎片</span>
                  <b className="bk-num">{items ? ownShardCount : "—"}</b>
                  <em>用于洗技能</em>
                </div>
              )}
              <div className="card-detail__wallet">
                <span>闪卡精华</span>
                <b className="bk-num">{essence ?? "—"}</b>
                <em>只来自分解闪卡，用于镀闪和重抽特效</em>
              </div>
              <div className="card-detail__actions">
                <button
                  type="button"
                  className="bk-btn"
                  onClick={() => void (current.foil ? reroll() : enhance())}
                  disabled={busy !== null || (essence ?? 0) < (current.foil ? FOIL_REROLL_COST : FOIL_COST)}
                >
                  {current.foil ? `重抽全息特效 · ${FOIL_REROLL_COST}` : `精华镀闪 · ${FOIL_COST}`}
                </button>
              </div>
              {hero && resonance && (
                <div className="card-detail__resonance">
                  <div className="card-detail__resonance-head">
                    <span>本体共鸣</span>
                    <b className="bk-num">
                      {resonance.summary.totalSlots}/{RESONANCE_TOTAL_CAP}
                    </b>
                  </div>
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
                </div>
              )}
              {hero && mirrorPickerOpen && current.constellation < conCap && (
                <div className="card-detail__mirror-picker">
                  <div className="card-detail__resonance-head">
                    <span>选择消耗的镜像卡（同时触发共鸣）</span>
                    <button
                      type="button"
                      className="bk-btn bk-btn--sm"
                      onClick={() => setMirrorPickerOpen(false)}
                    >
                      收起
                    </button>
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
            </div>
          )}

          {!readOnly && userId && tab === "manage" && (
            <ModChipPanel userId={userId} userCardId={current.userCardId} onChanged={onChanged} />
          )}

          {!readOnly && tab === "manage" && !hero && (
            <div className="card-detail__market">
              <div className="bk-label">市场 · 金币 {coins ?? "—"}</div>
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
            </div>
          )}

          {(readOnly || tab === "manage") && (
            <div className="card-detail__meta">
              <span>ID: {formatNo(current.no, current.total).replace("/", " / ")}</span>
              {current.country && <span>{current.country}</span>}
              {current.globalRank != null && <span>#{current.globalRank}</span>}
              {current.pp != null && (
                <span>{Math.round(Number(current.pp)).toLocaleString("en-US")}pp</span>
              )}
            </div>
          )}

          {(readOnly || tab === "skills") && (
            <div className="card-detail__skills" data-tutorial-id="card-detail-skills">
              <div className="card-detail__reroll-head">
                <div className="bk-label">技能</div>
                {!readOnly && !hero && rerollInfo && (
                  <span className="card-detail__reroll-pity">
                    {rerollInfo.selectReady
                      ? `★ 已触发逢 ${rerollInfo.pityInterval} 自选`
                      : `洗技能保底 ${rerollInfo.skillRerollCount}/${rerollInfo.pityInterval - 1}`}
                    {" · "}
                    {rerollInfo.cost.shards} {rarityName(current.rarity, getLocale())} 碎片 + {rerollInfo.cost.coins} 金币
                  </span>
                )}
              </div>
              {face.skills.map((skill, i) => {
                const def = skillById(skill.id)
                const descText = def ? describeSkill(def) : ""
                const canReroll = !readOnly && !hero && rerollInfo && rerollInfo.candidates.length > 0
                const isPicking = selectingSlot === i && rerollInfo?.selectReady
                return (
                  <div
                    className="card-detail__skill"
                    key={`${skill.id}-${i}`}
                    style={{ "--el": ELEMENT_COLOR[skill.element] } as CSSProperties}
                  >
                    <div className="card-detail__skill-head">
                      <span
                        className="card-detail__element"
                        style={{ "--el": ELEMENT_COLOR[skill.element] } as CSSProperties}
                        title={ELEMENT_LABEL[skill.element]}
                      >
                        {ELEMENT_LABEL[skill.element]}
                      </span>
                      <b>{skill.name}</b>
                      <span className="card-detail__cost">
                        {skill.passive ? "被动" : `主动 · ${skill.ap} AP`}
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
                            disabled={busy !== null}
                            onClick={() => void doReroll(i, cand.id)}
                          >
                            <div className="card-detail__reroll-opt-top">
                              <span
                                className="card-detail__element"
                                style={{ "--el": ELEMENT_COLOR[cand.element] } as CSSProperties}
                              >
                                {ELEMENT_LABEL[cand.element]}
                              </span>
                              <b>{cand.name}</b>
                              <span className="card-detail__cost">
                                {cand.passive ? "被动" : `主动 · ${cand.ap} AP`}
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
            </div>
          )}

          {!readOnly && tab === "manage" && !hero && (
            <div className="card-detail__dispose">
              <div className="bk-label">处置</div>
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
            </div>
          )}

          {(readOnly || tab === "manage") && (
            <p className="bk-note">
              {readOnly
                ? "图鉴数据 · 基础数值（Lv.1 / 0 命座），实际养成的卡面以卡册为准。"
                : `分解得到 ${SHARDS_PER_DISMANTLE} 个${rarityName(current.rarity, getLocale())}碎片，碎片用于洗技能，洗技能要消耗同品质碎片。闪卡另给精华，精华只用于镀闪。已投入的经验按比例返还到经验池。`}
            </p>
          )}

          {(readOnly || tab === "manage") && current.profileUrl && (
            <a className="bk-btn bk-btn--ghost card-detail__link" href={current.profileUrl} target="_blank" rel="noreferrer">
              查看 osu! 主页
              <i aria-hidden>›</i>
            </a>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
