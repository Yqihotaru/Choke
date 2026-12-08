import "./desk-link.css"

/**
 * 桌上的种植园入口：一株从花盆里冒出来的小苗，手绘线条，点一下去 /plantation。
 * 不是桌面物件，不参与拖放和解锁，只是固定摆在桌面上。
 */
export function PlantationDeskLink() {
  return (
    <a className="desk-plant-link" href="/plantation" aria-label="进入 PP 种植园" title="PP 种植园" data-sfx="tab">
      <svg viewBox="0 0 150 160" width="150" height="160" aria-hidden="true">
        {/* 花盆：两笔画出来，第二笔稍微错开，像手绘的描边 */}
        <path d="M40 96 L46 140 Q76 146 104 140 L110 96 Z" fill="#c2410c" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
        <path d="M42 99 L47 137 Q76 143 107 137 L109 98" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.5" />
        <path d="M34 84 Q72 79 116 86 L113 100 Q74 96 39 101 Z" fill="#ea580c" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
        {/* 土面 */}
        <path d="M44 88 Q76 83 108 89" fill="none" stroke="#5b3320" strokeWidth="4" strokeLinecap="round" />
        {/* 茎：略弯，末端收尖 */}
        <path d="M76 86 C 74 70, 79 56, 74 42" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
        {/* 左叶、右叶 */}
        <path d="M75 66 C 62 62, 54 52, 56 40 C 68 44, 76 54, 75 66 Z" fill="#22b07d" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        <path d="M76 56 C 88 52, 98 42, 97 30 C 85 34, 77 44, 76 56 Z" fill="#7bd389" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        {/* 顶上一颗粉色的小 PP 芽 */}
        <path d="M74 42 C 66 36, 64 26, 72 20 C 80 26, 82 36, 74 42 Z" fill="#e0407b" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        {/* 挂在花盆上的小木牌，略微歪着 */}
        <g transform="rotate(-4 75 128)">
          <path d="M50 118 L100 117 L101 136 L49 137 Z" fill="#f5c542" stroke="currentColor" strokeWidth="2.8" strokeLinejoin="round" />
          <text x="75" y="131" textAnchor="middle" fontSize="13" fontWeight="800" fill="#2a1420" fontFamily="Outfit, Noto Sans SC, sans-serif">种植园</text>
        </g>
      </svg>
    </a>
  )
}
