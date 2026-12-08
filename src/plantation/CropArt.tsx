import type { CropId } from "@choke/shared/plantation"

/** 原型的作物插画按 snake_case 命名，这里做一层映射 */
type ArtId = "jump_wheat" | "stream_corn" | "tech_chili" | "star_pp_tree"
type Stage = "seed" | "sprout" | "mature"

const ART_ID: Record<CropId, ArtId> = {
  "jump-wheat": "jump_wheat",
  "stream-corn": "stream_corn",
  "tech-chili": "tech_chili",
  "pp-tree": "star_pp_tree",
}

interface CropArtProps {
  cropId: CropId
  /** 0..1，决定生长阶段（萌芽 / 生长中） */
  growth: number
  mature: boolean
  size?: number
}

/** 饱满厚涂贴纸风作物插画，按生长阶段换形态 */
export function CropArt({ cropId, growth, mature, size = 96 }: CropArtProps) {
  const stage: Stage = mature ? "mature" : growth < 0.2 ? "seed" : "sprout"
  return <CropIllustration cropId={ART_ID[cropId]} stage={stage} size={size} />
}

const CROP_ANIM: Record<Stage, string> = {
  mature: "animate-crop-float",
  sprout: "animate-crop-sway",
  seed: "animate-crop-sway",
}

