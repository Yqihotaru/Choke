import { useId, type CSSProperties } from "react"
import { FiArrowRight, FiRefreshCw, FiRotateCcw } from "react-icons/fi"
import { GiCardRandom, GiRoundStar, GiTwoCoins, GiUpgrade } from "react-icons/gi"

import { playSfx } from "@/audio/sfx"
import { ElementGlyph } from "@/card/CardFace"
import { battlePower, ELEMENT_COLOR } from "@/card/data"
import { GameCardFace } from "@/card/GameCardFace"
import { cardElementsOf } from "@/expedition/metrics"
import { lineLabel, rewardLines, rewardText } from "@/flat/ui/Rewards"
import { elementName, type Translate } from "@/i18n/labels"
import { useT } from "@/i18n/messages"
import { count, LINE_COLOR, LINE_ICON } from "@/ui/rewards"
import type { StarCondition } from "@choke/shared/battle/content"
import { evaluateStars } from "@choke/shared/battle/stars"
import type { BattleState } from "@choke/shared/battle/types"
import type { Reward } from "@choke/shared/expedition/content"
import type { Element } from "@choke/shared/types"

import { SettleAvatar, SettleFrame } from "./SettleFrame"
import type { BattleTally } from "./tally"
import { at, RESULT_STAR_DELAY, RESULT_STAR_GAP } from "./timing"
import "./battle-result.css"

const MAX_ROWS = 7
/** 失败时最多摆几张能打弱点的替补 */
const MAX_COUNTERS = 2

export interface PracticeActions {
  kind: "practice"
  onAgain: () => void
  back: { href: string; label: string }
}

export interface ExpeditionActions {
  kind: "expedition"
  /** 重打 / 重试本战：同一个种子从头来 */
  onRetry: () => void
  /** 重试并回到选人页 */
  onChangeLineup: () => void
  onContinue: () => void
  onSettle: () => void
  onAbandon: () => void
}

/** 战果有没有存到服务端。没存好之前，除了「放弃远征」都不能按 */
export type ResultSync =
  | { state: "saved" }
  | { state: "saving" }
  | {
      state: "failed"
      message: string
      /** 还有操作没传上去时才给 */
      onRetryUpload?: () => void
      /** 结算层盖住了舞台自己的退出按钮，出错时得留一条路 */
      onLeave: () => void
    }

export interface BattleResultProps {
  /** 已经分出胜负的终局 */
  battle: BattleState
  tally: BattleTally
  /** encounter.background */
  background?: string
  skin?: "flat" | "desk"
  /** 本场掉落和本趟累计；练习战不传 */
  reward?: { loot: Reward; pending: Reward }
  sync?: ResultSync
  /** 有请求在路上，所有按钮先禁用 */
  busy?: boolean
  /** 战果已经存好，但重打之类的请求没成功：只提示，按钮照样能再按 */
  error?: string | null
  playStars?: boolean
  onCovered?: () => void
  actions: PracticeActions | ExpeditionActions
}

const SAVED: ResultSync = { state: "saved" }
const percent = (ratio: number) => `${Math.round(ratio * 100)}%`

