/**
 * 引导角色立绘位。
 *
 * 现在没有正式美术，只渲染一个占位框；有图后把 PORTRAIT_SRC 换成
 * "/tutorial/aquan.webp"（或任意外链）即可，布局不用动。
 * 如需按台词切表情，可以把 src 改成 `portraits[mood]`。
 */
const PORTRAIT_SRC: string | undefined = undefined

export function TutorialPortrait({
  src = PORTRAIT_SRC,
  alt = "引导角色立绘",
}: {
  src?: string
  alt?: string
}) {
  if (src) {
    return (
      <img
        className="tut-portrait__img"
        src={src}
        alt={alt}
        draggable={false}
      />
    )
  }

  return (
    <div className="tut-portrait__placeholder" role="img" aria-label="立绘占位">
      {/* 人像剪影：头 + 肩，手写路径 */}
      <svg viewBox="0 0 48 48" aria-hidden>
        <circle cx="24" cy="17" r="8" />
        <path d="M9 42c1.6-8.4 7.6-13 15-13s13.4 4.6 15 13" />
      </svg>
      <b>立绘占位</b>
    </div>
  )
}
