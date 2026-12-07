import type { CSSProperties } from "react"

import { playSfx, setSfxVolume, toggleSfxMute } from "@/audio/sfx"
import { useSfxVolume } from "@/audio/useSfxVolume"
import { useTheme } from "@/components/theme-provider"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudSection } from "@/desk/hud/HudParts"

const THEMES = [
  { id: "dark", label: "暗色" },
  { id: "light", label: "亮色" },
  { id: "system", label: "跟随系统" },
] as const

/** 账号里的设置：外观和音效音量。顶栏的亮色键、静音键改的是同一份 */
export function AccountSettings() {
  const { theme, setTheme } = useTheme()
  const volume = useSfxVolume()
  const percent = Math.round(volume * 100)
  const muted = volume === 0

  return (
    <section className="acct-sec">
      <HudSection icon="gear" title="设置" />
      <div className="acct-set">
        <span className="acct-set__label">外观</span>
        <div className="hud-seg hud-seg--sm" role="group" aria-label="外观">
          {THEMES.map((each) => (
            <button
              key={each.id}
              type="button"
              aria-pressed={theme === each.id}
              onClick={() => setTheme(each.id)}
              data-sfx="toggle"
            >
              {each.label}
            </button>
          ))}
        </div>
      </div>
      <div className="acct-set">
        <span className="acct-set__label">音效</span>
        <button
          type="button"
          className="hud-btn hud-btn--sm acct-mute"
          onClick={toggleSfxMute}
          aria-pressed={muted}
          aria-label={muted ? "恢复音效" : "静音"}
          title={muted ? "已静音，点一下恢复" : "静音"}
          data-sfx="none"
        >
          <HudIcon name={muted ? "volume-off" : "volume"} />
        </button>
        <input
          type="range"
          className="acct-range"
          min={0}
          max={100}
          step={5}
          value={percent}
          aria-label="音效音量"
          aria-valuetext={`${percent}%`}
          style={{ "--p": `${percent}%` } as CSSProperties}
          onChange={(event) => setSfxVolume(Number(event.target.value) / 100)}
          // 松手响一下，听听现在多大声
          onPointerUp={() => playSfx("tick")}
          onKeyUp={() => playSfx("tick")}
        />
        <b className="acct-set__value hud-num">
          {muted ? "静音" : `${percent}%`}
        </b>
      </div>
    </section>
  )
}
