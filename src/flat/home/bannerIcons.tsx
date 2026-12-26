import type { ReactNode } from "react"

/** 大厅横幅按钮右侧圆章里的线条图标，同一套粗细（arcade-lobby.css 的 .arc-banner-svg） */
function BannerIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="arc-banner-svg"
      viewBox="0 0 36 36"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

export function PackIcon() {
  return (
    <BannerIcon>
      <rect x="7" y="5" width="22" height="26" rx="4" strokeWidth="2.2" />
      <path d="M11 10.5h14M18 14.5l3.2 4.5-3.2 4.5-3.2-4.5 3.2-4.5z" />
      <path d="M12 26.5h12" opacity="0.7" />
    </BannerIcon>
  )
}

export function CompassIcon() {
  return (
    <BannerIcon>
      <circle cx="18" cy="18" r="12" strokeWidth="2.2" />
      <path d="M22.8 13.2l-2.6 7-7 2.6 2.6-7 7-2.6z" />
      <circle cx="18" cy="18" r="1.5" fill="currentColor" stroke="none" />
    </BannerIcon>
  )
}

export function UpgradeIcon() {
  return (
    <BannerIcon>
      <path d="M9 17l9-9 9 9" strokeWidth="2.6" />
      <path d="M9 27l9-9 9 9" strokeWidth="2.6" opacity="0.6" />
    </BannerIcon>
  )
}
