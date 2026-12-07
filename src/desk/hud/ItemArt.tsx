import { useId } from "react"

import type { Rarity } from "@/card/types"

/**
 * 物品图：手绘 SVG，统一左上受光。背包格子、卡牌详情里的碎片 / 货币都用这一份。
 * 渐变 id 用 useId 生成，同一页多次出现也不会串色。
 */

const SHARD_COLOR: Record<Rarity, string> = {
  C: "#9AA0A6",
  UC: "#4CC38A",
  R: "#4C8DF6",
  E: "#A66BFF",
  L: "#F2B544",
  Mythic: "#E5484D",
  Prismatic: "#E9D8FF",
}

export function ShardGem({
  rarity,
  className,
}: {
  rarity: Rarity
  className?: string
}) {
  const id = useId()
  const prism = rarity === "Prismatic"
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.35" />
        </linearGradient>
        {prism && (
          <linearGradient id={`${id}p`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff9ecb" />
            <stop offset="0.3" stopColor="#ffd98a" />
            <stop offset="0.55" stopColor="#9af0c8" />
            <stop offset="0.8" stopColor="#8fd2ff" />
            <stop offset="1" stopColor="#c9a8ff" />
          </linearGradient>
        )}
      </defs>
      <path
        d="M32 4 52 22 44 58H20L12 22Z"
        fill={prism ? `url(#${id}p)` : SHARD_COLOR[rarity]}
      />
      <path d="M32 4 52 22 44 58H20L12 22Z" fill={`url(#${id}s)`} />
      <path
        d="M12 22h40M32 4 24 22l8 36 8-36Z"
        fill="none"
        stroke="rgb(255 255 255 / 0.45)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M32 4 52 22 44 58H20L12 22Z"
        fill="none"
        stroke="rgb(0 0 0 / 0.35)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function CoinStack({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe19a" />
          <stop offset="1" stopColor="#e2a53a" />
        </linearGradient>
      </defs>
      <g stroke="#8a5a14" strokeWidth="1.2">
        <ellipse cx="30" cy="50" rx="18" ry="6" fill="#c98a2a" />
        <rect
          x="12"
          y="40"
          width="36"
          height="10"
          fill="#c98a2a"
          stroke="none"
        />
        <ellipse cx="30" cy="40" rx="18" ry="6" fill={`url(#${id})`} />
        <ellipse cx="38" cy="30" rx="16" ry="5.5" fill="#c98a2a" />
        <rect
          x="22"
          y="22"
          width="32"
          height="8"
          fill="#c98a2a"
          stroke="none"
        />
        <ellipse cx="38" cy="22" rx="16" ry="5.5" fill={`url(#${id})`} />
      </g>
      <path
        d="M33 21h10"
        stroke="#fff7d6"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.8"
      />
    </svg>
  )
}

export function EssenceVial({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9fe9ff" />
          <stop offset="1" stopColor="#2a9cc0" />
        </linearGradient>
      </defs>
      <rect x="25" y="6" width="14" height="7" rx="2" fill="#a88c9a" />
      <path
        d="M26 13h12v10l10 22a8 8 0 0 1-7.3 11.3H23.3A8 8 0 0 1 16 45l10-22Z"
        fill="rgb(255 255 255 / 0.10)"
        stroke="rgb(255 255 255 / 0.5)"
        strokeWidth="1.4"
      />
      <path
        d="M21 38h22l5 9a6 6 0 0 1-5.5 8H21.5A6 6 0 0 1 16 47Z"
        fill={`url(#${id})`}
      />
      <path
        d="M24 17v9"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.5"
      />
    </svg>
  )
}

/** 经验池：一颗发光的粉色球，里面一颗星 */
export function ExpOrb({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <radialGradient id={id} cx="0.36" cy="0.32" r="0.75">
          <stop offset="0" stopColor="#ffd1e6" />
          <stop offset="0.45" stopColor="#e65a99" />
          <stop offset="1" stopColor="#7d1f4d" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="34" r="22" fill={`url(#${id})`} />
      <circle
        cx="32"
        cy="34"
        r="22"
        fill="none"
        stroke="rgb(0 0 0 / 0.3)"
        strokeWidth="1.4"
      />
      <path
        d="m32 22 3.4 7 7.6 1-5.5 5.3 1.3 7.6-6.8-3.6-6.8 3.6 1.3-7.6-5.5-5.3 7.6-1Z"
        fill="#fff5fa"
        opacity="0.9"
      />
      <ellipse
        cx="24"
        cy="23"
        rx="6"
        ry="3.4"
        fill="#fff"
        opacity="0.45"
        transform="rotate(-30 24 23)"
      />
    </svg>
  )
}
