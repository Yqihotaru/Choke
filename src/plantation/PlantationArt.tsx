/** 立体木栅栏 + 夜晚霓虹灯串装饰条 */
export function CourtyardFenceBanner({ isNight }: { isNight: boolean }) {
  const posts = Array.from({ length: 14 }, (_, i) => i)
  const bulbs = [
    { x: 55, y: 20, c: "#d9488a", cls: "animate-fairy-a" },
    { x: 135, y: 25, c: "#3cbadb", cls: "animate-fairy-b" },
    { x: 215, y: 20, c: "#facc15", cls: "animate-fairy-a" },
    { x: 295, y: 26, c: "#d9488a", cls: "animate-fairy-b" },
    { x: 375, y: 20, c: "#4ade80", cls: "animate-fairy-a" },
    { x: 455, y: 25, c: "#3cbadb", cls: "animate-fairy-b" },
    { x: 535, y: 20, c: "#facc15", cls: "animate-fairy-a" },
    { x: 615, y: 25, c: "#d9488a", cls: "animate-fairy-b" },
    { x: 695, y: 20, c: "#3cbadb", cls: "animate-fairy-a" },
    { x: 775, y: 25, c: "#facc15", cls: "animate-fairy-b" },
  ]

  return (
    <div className="w-full overflow-hidden select-none pointer-events-none">
      <svg viewBox="0 0 840 44" preserveAspectRatio="none" className="w-full h-9 sm:h-11 block" aria-hidden="true">
        <rect x="0" y="16" width="840" height="7" rx="2" fill={isNight ? "#3f2a47" : "#a96b38"} stroke={isNight ? "#1e1226" : "#6b3e19"} strokeWidth="2" />
        <rect x="0" y="31" width="840" height="7" rx="2" fill={isNight ? "#34223b" : "#965c2e"} stroke={isNight ? "#1e1226" : "#6b3e19"} strokeWidth="2" />
        {posts.map((i) => {
          const x = 14 + i * 60
          return (
            <g key={i}>
              <path
                d={`M${x} 44 V11 L${x + 13} 3 L${x + 26} 11 V44 Z`}
                fill={isNight ? "#56395f" : "#d6975c"}
                stroke={isNight ? "#1c1024" : "#6b3e19"}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path d={`M${x + 5} 13 V40`} stroke={isNight ? "#7d568a" : "#f3c694"} strokeWidth="2.5" strokeLinecap="round" opacity="0.5" />
              <circle cx={x + 13} cy="19" r="2" fill={isNight ? "#1f1529" : "#6b3e19"} />
              <circle cx={x + 13} cy="34" r="2" fill={isNight ? "#1f1529" : "#6b3e19"} />
            </g>
          )
        })}
        {isNight && (
          <g>
            <path d="M0 14 Q95 32 190 14 T380 14 T570 14 T760 14 L840 22" fill="none" stroke="#1e1b4b" strokeWidth="2.5" />
            {bulbs.map((b, idx) => (
              <g key={idx} className={b.cls}>
                <circle cx={b.x} cy={b.y} r="10" fill={b.c} fillOpacity="0.32" />
                <circle cx={b.x} cy={b.y} r="4.5" fill={b.c} stroke="#ffffff" strokeWidth="1.2" />
              </g>
            ))}
          </g>
        )}
      </svg>
    </div>
  )
}

