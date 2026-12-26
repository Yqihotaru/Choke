import { memo, useId } from "react"

import type { WaveformVariant } from "./chapterThemes"

interface ChapterBackdropSvgProps {
  variant: WaveformVariant
  accentHex: string
}

/** 章节背景用静态矢量路径；卡槽和手风琴更新时复用同一份纹理。 */
export const ChapterBackdropSvg = memo(function ChapterBackdropSvg({ variant, accentHex }: ChapterBackdropSvgProps) {
  const uid = useId().replace(/:/g, "")
  const waveId = `xp-wave-${uid}`
  const fillId = `xp-fill-${uid}`

  return (
    <svg
      viewBox="0 0 800 520"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="xp-acc__svg"
    >
      <defs>
        <linearGradient id={waveId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={accentHex} stopOpacity="0" />
          <stop offset="35%" stopColor={accentHex} stopOpacity="0.48" />
          <stop offset="70%" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="100%" stopColor={accentHex} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={fillId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={accentHex} stopOpacity="0.24" />
          <stop offset="100%" stopColor={accentHex} stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* 节拍辅助线 */}
      <g opacity="0.06" stroke="currentColor" strokeWidth="1">
        <line x1="0" y1="140" x2="800" y2="140" />
        <line x1="0" y1="260" x2="800" y2="260" />
        <line x1="0" y1="380" x2="800" y2="380" />
      </g>

      {variant === "mp" && (
        <g>
          <path
            d="M-30 290 C 120 190, 260 340, 440 210 C 580 110, 690 220, 840 155"
            stroke={`url(#${waveId})`}
            strokeWidth="3"
          />
          <path
            d="M-30 320 C 140 230, 290 365, 470 240 C 600 145, 700 245, 840 185"
            stroke={accentHex}
            strokeOpacity="0.2"
            strokeWidth="1.5"
            strokeDasharray="6 8"
          />
          <circle cx="545" cy="175" r="88" stroke={accentHex} strokeOpacity="0.22" strokeWidth="1.5" />
          <circle cx="545" cy="175" r="56" stroke="currentColor" strokeOpacity="0.24" strokeWidth="2" />
          <circle cx="545" cy="175" r="14" fill={accentHex} fillOpacity="0.35" />
          <circle cx="290" cy="272" r="32" stroke={accentHex} strokeOpacity="0.28" strokeWidth="1.5" />
          <circle cx="290" cy="272" r="8" fill="currentColor" fillOpacity="0.35" />
        </g>
      )}

      {variant === "metronome" && (
        <g>
          <polygon
            points="585,68 485,355 685,355"
            fill={`url(#${fillId})`}
            stroke={accentHex}
            strokeOpacity="0.32"
            strokeWidth="1.5"
          />
          <line x1="585" y1="330" x2="520" y2="112" stroke="currentColor" strokeOpacity="0.38" strokeWidth="2.5" />
          <polygon points="536,158 552,188 520,188" fill={accentHex} fillOpacity="0.55" />
          <path
            d="M490 148 A 195 195 0 0 1 680 148"
            stroke={accentHex}
            strokeOpacity="0.26"
            strokeWidth="1.5"
            strokeDasharray="5 7"
          />
          <polyline
            points="65,305 185,180 315,285 435,148 520,112"
            stroke={`url(#${waveId})`}
            strokeWidth="2.2"
          />
          <circle cx="185" cy="180" r="18" stroke={accentHex} strokeOpacity="0.45" strokeWidth="2" />
          <circle cx="315" cy="285" r="18" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
          <circle cx="435" cy="148" r="24" stroke={accentHex} strokeOpacity="0.5" strokeWidth="2" />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <rect
              key={i}
              x={80 + i * 28}
              y={355 - ((i * 29) % 72) - 24}
              width="6"
              height={((i * 29) % 72) + 24}
              rx="3"
              fill={accentHex}
              fillOpacity={0.14 + (i % 3) * 0.06}
            />
          ))}
        </g>
      )}

      {variant === "sv" && (
        <g>
          <path
            d="M-20 250 Q 80 120, 160 250 T 300 250 T 390 250 T 450 250 T 505 250 T 595 250 T 820 250"
            stroke={`url(#${waveId})`}
            strokeWidth="3"
          />
          <path
            d="M-20 278 Q 95 155, 190 278 T 350 278 T 460 278 T 560 278 T 820 278"
            stroke="#2dd4bf"
            strokeOpacity="0.24"
            strokeWidth="1.8"
          />
          <path
            d="M-20 220 Q 110 340, 230 220 T 480 220 T 820 220"
            stroke={accentHex}
            strokeOpacity="0.2"
            strokeWidth="1.2"
            strokeDasharray="4 6"
          />
          <rect
            x="550"
            y="145"
            width="92"
            height="92"
            transform="rotate(45 596 191)"
            stroke={accentHex}
            strokeOpacity="0.32"
            strokeWidth="1.5"
          />
          <rect
            x="568"
            y="163"
            width="56"
            height="56"
            transform="rotate(45 596 191)"
            stroke="#2dd4bf"
            strokeOpacity="0.35"
            strokeWidth="1.5"
          />
        </g>
      )}

      {variant === "tech" && (
        <g>
          <polyline
            points="-20,270 120,270 185,175 290,295 385,155 480,275 595,140 695,245 830,245"
            stroke={`url(#${waveId})`}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <polyline
            points="-20,295 145,295 210,205 315,318 410,185 505,300 620,170 720,270 830,270"
            stroke={accentHex}
            strokeOpacity="0.22"
            strokeWidth="1.5"
            strokeDasharray="6 6"
          />
          <polygon
            points="595,105 660,170 595,235 530,170"
            fill={`url(#${fillId})`}
            stroke={accentHex}
            strokeOpacity="0.34"
            strokeWidth="1.6"
          />
          <polygon
            points="595,132 633,170 595,208 557,170"
            stroke="currentColor"
            strokeOpacity="0.28"
            strokeWidth="1.4"
          />
          <circle cx="185" cy="175" r="12" stroke={accentHex} strokeOpacity="0.48" strokeWidth="2" />
          <circle cx="385" cy="155" r="14" stroke={accentHex} strokeOpacity="0.48" strokeWidth="2" />
          <circle cx="595" cy="170" r="7" fill={accentHex} fillOpacity="0.45" />
        </g>
      )}

      {variant === "stream" && (
        <g>
          <path
            d="M-30 300 C 140 280, 230 145, 410 185 C 550 215, 650 115, 830 145"
            stroke={`url(#${waveId})`}
            strokeWidth="3"
          />
          <path
            d="M-30 326 C 155 305, 245 170, 425 210 C 565 240, 665 140, 830 170"
            stroke={accentHex}
            strokeOpacity="0.2"
            strokeWidth="1.4"
            strokeDasharray="4 6"
          />
          {[
            [170, 240],
            [230, 200],
            [295, 175],
            [365, 177],
            [435, 190],
            [505, 194],
            [575, 175],
            [640, 148],
            [705, 138],
          ].map(([cx, cy], idx) => (
            <g key={idx}>
              <circle
                cx={cx}
                cy={cy}
                r="17"
                fill={accentHex}
                fillOpacity={0.08 + (idx % 3) * 0.05}
                stroke={accentHex}
                strokeOpacity={0.35 + (idx % 2) * 0.15}
                strokeWidth="1.8"
              />
              <circle cx={cx} cy={cy} r="5" fill="currentColor" fillOpacity="0.34" />
            </g>
          ))}
        </g>
      )}

      {variant === "choke" && (
        <g>
          <path
            d="M 520 110 A 105 105 0 1 1 495 280"
            stroke={accentHex}
            strokeOpacity="0.4"
            strokeWidth="2.5"
          />
          <path
            d="M 565 135 A 74 74 0 1 0 645 235"
            stroke="currentColor"
            strokeOpacity="0.26"
            strokeWidth="1.8"
            strokeDasharray="10 6"
          />
          <line x1="455" y1="315" x2="695" y2="85" stroke={accentHex} strokeOpacity="0.45" strokeWidth="2.5" />
          <line x1="485" y1="330" x2="710" y2="115" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
          <polyline
            points="0,285 70,285 95,215 118,325 142,175 166,315 190,235 215,295 245,260 310,260 335,190 362,320 390,155 420,300 450,245 800,245"
            stroke={`url(#${waveId})`}
            strokeWidth="2.2"
          />
        </g>
      )}

      {variant === "sanctuary" && (
        <g>
          <circle cx="585" cy="185" r="126" stroke="#facc15" strokeOpacity="0.24" strokeWidth="1.5" />
          <circle cx="585" cy="185" r="94" stroke={accentHex} strokeOpacity="0.35" strokeWidth="1.8" strokeDasharray="8 6" />
          <circle cx="585" cy="185" r="56" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.5" />
          <polygon
            points="585,80 607,163 690,185 607,207 585,290 563,207 480,185 563,163"
            fill={`url(#${fillId})`}
            stroke="#facc15"
            strokeOpacity="0.38"
            strokeWidth="1.2"
          />
          <path
            d="M-20 330 C 180 280, 320 140, 585 185 C 670 200, 740 155, 830 120"
            stroke={`url(#${waveId})`}
            strokeWidth="2.5"
          />
        </g>
      )}

      {variant === "farm" && (
        <g>
          {Array.from({ length: 18 }).map((_, idx) => {
            const h = 36 + ((idx * 37) % 130)
            return (
              <rect
                key={idx}
                x={65 + idx * 38}
                y={330 - h}
                width="14"
                height={h}
                rx="4"
                fill={accentHex}
                fillOpacity={0.08 + (idx % 4) * 0.045}
              />
            )
          })}
          <path
            d="M-20 315 Q 200 285, 380 205 T 820 95"
            stroke={`url(#${waveId})`}
            strokeWidth="3"
          />
          <circle cx="615" cy="145" r="46" stroke={accentHex} strokeOpacity="0.38" strokeWidth="2" />
          <circle cx="615" cy="145" r="16" fill={accentHex} fillOpacity="0.3" />
        </g>
      )}

      {variant === "concert" && (
        <g>
          <path
            d="M-20 220 C 90 110, 190 330, 300 220 C 410 110, 510 330, 620 220 C 710 130, 770 260, 840 200"
            stroke={`url(#${waveId})`}
            strokeWidth="3"
          />
          <path
            d="M-20 250 C 90 350, 190 140, 300 250 C 410 350, 510 140, 620 250 C 710 330, 770 190, 840 245"
            stroke="#818cf8"
            strokeOpacity="0.32"
            strokeWidth="2"
          />
          <circle cx="585" cy="190" r="78" stroke={accentHex} strokeOpacity="0.28" strokeWidth="1.5" strokeDasharray="3 7" />
          <circle cx="585" cy="190" r="42" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2" />
        </g>
      )}

      {variant === "sakura" && (
        <g>
          <path
            d="M-30 300 C 160 175, 330 330, 520 190 C 640 100, 730 170, 840 110"
            stroke={`url(#${waveId})`}
            strokeWidth="3"
          />
          <circle cx="565" cy="180" r="88" stroke={accentHex} strokeOpacity="0.25" strokeWidth="1.5" />
          {[0, 72, 144, 216, 288].map((deg) => (
            <ellipse
              key={deg}
              cx="565"
              cy="132"
              rx="18"
              ry="34"
              transform={`rotate(${deg} 565 180)`}
              fill={accentHex}
              fillOpacity="0.16"
              stroke={accentHex}
              strokeOpacity="0.35"
              strokeWidth="1.2"
            />
          ))}
          <circle cx="240" cy="235" r="14" fill={accentHex} fillOpacity="0.22" />
          <circle cx="360" cy="285" r="9" fill="currentColor" fillOpacity="0.22" />
          <circle cx="695" cy="125" r="11" fill={accentHex} fillOpacity="0.28" />
        </g>
      )}

      {variant === "boss" && (
        <g>
          <polygon
            points="585,78 682,134 682,246 585,302 488,246 488,134"
            fill={`url(#${fillId})`}
            stroke={accentHex}
            strokeOpacity="0.4"
            strokeWidth="2"
          />
          <polygon
            points="585,112 652,151 652,229 585,268 518,229 518,151"
            stroke="currentColor"
            strokeOpacity="0.24"
            strokeWidth="1.5"
            strokeDasharray="6 6"
          />
          <line x1="450" y1="190" x2="720" y2="190" stroke={accentHex} strokeOpacity="0.26" strokeWidth="1.2" />
          <line x1="585" y1="55" x2="585" y2="325" stroke={accentHex} strokeOpacity="0.26" strokeWidth="1.2" />
          <polyline
            points="0,275 85,275 110,205 135,325 162,165 190,320 220,235 255,275 340,275 375,180 410,315 445,190 585,190"
            stroke={`url(#${waveId})`}
            strokeWidth="2.4"
          />
        </g>
      )}
    </svg>
  )
})
