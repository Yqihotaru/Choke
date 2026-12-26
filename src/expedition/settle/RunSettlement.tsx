import { useEffect, useId, useMemo, type CSSProperties } from "react"
import type { IconType } from "react-icons"
import { FiCheck, FiRotateCcw } from "react-icons/fi"
import { GiCardRandom, GiLaurelCrown, GiRoundStar, GiTwoCoins, GiUpgrade } from "react-icons/gi"

import { playSfx } from "@/audio/sfx"
import { SettleAvatar, SettleFrame } from "@/battle/result/SettleFrame"
import { at } from "@/battle/result/timing"
import { ChapterBackdropSvg } from "@/expedition/ChapterBackdropSvg"
import { chapterBackdropOf } from "@/expedition/chapterThemes"
import { lineLabel, rewardLines, rewardText } from "@/flat/ui/Rewards"
import type { Translate } from "@/i18n/labels"
import { useT } from "@/i18n/messages"
import { count, LINE_COLOR, LINE_ICON } from "@/ui/rewards"
import type { Reward } from "@choke/shared/expedition/content"
import { mapStarTier } from "@choke/shared/expedition/loot"

import { computeProgress } from "./cardProgress"
import type { RunRecap } from "./recap"
import "./run-settlement.css"

/** 各块亮起的时刻（毫秒），整套约 2 秒 */
const TIMING = { stars: 350, starGap: 150, chips: 750, goals: 800, loot: 950, cards: 1450, step: 55 }

/**
 * 整趟远征的总结算，扁平和桌面共用；两边只差 skin（颜色）。
 * 铺满视口一屏看全：上面成绩，中间通关目标和奖励，下面每张卡的经验。
 */
