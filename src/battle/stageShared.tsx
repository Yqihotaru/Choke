import type { CSSProperties } from "react"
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

import { JobGlyph } from "@/card/CardFace"
import { ELEMENT_COLOR, ELEMENT_LABEL } from "@/card/data"
import type { Element } from "@/card/types"
import type { EnemyIntent, SideSupportUnit } from "@choke/shared/battle/types"

/** classic 和 modern 两套 BattleStage 共用的小件；只放两边完全一致的，有差异的留在各自文件里 */

export function bossBgStyle(background: string): CSSProperties {
  return { "--boss-bg": `url(/battle-bg/${background}.webp)` } as CSSProperties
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
    case "attack":
    default:
      return unit.job ? <JobGlyph job={unit.job} /> : <GiCrossedSwords />
  }
}
