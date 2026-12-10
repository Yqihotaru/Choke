import type { IconType } from "react-icons"
import {
  LuArmchair,
  LuArrowLeftRight,
  LuBackpack,
  LuBookOpen,
  LuCalendarCheck,
  LuCompass,
  LuHouse,
  LuLayers,
  LuLayoutGrid,
  LuLibraryBig,
  LuPackageOpen,
  LuSprout,
  LuStore,
  LuTrophy,
  LuUserRound,
  LuWarehouse,
} from "react-icons/lu"

/** 导航项 id → 图标：侧栏、底部标签、「更多」页共用 */
export const NAV_ICONS: Record<string, IconType> = {
  home: LuHouse,
  expedition: LuCompass,
  packs: LuPackageOpen,
  supply: LuWarehouse,
  album: LuLibraryBig,
  deck: LuLayers,
  quests: LuCalendarCheck,
  achievements: LuTrophy,
  shop: LuStore,
  codex: LuBookOpen,
  market: LuArrowLeftRight,
  backpack: LuBackpack,
  plantation: LuSprout,
  account: LuUserRound,
  desk: LuArmchair,
  more: LuLayoutGrid,
}