export function RunSettlement({
  recap,
  skin,
  onAgain,
  onDone,
}: {
  recap: RunRecap
  skin: "flat" | "desk"
  /** 去同一张图的准备页；这张图现在不能出发就不传 */
  onAgain?: () => void
  onDone: () => void
}) {
  const t = useT()
  const id = useId()
  const { result } = recap
  const cells = rewardCells(result.rewards, t)
  const gainedExp = result.rewards.cardExp ?? 0
  const cards = useMemo(
    () => (gainedExp > 0 ? computeProgress(recap.pool, gainedExp).sort((a, b) => b.levelsGained - a.levelsGained) : []),
    [recap.pool, gainedExp],
  )
  const ready = cards.filter((card) => card.levelsGained > 0).length
  const tier = result.maxStars > 0 ? mapStarTier(result.stars, result.maxStars) : null
  const time = result.end === "expired" ? null : durationText(recap.startedAt, recap.settledAt, t)
  const metGoals = result.objectives.filter((goal) => goal.met).length

  useEffect(() => {
    playSfx(result.end === "cleared" ? "success" : "tick")
  }, [result.end])
  const canLevelUp = ready > 0
  useEffect(() => {
    if (!canLevelUp) return
    const timer = window.setTimeout(() => playSfx("levelup"), TIMING.cards)
    return () => window.clearTimeout(timer)
  }, [canLevelUp])

  const summary = [tier === null ? "" : t("exp.stars.aria", { got: tier, total: 3 }), rewardText(rewardLines(result.rewards))]
    .filter(Boolean)
    .join(t("common.listSep"))

  return (
    <SettleFrame
      className="xp-settlement rs"
      tone={result.end}
      skin={skin}
      labelledBy={`${id}-title`}
      image={recap.background}
      fallback={<ChapterBackdropSvg {...chapterBackdropOf(recap.mapId, recap.mapKind)} />}
    >
      <p id={`${id}-sum`} className="sr-only">
        {summary || t(`settle.empty.${result.end}`)}
      </p>
      <div className="rs-body" data-dense={cells.length > 8 || cards.length > 7 || undefined}>
        <header className="rs-head">
          <div>
            <p className="st-sub st-up">{recap.mapName}</p>
            <h1 id={`${id}-title`} className="st-title st-slide" style={at(80)}>
              {t(`settle.title.${result.end}`)}
            </h1>
          </div>
          <div className="rs-score" data-tutorial-id="settle-score">
            {tier !== null && (
              <span className="rs-stars" role="img" aria-label={t("exp.stars.aria", { got: tier, total: 3 })}>
                {[0, 1, 2].map((i) => (
                  <i
                    key={i}
                    className={i < tier ? "st-pop" : undefined}
                    data-on={i < tier || undefined}
                    style={at(TIMING.stars + i * TIMING.starGap)}
                    aria-hidden
                  >
                    <GiRoundStar />
                  </i>
                ))}
              </span>
            )}
            <ul className="rs-chips st-up" style={at(TIMING.chips)}>
              {result.maxStars > 0 && <li>{t("settle.battleStars", { got: result.stars, max: result.maxStars })}</li>}
              {result.tier > 0 && <li>{t("settle.threat", { tier: result.tier })}</li>}
              {time && <li>{t("settle.time", { time })}</li>}
            </ul>
          </div>
        </header>

        <div className="rs-mid">
          {result.objectives.length > 0 && (
            <section className="rs-goals st-panel st-up" style={at(TIMING.goals)}>
              <h2 className="st-h">
                {t("settle.objectives")}
                <span>
                  {metGoals} / {result.objectives.length}
                </span>
              </h2>
              <ul>
                {result.objectives.map((goal, i) => (
                  <li key={goal.text} className="st-up" data-met={goal.met || undefined} style={at(TIMING.goals + (i + 1) * 80)}>
                    <i role="img" aria-label={t(goal.met ? "settle.met" : "settle.unmet")}>
                      {goal.met && <FiCheck aria-hidden />}
                    </i>
                    <span>{goal.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="rs-loot st-panel st-up" data-tutorial-id="settle-rewards" style={at(TIMING.loot)}>
            <h2 className="st-h">
              {t("settle.loot")}
              {result.viaMail && cells.length > 0 && <span>{t("settle.mailed")}</span>}
            </h2>
            {cells.length > 0 ? (
              <ul data-many={cells.length > 8 || undefined} style={columns(cells.length, 4, 5)}>
                {cells.map(({ key, label, value, color, rare, Icon }, i) => (
                  <li
                    key={key}
                    className="st-up"
                    data-rare={rare || undefined}
                    style={{ ...at(TIMING.loot + 80 + i * TIMING.step), "--c": color } as CSSProperties}
                  >
                    <Icon aria-hidden />
                    <span>{label}</span>
                    <b>{value}</b>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rs-empty">{t(`settle.empty.${result.end}`)}</p>
            )}
          </section>
        </div>

        {cards.length > 0 && (
          <section className="rs-cards st-panel st-up" style={at(TIMING.cards)}>
            <h2 className="st-h">
              {t("settle.cards")}
              <span>{t(ready > 0 ? "settle.cardsReady" : "settle.cardsEach", { n: count(gainedExp), cards: ready })}</span>
            </h2>
            <ul data-many={cards.length > 8 || undefined} style={columns(cards.length, 7, 7)}>
              {cards.map(({ card, afterLevel, afterPct, levelsGained }, i) => {
                const start = TIMING.cards + 60 + i * 30
                return (
                  <li key={card.userCardId} className="st-up" data-up={levelsGained > 0 || undefined} title={card.face.name} style={at(start)}>
                    <SettleAvatar face={card.face} />
                    <span className="sr-only">
                      {card.face.name} Lv.{card.face.level}
                    </span>
                    <b aria-hidden>
                      <span>Lv.</span>
                      {card.face.level}
                      {/* 只在手机上显示，代替下面那行「可升到」；读屏仍读那行 */}
                      {levelsGained > 0 && <em>→{afterLevel}</em>}
                    </b>
                    <small>{levelsGained > 0 && t("settle.upTo", { lv: afterLevel })}</small>
                    <u aria-hidden>
                      <i className="st-grow" style={{ ...at(start + 100), width: `${afterPct}%` }} />
                    </u>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>

      <footer className="rs-foot st-fade">
        {onAgain && (
          <button type="button" className="st-btn" onClick={onAgain}>
            <FiRotateCcw aria-hidden />
            {t("settle.again")}
          </button>
        )}
        <button
          type="button"
          className="st-btn st-btn--main"
          data-primary
          data-tutorial-id="settle-done"
          // 桌面收起结算时自己会播翻页声
          data-sfx={skin === "desk" ? "none" : undefined}
          aria-describedby={`${id}-title ${id}-sum`}
          onClick={onDone}
        >
          {t(cells.length > 0 ? "settle.collect" : "settle.leave")}
        </button>
      </footer>
    </SettleFrame>
  )
}

/** 手机上的列数：一行放得下就排满一行，放不下就分两行、每行尽量一样多，最多 max 列 */
const columns = (n: number, oneRow: number, max: number) =>
  ({ "--cols": n <= oneRow ? n : Math.min(max, Math.ceil(n / 2)) }) as CSSProperties

interface RewardCell {
  key: string
  label: string
  value: string
  color: string
  Icon: IconType
  /** 卡包和卡牌描亮一圈，排最前 */
  rare?: boolean
}

function rewardCells(reward: Reward, t: Translate): RewardCell[] {
  const rest = rewardLines({ ...reward, coins: undefined, expPool: undefined, cardExp: undefined, playerExp: undefined }).map(
    (line, i): RewardCell => ({
      key: `${line.kind}-${i}`,
      label: lineLabel(line),
      value: line.kind === "essence" ? count(line.count) : `×${count(line.count)}`,
      color: LINE_COLOR[line.kind],
      Icon: LINE_ICON[line.kind],
      rare: line.kind === "pack" || line.kind === "card",
    }),
  )
  const amounts: [string, string, number | undefined, string, IconType][] = [
    ["coins", t("fight.lootCoins"), reward.coins, LINE_COLOR.coins, GiTwoCoins],
    ["expPool", t("fight.lootExpPool"), reward.expPool, "#38bdf8", GiUpgrade],
    ["cardExp", t("fight.lootCardExp"), reward.cardExp, "#ff66aa", GiCardRandom],
    ["playerExp", t("settle.playerExp"), reward.playerExp, LINE_COLOR.playerExp, GiLaurelCrown],
  ]
  return [
    ...rest.filter((cell) => cell.rare),
    ...amounts.flatMap(([key, label, n, color, Icon]) => (n ? [{ key, label, value: count(n), color, Icon }] : [])),
    ...rest.filter((cell) => !cell.rare),
  ]
}

/** 出发到结算用了多久；时间拿不到或对不上时返回 null */
function durationText(startedAt: string, settledAt: number, t: Translate): string | null {
  const minutes = Math.round((settledAt - Date.parse(startedAt)) / 60_000)
  if (!Number.isFinite(minutes) || minutes < 0) return null
  if (minutes < 60) return t("settle.time.m", { m: Math.max(1, minutes) })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t("settle.time.hm", { h: hours, m: minutes % 60 })
  return t("settle.time.dh", { d: Math.floor(hours / 24), h: hours % 24 })
}

