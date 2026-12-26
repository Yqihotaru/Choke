import {
  GiBroadsword,
  GiBrokenShield,
  GiCrossedSwords,
  GiCrown,
  GiFireball,
  GiFlame,
  GiHornedSkull,
  GiMagicPortal,
  GiShield,
  GiStarSwirl,
  GiStoneBlock,
  GiThornyVine,
  GiTrumpetFlag,
} from "react-icons/gi"
import { LuBan, LuHeartPulse, LuShieldCheck } from "react-icons/lu"

import { JobGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR, ELEMENT_LABEL } from "@/card/data"
import type { Element } from "@/card/types"
import type { EnemyIntent, SideSupportUnit } from "@choke/shared/battle/types"

/** classic 和 modern 两套 BattleStage 共用的小件；只放两边完全一致的，有差异的留在各自文件里 */

interface DisplayedHp {
  party?: number
  enemy?: number
}

/** 播放起止时，血条数值相同就沿用现状。 */
export function updateDisplayedHp(previous: DisplayedHp, next: DisplayedHp): DisplayedHp {
  return previous.party === next.party && previous.enemy === next.enemy ? previous : next
}

export function elementColor(element: string) {
  return ELEMENT_COLOR[element as Element] ?? "#8a9099"
}

export function elementLabel(element: string) {
  return ELEMENT_LABEL[element as Element] ?? element
}

export function IntentIcon({ kind }: { kind: EnemyIntent["kind"] }) {
  switch (kind) {
    case "attack":
      return <GiBroadsword />
    case "magic":
      return <GiFireball />
    case "heavy_phys":
      return <GiCrossedSwords />
    case "heavy_magic":
      return <GiStarSwirl />
    case "debuff":
      return <GiHornedSkull />
    case "buff":
      return <GiCrown />
    case "add_support":
      return <GiMagicPortal />
    case "break_support":
      return <GiBrokenShield />
    default:
      return <GiBroadsword />
  }
}

export function SupportKindIcon({ unit }: { unit: SideSupportUnit }) {
  switch (unit.kind) {
    case "defense":
    case "armor":
      return <GiShield />
    case "thorns":
      return <GiThornyVine />
    case "charge":
      return <GiFlame />
    case "shell":
      return <GiStoneBlock />
    case "aura":
      return <GiTrumpetFlag />
    case "barrier":
      return <LuShieldCheck />
    case "regen":
      return <LuHeartPulse />
    case "ward":
      return <GiStarSwirl />
    case "suppression":
      return <LuBan />
    case "attack":
    default:
      return unit.job ? <JobGlyph job={unit.job} /> : <GiCrossedSwords />
  }
}

/**
 * 新手教程战斗里的短句提示（两套界面一样；只在教学战里渲染，普通战斗不挂这个组件）。
 * place="top"：电脑上贴在舞台顶部中央，手机竖屏隐藏。
 * place="deck"：手机竖屏时在手牌区上方占一条固定高度的横条（有没有提示都占着，战区不会跟着跳），电脑上隐藏。
 * 两个位置各渲染一份，由各自 CSS 按屏幕只显示一个（display:none 的读屏也读不到）。
 * 换了一句就用文字当 key 重新挂载，播一次淡入。
 */
export function TutorialTip({ text, place }: { text: string | null; place: "top" | "deck" }) {
  const tip = text ? (
    <div className={place === "top" ? "choke-tutor-tip choke-tutor-tip--top" : "choke-tutor-tip"} role="status" key={text}>
      {text}
    </div>
  ) : null
  return place === "top" ? tip : <div className="choke-tutor-slot">{tip}</div>
}
