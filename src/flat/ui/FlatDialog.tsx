import { useEffect, useId, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { FiX } from "react-icons/fi"

import { useT } from "@/i18n/messages"

import { useBackLayer } from "./backLayer"
import "./flat-dialog.css"

export function FlatDialog({
  title,
  onClose,
  children,
  busy = false,
  className,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  busy?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const scrimPress = useRef(false)
  const t = useT()

  // 手机按返回只关这一层；正忙时不关，返回层会自己留着
  useBackLayer(true, () => {
    if (!busy) onClose()
  })

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return createPortal(
    <dialog
      ref={ref}
      className={["fl-dialog", "fl-dialog--arcade", className]
        .filter(Boolean)
        .join(" ")}
      aria-labelledby={titleId}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      onPointerDown={(event) => {
        scrimPress.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (scrimPress.current && event.target === event.currentTarget && !busy)
          onClose()
        scrimPress.current = false
      }}
    >
      <div className="fl-dialog__body">
        <header className="fl-dialog__head">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="fl-dialog__close"
            aria-label={t("common.close")}
            data-sfx="close"
            disabled={busy}
            onClick={onClose}
          >
            <FiX aria-hidden />
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body
  )
}