/** 荒地帆布 + 交叉铁链 */
export function LockedTarpSvg() {
  return (
    <svg viewBox="0 0 220 120" className="w-full h-full absolute inset-0 pointer-events-none" preserveAspectRatio="none" aria-hidden="true">
      <path d="M8 14 Q110 4 212 16 L206 108 Q110 118 14 106 Z" fill="#78716c" fillOpacity="0.28" />
      <line x1="16" y1="18" x2="204" y2="104" stroke="#475569" strokeWidth="6" strokeDasharray="11 5" strokeLinecap="round" />
      <line x1="16" y1="18" x2="204" y2="104" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="11 5" strokeLinecap="round" />
      <line x1="204" y1="18" x2="16" y2="104" stroke="#475569" strokeWidth="6" strokeDasharray="11 5" strokeLinecap="round" />
      <line x1="204" y1="18" x2="16" y2="104" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="11 5" strokeLinecap="round" />
      <circle cx="18" cy="20" r="4.5" fill="#94a3b8" stroke="#334155" strokeWidth="2" />
      <circle cx="202" cy="20" r="4.5" fill="#94a3b8" stroke="#334155" strokeWidth="2" />
      <circle cx="18" cy="102" r="4.5" fill="#94a3b8" stroke="#334155" strokeWidth="2" />
      <circle cx="202" cy="102" r="4.5" fill="#94a3b8" stroke="#334155" strokeWidth="2" />
    </svg>
  )
}

/** 卡通斑点狗头像（看门狗占位用） */
export function SpottedDogIcon({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <ellipse cx="14" cy="30" rx="8" ry="13" transform="rotate(16 14 30)" fill="#1e293b" stroke="#0f172a" strokeWidth="2.4" />
      <ellipse cx="50" cy="30" rx="8" ry="13" transform="rotate(-16 50 30)" fill="#1e293b" stroke="#0f172a" strokeWidth="2.4" />
      <rect x="15" y="11" width="34" height="36" rx="16" fill="#ffffff" stroke="#1e293b" strokeWidth="2.6" />
      <circle cx="24" cy="20" r="5" fill="#1e293b" />
      <circle cx="40" cy="18" r="3" fill="#1e293b" />
      <circle cx="42" cy="34" r="3.6" fill="#1e293b" />
      <circle cx="25" cy="29" r="3.2" fill="#0f172a" />
      <circle cx="24" cy="27.8" r="1.1" fill="#ffffff" />
      <circle cx="39" cy="29" r="3.2" fill="#0f172a" />
      <circle cx="38" cy="27.8" r="1.1" fill="#ffffff" />
      <ellipse cx="20" cy="34" rx="3" ry="1.8" fill="#fda4af" />
      <ellipse cx="44" cy="34" rx="3" ry="1.8" fill="#fda4af" />
      <ellipse cx="32" cy="35" rx="4.8" ry="3.2" fill="#0f172a" />
      <path d="M27.5 40 Q32 44.5 36.5 40" stroke="#1e293b" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M30 41.5 C30 46.5, 34 46.5, 34 41.5 Z" fill="#fb7185" />
      <rect x="20" y="45" width="24" height="7" rx="3.5" fill="#d9488a" stroke="#831843" strokeWidth="2.2" />
      <circle cx="32" cy="52" r="4.2" fill="#facc15" stroke="#854d0e" strokeWidth="2" />
    </svg>
  )
}

/** 小骨头装饰 */
export function DogBoneIcon({ className = "w-6 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 20" fill="none" className={className} aria-hidden="true">
      <path
        d="M9 6 C6 3, 2 5, 3 9 C1 12, 5 16, 9 13 L31 13 C35 16, 39 12, 37 9 C38 5, 34 3, 31 6 Z"
        fill="#fffbeb"
        stroke="#92400e"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** 好友门牌上晃动的「可偷！」小辣椒角标 */
export function StealChiliCharm({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M14 5 C15 3, 17 2, 19 3" stroke="#15803d" strokeWidth="2.2" strokeLinecap="round" />
      <path
        d="M15 6 C20 8, 19 18, 9 21 C7 21.5, 5 19.5, 7 18 C11 15, 11 11, 12 7 C12.5 5.5, 14 5.5, 15 6 Z"
        fill="#ef4444"
        stroke="#7f1d1d"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M14.5 9.5 C15.2 11.5, 14.5 14, 12.8 15.8" stroke="#fecaca" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}
