import { useEffect, useState } from "react"

import { playSfx } from "@/audio/sfx"
import { usePresence } from "@/ui/usePresence"

import { HINT_LINES, markHintSeen, useHintSeen, type HintId } from "./hints"
import { TUTORIAL_CHARACTER } from "./scripts"
import "./panel-hint.css"

/** 面板展开动画播完再说话 */
const SHOW_DELAY_MS = 520
/** 和 panel-hint.css 的离场动画一致 */
const EXIT_MS = 180

/**
 * 首次打开提示：面板顶上一条玻璃小气泡，阿圈说一两句。
 * 不遮挡面板正文，点一下翻到下一句，最后一句点完收起。每个面板每个账号只出现一次。
 * variant="flat"：扁平页面用的实底圆角条，固定在顶栏下方居中（样式不依赖桌面的 .hud 变量）；
 * 左边是品牌粉实心点，名字「阿圈」写在脚注里，和扁平引导卡一致。桌面上照旧是写着「阿圈」的圆头像占位。
 */
export function PanelHint({
  userId,
  hint,
  variant = "desk",
}: {
  userId: string | null
  hint: HintId
  variant?: "desk" | "flat"
}) {
  const seen = useHintSeen(userId, hint)
  /** 打开面板那一刻还没看过才讲；讲的时候就记为已读，关掉面板也不再弹 */
  const [pending] = useState(() => !seen)
  const [open, setOpen] = useState(false)
  const [lineIndex, setLineIndex] = useState(0)
  const { mounted, leaving } = usePresence(open, EXIT_MS)

  useEffect(() => {
    if (!pending || !userId) return
    const timer = window.setTimeout(() => {
      setOpen(true)
      markHintSeen(userId, hint)
      playSfx("tick")
    }, SHOW_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [pending, userId, hint])

  if (!mounted) return null

  const lines = HINT_LINES[hint]
  const last = lineIndex >= lines.length - 1

  return (
    <button
      type="button"
      className={`panel-hint ${variant === "flat" ? "panel-hint--flat" : "hud-glass"} ${leaving ? "is-leaving" : ""}`}
      data-sfx="none"
      aria-label={`${TUTORIAL_CHARACTER.name}：${lines[lineIndex]}${last ? "（点一下收起）" : "（点一下继续）"}`}
      onClick={() => {
        playSfx("tab")
        if (last) setOpen(false)
        else setLineIndex((index) => index + 1)
      }}
    >
      {variant === "flat" ? (
        <span className="panel-hint__dot" aria-hidden />
      ) : (
        <span className="panel-hint__face" aria-hidden>
          阿圈
        </span>
      )}
      <span className="panel-hint__body">
        <span className="panel-hint__line" key={lineIndex}>
          {lines[lineIndex]}
        </span>
        <span className="panel-hint__foot">
          {variant === "flat" && <b>{TUTORIAL_CHARACTER.name}</b>}
          {lines.length > 1 && (
            <span className="hud-num">
              {lineIndex + 1} / {lines.length}
            </span>
          )}
          <span>{last ? "点一下收起" : "点一下继续"}</span>
        </span>
      </span>
    </button>
  )
}