/** 经典、新版两套舞台，练习战和远征共用的战斗结算 */
export function BattleResult({ battle, tally, background, skin, reward, sync = SAVED, busy = false, error, playStars = false, onCovered, actions }: BattleResultProps) {
  const t = useT()
  const id = useId()
  const won = battle.phase === "won"
  const rating = won ? evaluateStars(battle) : null
  const locked = busy || sync.state !== "saved"
  const outcome = won ? (battle.enemyFled ? "result.sub.fled" : "result.sub.won") : "result.sub.lost"
  const title = t(won ? "result.won" : "result.lost")

  const summary = [
    rating && rating.stars.length > 0 ? t("exp.stars.aria", { got: rating.count, total: rating.stars.length }) : "",
    won && reward ? rewardText(rewardLines(reward.loot)) : "",
  ]
    .filter(Boolean)
    .join(t("common.listSep"))
  const described = `${id}-title ${id}-sum`

  return (
    <SettleFrame className="br" tone={won ? "won" : "lost"} skin={skin} labelledBy={`${id}-title`} image={background} focusKey={locked} onCovered={onCovered}>
      <p id={`${id}-sum`} className="sr-only">
        {summary}
      </p>
      <div className="br-scroll">
        <div className="br-left">
          <header>
            <p className="st-sub st-up">
              {t(outcome, { name: battle.enemy.name, n: battle.turn })}
              {sync.state === "saving" && <span role="status"> · {t("result.saving")}</span>}
            </p>
            <h1 id={`${id}-title`} className="st-title st-slide" style={at(80)}>
              {title}
            </h1>
          </header>
          {rating ? (
            <>
              <StarRow battle={battle} stars={rating.stars} playStars={playStars} />
              <Mvp tally={tally} />
            </>
          ) : (
            <>
              <EnemyHp battle={battle} />
              <Counters
                battle={battle}
                locked={locked}
                onChangeLineup={actions.kind === "expedition" ? actions.onChangeLineup : undefined}
              />
            </>
          )}
        </div>
        <div className="br-right" data-plain={won && reward ? undefined : true}>
          {won && reward && <Loot {...reward} />}
          <Damage battle={battle} tally={tally} start={won ? 1000 : 500} />
        </div>
      </div>

      <footer className="br-foot st-fade">
        {sync.state === "failed" && (
          <div className="br-alert" role="alert">
            <span>{sync.message}</span>
            {sync.onRetryUpload && (
              <button type="button" className="st-btn" disabled={busy} onClick={sync.onRetryUpload}>
                {t("fight.retryUpload")}
              </button>
            )}
            <button type="button" className="st-btn" disabled={busy} onClick={sync.onLeave}>
              {t("fight.exitLabel")}
            </button>
          </div>
        )}
        {error && sync.state !== "failed" && (
          <div className="br-alert" role="alert">
            <span>{error}</span>
          </div>
        )}
        {actions.kind === "practice" ? (
          <div className="br-row">
            <a className="st-btn" href={actions.back.href}>
              {t("result.back", { name: actions.back.label })}
            </a>
            <button type="button" className="st-btn st-btn--main" data-primary aria-describedby={described} disabled={locked} onClick={actions.onAgain}>
              <FiRotateCcw aria-hidden />
              {t("result.again")}
            </button>
          </div>
        ) : won ? (
          <div className="br-row">
            <button type="button" className="st-btn" disabled={locked} onClick={actions.onRetry}>
              <FiRotateCcw aria-hidden />
              <span className="st-btn__text">
                {t("result.replay")}
                <small>{t("result.replayNote")}</small>
              </span>
            </button>
            <button type="button" className="st-btn st-btn--main" data-primary aria-describedby={described} disabled={locked} onClick={actions.onContinue}>
              {t("fight.continue")}
              <FiArrowRight aria-hidden />
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="st-btn st-btn--main st-btn--big" data-primary aria-describedby={described} disabled={locked} onClick={actions.onRetry}>
              <FiRotateCcw aria-hidden />
              {t("result.retry")}
            </button>
            <div className="br-row">
              <button type="button" className="st-btn st-btn--low" disabled={locked} onClick={actions.onSettle}>
                <span className="st-btn__text">
                  {t("result.settle")}
                  <small>{t("result.settleNote")}</small>
                </span>
              </button>
              {/* 放弃不看战果，上传失败时也能按 */}
              <button type="button" className="st-btn st-btn--low st-btn--bad" disabled={busy} onClick={actions.onAbandon}>
                <span className="st-btn__text">
                  {t("result.abandon")}
                  <small>{t("result.abandonNote")}</small>
                </span>
              </button>
            </div>
          </>
        )}
      </footer>
    </SettleFrame>
  )
}

function starText(cond: StarCondition, met: boolean, battle: BattleState, t: Translate): { title: string; progress: string } {
  if (cond.type === "noDown") return { title: t("result.star.noDown"), progress: t("result.star.downs", { n: battle.downCount }) }
  const turns = cond.type === "turnsAtMost"
  const n = turns ? battle.turn : battle.apSpentTotal
  const progress = t(turns ? "result.star.turns" : "result.star.ap", { n, max: cond.value })
  return {
    title: t(turns ? "result.star.fast" : "result.star.lean"),
    progress: met ? progress : t("result.star.over", { progress, n: n - cond.value }),
  }
}

