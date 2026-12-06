import type { SkillDef } from "./types"
import { TANK_BASE_SKILLS } from "./tank-base"
import { WARRIOR_BASE_SKILLS } from "./warrior-base"
import { MAGE_BASE_SKILLS } from "./mage-base"
import { SUPPORT_BASE_SKILLS } from "./support-base"
import { LOWER_TANK_SKILLS } from "./lower-tank"
import { LOWER_WARRIOR_SKILLS } from "./lower-warrior"
import { LOWER_MAGE_SKILLS } from "./lower-mage"
import { LOWER_SUPPORT_SKILLS } from "./lower-support"
import { BREAK_ARCHETYPE_SKILLS } from "./break-archetype"
import { ELEMENTAL_SUPPLY_SKILLS } from "./elemental-supply"
import { EXPANSION_MAGE_SKILLS } from "./expansion-mage"
import { EXPANSION_SUPPORT_SKILLS } from "./expansion-support"
import { EXPANSION_TANK_SKILLS } from "./expansion-tank"
import { EXPANSION_WARRIOR_SKILLS } from "./expansion-warrior"
import { ZERO_COST_SKILLS } from "./zero-cost"
import { ULTIMATE_SKILLS } from "./ultimates"

/** 拼接顺序就是技能表的顺序：抽技能按这个顺序过滤后取下标，不要随意调换 */
export const SKILLS: Record<string, SkillDef> = {
  ...TANK_BASE_SKILLS,
  ...WARRIOR_BASE_SKILLS,
  ...MAGE_BASE_SKILLS,
  ...SUPPORT_BASE_SKILLS,
  ...LOWER_TANK_SKILLS,
  ...LOWER_WARRIOR_SKILLS,
  ...LOWER_MAGE_SKILLS,
  ...LOWER_SUPPORT_SKILLS,
  ...BREAK_ARCHETYPE_SKILLS,
  ...ELEMENTAL_SUPPLY_SKILLS,
  ...EXPANSION_MAGE_SKILLS,
  ...EXPANSION_SUPPORT_SKILLS,
  ...EXPANSION_TANK_SKILLS,
  ...EXPANSION_WARRIOR_SKILLS,
  ...ZERO_COST_SKILLS,
  ...ULTIMATE_SKILLS,
}
