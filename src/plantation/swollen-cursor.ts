/**
 * 被看门狗咬肿后的红肿绷带手光标：内联 SVG，尺寸严格控制在 44×44 以保证主流浏览器稳定渲染自定义 cursor
 */
const SWOLLEN_HAND_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
  <g transform="rotate(-14 22 22)">
    <path d="M6 8 L9 11 M10 5 L11 9 M4 13 L8 13" stroke="#ef4444" stroke-width="2" stroke-linecap="round"/>
    <path d="M16 14 C16 9.5 22 9.5 22 14 L22 12.5 C22 8.5 28 8.5 28 13 L28 15 C28 11.5 33.5 12 33.5 16.5 L33.5 25 C33.5 32.5 28.5 37 21.5 37 C14.5 37 10 32.5 10 26 L10 21 C10 17.5 13 17 15.5 18.5 L16 14 Z" fill="#ff7a8a" stroke="#7f1d1d" stroke-width="2" stroke-linejoin="round"/>
    <ellipse cx="22" cy="14.5" rx="6.2" ry="4.4" fill="#ff4d6d" stroke="#7f1d1d" stroke-width="1.5"/>
    <ellipse cx="20.5" cy="13.2" rx="2.2" ry="1.2" fill="#ffc2cc" opacity="0.85"/>
    <rect x="12" y="22.5" width="19.5" height="6.2" rx="2.5" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.3" transform="rotate(-10 21.5 25.5)"/>
    <rect x="13" y="23.5" width="18" height="5.5" rx="2.2" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.3" transform="rotate(14 22 26.2)"/>
    <path d="M21.5 24.1 V27.9 M19.6 26 H23.4" stroke="#ef4444" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="28.2" cy="18.2" r="1.2" fill="#7f1d1d"/>
    <circle cx="30.6" cy="19.4" r="1.1" fill="#7f1d1d"/>
  </g>
</svg>`

const CURSOR_DATA_URI = `url("data:image/svg+xml,${encodeURIComponent(SWOLLEN_HAND_SVG)}") 14 8`

/** 用于狗咬弹窗展示的肿手图标 */
export const SWOLLEN_HAND_PREVIEW_URI = `data:image/svg+xml,${encodeURIComponent(SWOLLEN_HAND_SVG)}`

/** 开关全局肿手光标：靠 html 上的 class 生效，样式见 plantation-social.css */
export function applySwollenHandCursor(active: boolean): void {
  if (typeof document === "undefined") return
  const root = document.documentElement
  if (active) {
    root.style.setProperty("--swollen-cursor", CURSOR_DATA_URI)
    root.classList.add("swollen-hand-active")
  } else {
    root.classList.remove("swollen-hand-active")
    root.style.removeProperty("--swollen-cursor")
  }
}