function CropIllustration({ cropId, stage, size }: { cropId: ArtId; stage: Stage; size: number }) {
  const animClass = CROP_ANIM[stage]

  if (stage === "seed") {
    const budColor: Record<ArtId, string> = {
      jump_wheat: "#facc15",
      stream_corn: "#4ade80",
      tech_chili: "#fb7185",
      star_pp_tree: "#d9488a",
    }
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={animClass} aria-hidden="true">
        <ellipse cx="50" cy="84" rx="22" ry="6" fill="#3b1f0b" fillOpacity="0.28" />
        <path d="M50 82 C50 68, 49 58, 50 47" stroke="#15803d" strokeWidth="6" strokeLinecap="round" />
        <path d="M50 81 C50 68, 49 58, 50 48" stroke="#4ade80" strokeWidth="3" strokeLinecap="round" />
        <path d="M49 58 C34 57, 25 45, 33 38 C40 32, 49 44, 49 58 Z" fill="#4ade80" stroke="#14532d" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M36 44 C39 42, 43 44, 45 48" stroke="#bbf7d0" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M51 55 C66 54, 75 42, 67 35 C60 29, 51 41, 51 55 Z" fill={budColor[cropId]} stroke="#451a03" strokeWidth="2.6" strokeLinejoin="round" />
        <ellipse cx="62" cy="40" rx="4" ry="2.2" transform="rotate(-25 62 40)" fill="#ffffff" fillOpacity="0.65" />
        {cropId === "star_pp_tree" && (
          <g>
            <circle cx="50" cy="30" r="8" fill="#3cbadb" stroke="#ffffff" strokeWidth="2.5" />
            <circle cx="48" cy="28" r="2.2" fill="#ffffff" />
          </g>
        )}
      </svg>
    )
  }

  const isMature = stage === "mature"

  if (cropId === "jump_wheat") {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={animClass} aria-hidden="true">
        {isMature && <circle cx="50" cy="46" r="36" fill="#fde047" fillOpacity="0.26" />}
        <ellipse cx="50" cy="86" rx="28" ry="7" fill="#3b1f0b" fillOpacity="0.28" />
        <path d="M50 84 C32 76, 18 65, 16 50 C28 54, 39 65, 50 78 Z" fill="#22c55e" stroke="#14532d" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M50 84 C68 76, 82 65, 84 50 C72 54, 61 65, 50 78 Z" fill="#16a34a" stroke="#14532d" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M50 83 L50 20" stroke={isMature ? "#b45309" : "#15803d"} strokeWidth="4.2" strokeLinecap="round" />
        <path d="M50 82 C40 66, 31 50, 26 29" stroke={isMature ? "#b45309" : "#15803d"} strokeWidth="3.6" strokeLinecap="round" />
        <path d="M50 82 C60 66, 69 50, 74 29" stroke={isMature ? "#b45309" : "#15803d"} strokeWidth="3.6" strokeLinecap="round" />
        {[22, 31, 40, 49, 58].map((y, idx) => (
          <g key={y}>
            <ellipse
              cx="43"
              cy={y}
              rx={isMature ? 6.2 : 4.8}
              ry={isMature ? 8.2 : 6.2}
              transform={`rotate(-32 43 ${y})`}
              fill={isMature ? (idx % 2 === 0 ? "#facc15" : "#f59e0b") : "#86efac"}
              stroke={isMature ? "#78350f" : "#14532d"}
              strokeWidth="2.2"
            />
            <ellipse
              cx="57"
              cy={y + 2}
              rx={isMature ? 6.2 : 4.8}
              ry={isMature ? 8.2 : 6.2}
              transform={`rotate(32 57 ${y + 2})`}
              fill={isMature ? (idx % 2 === 0 ? "#fde047" : "#fbbf24") : "#4ade80"}
              stroke={isMature ? "#78350f" : "#14532d"}
              strokeWidth="2.2"
            />
          </g>
        ))}
        {isMature && (
          <>
            <ellipse cx="25" cy="30" rx="6.5" ry="11" transform="rotate(-24 25 30)" fill="#fde047" stroke="#78350f" strokeWidth="2.3" />
            <ellipse cx="75" cy="30" rx="6.5" ry="11" transform="rotate(24 75 30)" fill="#fde047" stroke="#78350f" strokeWidth="2.3" />
            <rect x="42" y="68" width="16" height="6" rx="3" fill="#d9488a" stroke="#831843" strokeWidth="2" />
            <path d="M82 14 L84 19 L89 21 L84 23 L82 28 L80 23 L75 21 L80 19 Z" fill="#fef08a" stroke="#b45309" strokeWidth="1.2" />
            <circle cx="18" cy="20" r="3.5" fill="#3cbadb" stroke="#ffffff" strokeWidth="1.5" />
          </>
        )}
      </svg>
    )
  }

  if (cropId === "stream_corn") {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={animClass} aria-hidden="true">
        {isMature && <circle cx="50" cy="48" r="35" fill="#fbbf24" fillOpacity="0.25" />}
        <ellipse cx="50" cy="87" rx="28" ry="7" fill="#3b1f0b" fillOpacity="0.28" />
        {isMature && (
          <g strokeLinecap="round" strokeWidth="2.8">
            <path d="M44 19 C41 11, 35 9, 32 8" stroke="#f59e0b" />
            <path d="M50 17 C50 10, 52 7, 54 5" stroke="#d9488a" />
            <path d="M56 19 C60 11, 66 9, 69 8" stroke="#3cbadb" />
          </g>
        )}
        <rect
          x="33"
          y={isMature ? "16" : "28"}
          width="34"
          height={isMature ? "56" : "44"}
          rx="16"
          fill={isMature ? "#facc15" : "#bef264"}
          stroke={isMature ? "#854d0e" : "#365314"}
          strokeWidth="2.8"
        />
        <rect x="38" y={isMature ? "22" : "33"} width="5" height={isMature ? "34" : "24"} rx="2.5" fill="#fef9c3" fillOpacity="0.65" />
        {(isMature ? [25, 34, 43, 52] : [36, 45, 54]).map((y) => (
          <g key={y}>
            <circle cx="42" cy={y} r="3.4" fill={isMature ? "#f59e0b" : "#84cc16"} />
            <circle cx="50" cy={y} r="3.4" fill={isMature ? "#fde047" : "#a3e635"} />
            <circle cx="58" cy={y} r="3.4" fill={isMature ? "#f59e0b" : "#84cc16"} />
          </g>
        ))}
        <path d="M50 85 C28 82, 16 64, 22 40 C31 49, 40 60, 50 72 Z" fill="#4ade80" stroke="#14532d" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M50 85 C72 82, 84 64, 78 40 C69 49, 60 60, 50 72 Z" fill="#22c55e" stroke="#14532d" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M35 84 C41 69, 59 69, 65 84 Z" fill="#16a34a" stroke="#14532d" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
    )
  }

  if (cropId === "tech_chili") {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={animClass} aria-hidden="true">
        {isMature && <circle cx="50" cy="48" r="35" fill="#fb7185" fillOpacity="0.24" />}
        <ellipse cx="50" cy="86" rx="28" ry="7" fill="#3b1f0b" fillOpacity="0.28" />
        <path d="M50 84 V30" stroke="#14532d" strokeWidth="6" strokeLinecap="round" />
        <path d="M50 84 V30" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" />
        <ellipse cx="33" cy="36" rx="14" ry="8" transform="rotate(-24 33 36)" fill="#4ade80" stroke="#14532d" strokeWidth="2.4" />
        <ellipse cx="67" cy="35" rx="14" ry="8" transform="rotate(24 67 35)" fill="#22c55e" stroke="#14532d" strokeWidth="2.4" />
        <ellipse cx="50" cy="24" rx="11" ry="7" fill="#4ade80" stroke="#14532d" strokeWidth="2.4" />
        <path
          d="M34 39 C20 44, 17 65, 31 76 C31 67, 37 59, 41 47 C42 41, 38 38, 34 39 Z"
          fill={isMature ? "#ef4444" : "#fb923c"}
          stroke="#7f1d1d"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path
          d="M66 37 C81 43, 83 66, 65 78 C66 68, 60 58, 57 46 C56 40, 61 36, 66 37 Z"
          fill={isMature ? "#dc2626" : "#f97316"}
          stroke="#7f1d1d"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        {isMature && <path d="M51 45 C44 50, 44 65, 51 74 C57 65, 57 50, 51 45 Z" fill="#f43f5e" stroke="#7f1d1d" strokeWidth="2.4" strokeLinejoin="round" />}
        <path d="M68 45 C72 52, 71 60, 67 66" stroke="#fecaca" strokeWidth="3" strokeLinecap="round" />
        <path d="M31 46 C27 52, 27 59, 30 64" stroke="#fecaca" strokeWidth="2.6" strokeLinecap="round" />
        {isMature && (
          <>
            <path d="M21 21 L23 26 L28 28 L23 30 L21 35 L19 30 L14 28 L19 26 Z" fill="#facc15" stroke="#b45309" strokeWidth="1.2" />
            <circle cx="80" cy="24" r="3.5" fill="#fb7185" stroke="#ffffff" strokeWidth="1.5" />
          </>
        )}
      </svg>
    )
  }

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={animClass} aria-hidden="true">
      {isMature && (
        <>
          <circle cx="50" cy="40" r="39" fill="#d9488a" fillOpacity="0.22" />
          <circle cx="50" cy="40" r="28" fill="#3cbadb" fillOpacity="0.18" />
        </>
      )}
      <ellipse cx="50" cy="87" rx="30" ry="7.5" fill="#3b1f0b" fillOpacity="0.3" />
      <path d="M42 85 C43 72, 44 62, 44 50 L56 50 C56 62, 57 72, 58 85 Z" fill="#a1623b" stroke="#451a03" strokeWidth="2.8" strokeLinejoin="round" />
      <path d="M48 80 V56" stroke="#d49b6a" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="31" cy="45" r={isMature ? 17 : 13} fill="#a855f7" stroke="#4c1d95" strokeWidth="2.6" />
      <circle cx="69" cy="45" r={isMature ? 17 : 13} fill="#3cbadb" stroke="#155e75" strokeWidth="2.6" />
      <circle cx="50" cy="34" r={isMature ? 23 : 18} fill="#ec4899" stroke="#831843" strokeWidth="2.6" />
      <ellipse cx="44" cy="22" rx="9" ry="4.5" transform="rotate(-15 44 22)" fill="#fbcfe8" fillOpacity="0.55" />
      {isMature ? (
        <>
          <circle cx="35" cy="36" r="8.2" fill="#d9488a" stroke="#ffffff" strokeWidth="2.8" />
          <text x="35" y="39" textAnchor="middle" fill="#ffffff" fontSize="7.5" fontWeight="800" fontFamily="monospace">pp</text>
          <circle cx="65" cy="38" r="8.5" fill="#3cbadb" stroke="#ffffff" strokeWidth="2.8" />
          <text x="65" y="41" textAnchor="middle" fill="#082f49" fontSize="7.5" fontWeight="800" fontFamily="monospace">pp</text>
          <circle cx="50" cy="50" r="7.5" fill="#f59e0b" stroke="#ffffff" strokeWidth="2.6" />
          <text x="50" y="52.8" textAnchor="middle" fill="#ffffff" fontSize="7" fontWeight="800" fontFamily="monospace">pp</text>
          <path d="M50 4 L52.2 10 L58 12 L52.2 14 L50 20 L47.8 14 L42 12 L47.8 10 Z" fill="#fef08a" stroke="#b45309" strokeWidth="1.2" />
          <circle cx="17" cy="26" r="3.5" fill="#3cbadb" stroke="#ffffff" strokeWidth="1.4" />
          <circle cx="84" cy="24" r="3.5" fill="#d9488a" stroke="#ffffff" strokeWidth="1.4" />
        </>
      ) : (
        <>
          <circle cx="42" cy="36" r="4.5" fill="#ffffff" fillOpacity="0.85" />
          <circle cx="58" cy="40" r="4.2" fill="#ffffff" fillOpacity="0.85" />
        </>
      )}
    </svg>
  )
}
