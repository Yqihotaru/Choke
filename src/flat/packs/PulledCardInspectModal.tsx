import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type SyntheticEvent,
} from "react"
import { createPortal } from "react-dom"
import { FiRotateCw, FiX } from "react-icons/fi"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { ELEMENT_COLOR, battlePower, formatNo } from "@/card/data"
import { cardFromDesk } from "@/desk/lib/cardFace"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import type { CardData } from "@/desk/lib/types"
import { elementName, jobName } from "@/i18n/labels"
import { useLocale } from "@/i18n/locale"
import { useT } from "@/i18n/messages"
import { rarityName } from "@/i18n/rarity"
import { skillName } from "@/i18n/skills"
import { useModal } from "@/ui/useModal"
import { describeSkill } from "@choke/shared/skill-check"
import { skillById } from "@choke/shared/skills"
import "./pulled-card-inspect.css"

/** 扁平端的详情单独成块，懒加载：拟物桌面开包不带它 */
const PulledFlatDetail = lazy(() =>
  import("./PulledFlatDetail").then((m) => ({ default: m.PulledFlatDetail }))
)

/**
 * 抽卡结果单卡检视弹窗。
 * tone="flat"（扁平开包）是统一的居中详情弹窗（原生 dialog）；
 * tone="desk"（拟物桌面）保持原来的 3D 视差卡面 + 暗梅紫 HUD 实底。
 */
export function PulledCardInspectModal({
  card,
  onClose,
  tone = "flat",
}: {
  card: CardData
  onClose: () => void
  tone?: "desk" | "flat"
}) {
  return tone === "desk" ? (
    <DeskInspectModal card={card} onClose={onClose} />
  ) : (
    <FlatInspectModal card={card} onClose={onClose} />
  )
}

const stop = (event: SyntheticEvent) => event.stopPropagation()

function FlatInspectModal({
  card,
  onClose,
}: {
  card: CardData
  onClose: () => void
}) {
  // 渲染时记下是哪张卡打开的：详情一打开，开包层的 useModal 就会把焦点还给开包前的元素，
  // 原生 dialog 记住的也是那个元素，所以关闭时要自己把焦点送回这张卡
  const [origin] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null
  )
  useEffect(
    () => () => {
      // 详情关掉后开包层会重新接管焦点，等它弄完再还给原来的卡
      window.requestAnimationFrame(() => {
        if (origin?.isConnected && origin !== document.body)
          origin.focus({ preventScroll: true })
      })
    },
    [origin]
  )
  // 原生 dialog 自带 Esc 只关自己（开包层此时已让出 Esc）；
  // 但它在 React 树里仍是开包层的子孙：点击、按键不能冒泡回去，免得翻牌 / 关开包层
  return (
    <div
      style={{ display: "contents" }}
      onClick={stop}
      onPointerDown={stop}
      onKeyDown={stop}
    >
      <Suspense fallback={null}>
        <PulledFlatDetail card={card} onClose={onClose} />
      </Suspense>
    </div>
  )
}

