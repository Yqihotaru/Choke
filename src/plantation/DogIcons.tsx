/** 饱满卡通看门斑点狗 SVG（与原型一致） */
export function SpottedDogIcon({ size = 44, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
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

/** 小骨头装饰 SVG */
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
