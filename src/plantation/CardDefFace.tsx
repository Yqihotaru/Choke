import { useEffect, useState, type ReactNode } from "react"

import type { CardFaceData } from "@/card/types"
import { GameCardFace } from "@/card/GameCardFace"
import { defToFace, fetchCardDetail } from "@/desk/session/api"

interface CardDefFaceProps {
  cardId: string
  /** 卡库取不到时显示的占位 */
  fallback: ReactNode
}

/** 按卡定义 id 取卡面：用于看朋友的卡（看门狗、打工立牌），取不到时显示占位 */
export function CardDefFace({ cardId, fallback }: CardDefFaceProps) {
  const [loaded, setLoaded] = useState<{ cardId: string; face: CardFaceData } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchCardDetail(cardId, controller.signal)
      .then((row) => setLoaded({ cardId, face: defToFace(row) }))
      .catch(() => {})
    return () => controller.abort()
  }, [cardId])

  const face = loaded?.cardId === cardId ? loaded.face : null
  return face ? <GameCardFace card={face} thumbnail /> : <>{fallback}</>
}