function StarRow({ battle, stars, playStars }: { battle: BattleState; stars: ReturnType<typeof evaluateStars>["stars"]; playStars: boolean }) {
  const t = useT()
  if (stars.length === 0) return null
  return (
    <ul className="br-stars">
      {stars.map(({ condition, met }, i) => {
        const { title, progress } = starText(condition, met, battle, t)
        return (
          <li key={i} className="st-up" data-met={met || undefined} style={at(300 + i * 100)}>
            <i
              className={met ? "st-pop" : undefined}
              style={at(RESULT_STAR_DELAY + i * RESULT_STAR_GAP)}
              onAnimationStart={(event) => {
                if (playStars && met && event.target === event.currentTarget && event.animationName === "st-pop") {
                  playSfx("star", { rate: 1 + i * 0.12 })
                }
              }}
              aria-hidden
            >
              <GiRoundStar />
            </i>
            <span>
              <b>{title}</b>
              <small>{progress}</small>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Mvp({ tally }: { tally: BattleTally }) {
  const t = useT()
  const top = tally.cards[0]
  if (!top || top.damage <= 0) return null
  const damage = count(top.damage)
  return (
    <div className="br-mvp">
      <div className="br-mvp__in">
        <div className="br-mvp__card st-slide" style={at(550)}>
          <GameCardFace card={top.face} eager />
        </div>
        <div className="br-mvp__text st-up" style={at(800)}>
          <span className="br-mvp__tag">MVP</span>
          <p className="br-mvp__name">{top.face.name}</p>
          <b style={{ "--n": Math.max(7, damage.length) } as CSSProperties}>{damage}</b>
          <p className="st-sub">{t("result.share", { pct: percent(top.damage / tally.total) })}</p>
          <p className="st-sub br-mvp__best">{t("result.best", { n: count(top.best) })}</p>
        </div>
      </div>
    </div>
  )
}

function EnemyHp({ battle }: { battle: BattleState }) {
  const t = useT()
  const { hp, hpMax } = battle.enemy
  const ratio = hpMax > 0 ? hp / hpMax : 0
  return (
    <div className="br-foe st-up" style={at(300)}>
      <div>
        <p className="st-sub">{t("result.enemyLeft")}</p>
        {/* 还剩一丝血时不要写成 0% */}
        <b>{hp > 0 && ratio < 0.01 ? "<1%" : percent(ratio)}</b>
      </div>
      <span className="br-foe__bar" aria-hidden>
        <i className="st-grow" style={{ ...at(400), width: `${ratio * 100}%` }} />
      </span>
      <p className="st-sub br-foe__num">
        {count(hp)} / {count(hpMax)}
      </p>
    </div>
  )
}

/** 失败后的建议：只说已经揭开的弱点，和替补里谁能打 */
function Counters({ battle, locked, onChangeLineup }: { battle: BattleState; locked: boolean; onChangeLineup?: () => void }) {
  const t = useT()
  const known = [...new Set<Element>([...battle.enemy.weaknesses, ...battle.hiddenFound])]
  const hasHidden = battle.enemy.hiddenWeaknesses.length > battle.hiddenFound.length
  const counters = battle.bench
    .filter((card) => cardElementsOf(card.face).some((element) => known.includes(element)))
    .sort((a, b) => battlePower(b.face) - battlePower(a.face))
  const canChange = onChangeLineup && battle.bench.length > 0
  if (known.length === 0 && !hasHidden && !canChange) return null

  const names = known.map((element) => elementName(element, t)).join(t("common.listSep"))
  const line =
    known.length > 0
      ? t(counters.length > 0 ? "result.weakWithBench" : "result.weak", { names, n: counters.length })
      : hasHidden
        ? t("result.weakUnknown")
        : null
  return (
    <section
      className="br-tip st-panel st-up"
      style={{ ...at(600), ...(known[0] ? { "--c": ELEMENT_COLOR[known[0]] } : {}) } as CSSProperties}
    >
      {line && (
        <div className="br-tip__head">
          {known.map((element) => (
            <span key={element} className="br-tip__el" style={{ "--c": ELEMENT_COLOR[element] } as CSSProperties} aria-hidden>
              <ElementGlyph element={element} />
            </span>
          ))}
          <p>{line}</p>
        </div>
      )}
      {(counters.length > 0 || canChange) && (
        <div className="br-tip__row">
          {counters.slice(0, MAX_COUNTERS).map((card) => (
            <div key={card.uid} className="br-tip__card">
              <GameCardFace card={card.face} eager />
            </div>
          ))}
          {canChange && (
            <button type="button" className="st-btn br-tip__go" disabled={locked} onClick={onChangeLineup}>
              <FiRefreshCw aria-hidden />
              {t("result.changeLineup")}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function Loot({ loot, pending }: { loot: Reward; pending: Reward }) {
  const t = useT()
  const main = [
    { key: "coins", label: t("fight.lootCoins"), Icon: GiTwoCoins, color: "#facc15" },
    { key: "expPool", label: t("fight.lootExpPool"), Icon: GiUpgrade, color: "#38bdf8" },
    { key: "cardExp", label: t("fight.lootCardExp"), Icon: GiCardRandom, color: "#ff66aa" },
  ] as const
  const extra = rewardLines({ ...loot, coins: undefined, expPool: undefined, cardExp: undefined })
  return (
    <div className="br-loot">
      <h2 className="st-h st-up" style={at(700)}>
        {t("result.loot")}
      </h2>
      <ul className="br-loot__main">
        {main.map(({ key, label, Icon, color }, i) => (
          <li key={key} className="st-up" style={{ ...at(750 + i * 70), "--c": color } as CSSProperties}>
            <Icon aria-hidden />
            <span>{label}</span>
            <b>+{count(loot[key] ?? 0)}</b>
            <small>{t("result.runTotal", { n: count(pending[key] ?? 0) })}</small>
          </li>
        ))}
      </ul>
      {extra.length > 0 && (
        <ul className="br-loot__extra st-up" style={at(960)}>
          {extra.map((line, i) => {
            const Icon = LINE_ICON[line.kind]
            return (
              <li key={i} style={{ "--c": LINE_COLOR[line.kind] } as CSSProperties}>
                <Icon aria-hidden />
                {lineLabel(line)} ×{count(line.count)}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function Damage({ battle, tally, start }: { battle: BattleState; tally: BattleTally; start: number }) {
  const t = useT()
  const shown = tally.cards.slice(0, MAX_ROWS)
  // 换过人时上场的可能不止 7 张，排不进榜的并到「其他」，加起来仍等于全队伤害
  const other = tally.other + tally.cards.slice(MAX_ROWS).reduce((sum, card) => sum + card.damage, 0)
  const max = Math.max(1, other, shown[0]?.damage ?? 0)
  const digits = Math.max(6, ...shown.map((card) => count(card.damage).length), count(other).length)
  const rowCount = shown.length + (other > 0 ? 1 : 0)
  const row = (damage: number, i: number) => ({
    bar: { ...at(start + 150 + i * 70), width: `${(damage / max) * 100}%` },
    share: percent(tally.total > 0 ? damage / tally.total : 0),
  })
  const rest = row(other, shown.length)
  return (
    <div className="br-dmg">
      <h2 className="st-h st-up" style={at(start)}>
        {t("result.damage")}
        <span>{t("result.teamTotal", { n: count(tally.total) })}</span>
      </h2>
      <ol className="br-dmg__list" style={{ "--rows": rowCount, "--digits": digits } as CSSProperties}>
        {shown.map((card, i) => {
          const { bar, share } = row(card.damage, i)
          const color = ELEMENT_COLOR[cardElementsOf(card.face)[0] ?? "physical"]
          return (
            <li key={card.uid} className="st-up" style={{ ...at(start + 50 + i * 70), "--c": color } as CSSProperties}>
              <SettleAvatar face={card.face} />
              <span title={card.face.name}>{card.face.name}</span>
              <u aria-hidden>
                <i className="st-grow" style={bar} />
              </u>
              <b>{count(card.damage)}</b>
              <em>{share}</em>
            </li>
          )
        })}
        {other > 0 && (
          <li className="st-up" style={{ ...at(start + 50 + shown.length * 70), "--c": "#8a92a3" } as CSSProperties}>
            <span className="st-av" aria-hidden>
              …
            </span>
            <span>{t("result.other")}</span>
            <u aria-hidden>
              <i className="st-grow" style={rest.bar} />
            </u>
            <b>{count(other)}</b>
            <em>{rest.share}</em>
          </li>
        )}
      </ol>
      <dl className="br-dmg__sum st-up" style={at(start + 600)}>
        <div>
          <dt>{t("result.maxCombo")}</dt>
          <dd>{battle.maxCombo}</dd>
        </div>
        {battle.phase === "won" ? (
          <div>
            <dt>{t("result.hpLeft")}</dt>
            <dd>{percent(battle.teamHpMax > 0 ? battle.teamHp / battle.teamHpMax : 0)}</dd>
          </div>
        ) : (
          <div>
            <dt>{t("result.taken")}</dt>
            <dd>{count(tally.taken)}</dd>
          </div>
        )}
        <div>
          <dt>{t("result.weakDamage")}</dt>
          <dd>{percent(tally.weakShare)}</dd>
        </div>
      </dl>
    </div>
  )
}