/** 拟物桌面：左侧 3D 视差卡面（鼠标跟随光泽、点击翻面），右侧属性与技能，暗梅紫 HUD 实底（亮色下浅底深字） */
function DeskInspectModal({
  card,
  onClose,
}: {
  card: CardData
  onClose: () => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  useModal(rootRef, { onClose })
  return createPortal(
    <div
      ref={rootRef}
      className="op-inspect-backdrop hud op-inspect-backdrop--desk"
      role="dialog"
      aria-modal="true"
      aria-label={card.name}
      onClick={onClose}
    >
      <CardInspectContent card={card} onClose={onClose} />
    </div>,
    document.body
  )
}

/** 拟物桌面的只读卡面，弹窗及焦点由 DeskInspectModal 管理 */
function CardInspectContent({
  card,
  onClose,
}: {
  card: CardData
  onClose: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const face = cardFromDesk(card)
  const power = battlePower(face)
  const rarityColor = RARITY_COLOR[face.rarity]
  const [flipped, setFlipped] = useState(false)
  const [tilt, setTilt] = useState({
    rx: 0,
    ry: 0,
    mx: 50,
    my: 50,
    active: false,
  })

  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (
      event.pointerType === "touch" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    setTilt({
      rx: (0.5 - y) * 16,
      ry: (x - 0.5) * 16,
      mx: x * 100,
      my: y * 100,
      active: true,
    })
  }

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, mx: 50, my: 50, active: false })
  }

  const flipTransform = tilt.active
    ? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${((flipped ? 180 : 0) + tilt.ry).toFixed(2)}deg) translateY(-4px)`
    : `rotateY(${flipped ? 180 : 0}deg)`

  return (
    <div
      className="op-inspect-card"
      style={{ "--inspect-rarity": rarityColor } as CSSProperties}
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="op-inspect-close"
        onClick={onClose}
        aria-label={t("opening.closeAria")}
      >
        <FiX aria-hidden />
      </button>
      <div className="op-inspect-stage">
        <button
          type="button"
          className="op-inspect-stage__btn"
          aria-label={
            locale === "zh" ? "点击翻面查看卡背" : "Click to flip card"
          }
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onClick={() => {
            playSfx("pick")
            setFlipped((prev) => !prev)
          }}
        >
          <div className="op-inspect-flip" style={{ transform: flipTransform }}>
            <div className="op-inspect-front">
              <GameCardFace card={face} eager />
              <i
                className="op-inspect-sheen"
                style={
                  {
                    "--mx": `${tilt.mx.toFixed(1)}%`,
                    "--my": `${tilt.my.toFixed(1)}%`,
                    opacity: tilt.active ? 0.85 : 0,
                  } as CSSProperties
                }
                aria-hidden
              />
            </div>
            <div className="op-inspect-back" aria-hidden>
              <div className="cb">
                <i className="cb__frame" />
                <img
                  className="cb__mark"
                  src="/brand/choke-icon.svg"
                  alt=""
                  draggable={false}
                />
                <span className="cb__word">CHOKE!</span>
              </div>
            </div>
          </div>
        </button>
        <span className="op-inspect-flip-hint">
          <FiRotateCw aria-hidden />
          {locale === "zh" ? "点击卡面翻面" : "Click card to flip"}
        </span>
      </div>

      <div className="op-inspect-info">
        <div className="op-inspect-badges">
          <span
            className="op-inspect-rarity"
            style={{ color: rarityColor, borderColor: rarityColor }}
          >
            {rarityName(face.rarity, locale)}
          </span>
          {face.foil && (
            <span className="op-inspect-tag is-foil">{t("cards.foilTag")}</span>
          )}
          {face.isMirror && (
            <span className="op-inspect-tag is-mirror">MIRROR</span>
          )}
          {face.serial && (
            <span className="op-inspect-tag bk-num">#{face.serial}</span>
          )}
        </div>

        <h2 className="op-inspect-name">{face.name}</h2>
        <p className="op-inspect-sub">
          {jobName(face.job, t)}
          {face.country ? ` · ${face.country}` : ""}
          {" · "}
          {formatNo(face.no, face.total)}
        </p>

        <dl className="op-inspect-stats">
          <div>
            <dt>{t("cards.power")}</dt>
            <dd className="bk-num">{power.toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>PP</dt>
            <dd className="bk-num">
              {face.pp ? Math.round(face.pp).toLocaleString("en-US") : "—"}
            </dd>
          </div>
          <div>
            <dt>{locale === "zh" ? "全球排名" : "Global Rank"}</dt>
            <dd className="bk-num">
              {face.globalRank
                ? `#${face.globalRank.toLocaleString("en-US")}`
                : "—"}
            </dd>
          </div>
          <div>
            <dt>{t("cards.level")}</dt>
            <dd className="bk-num">Lv.{face.level}</dd>
          </div>
        </dl>

        {face.skills.length > 0 && (
          <ul className="op-inspect-skills">
            {face.skills.map((ref) => {
              const def = skillById(ref.id)
              if (!def) return null
              const color = ELEMENT_COLOR[def.element]
              return (
                <li
                  key={ref.id}
                  style={{ "--el-color": color } as CSSProperties}
                >
                  <div className="op-inspect-skill__head">
                    <strong>{skillName(def.name, locale)}</strong>
                    <span>{elementName(def.element, t)}</span>
                  </div>
                  <p>{describeSkill(def)}</p>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
