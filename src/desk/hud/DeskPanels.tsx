import { useState, type Ref } from "react"

import type { ApiUserCard } from "@/desk/session/api"
import type { DeskRun } from "@/desk/expedition/useDeskRun"
import { OBJECT_META } from "@/desk/lib/objects"
import type { PanelHandle, PanelId } from "@/desk/lib/panels"
import { AlbumPanel } from "@/desk/panels/cards/AlbumPanel"
import { BackpackPanel } from "@/desk/panels/cards/BackpackPanel"
import { CardBook, isBookShelf } from "@/desk/panels/cards/CardBook"
import { DeckPanel } from "@/desk/panels/cards/DeckPanel"
import { CodexPanel } from "@/desk/panels/cards/CodexPanel"
import { ExpeditionPanel } from "@/desk/panels/battle/ExpeditionPanel"
import { AccountPanel } from "@/desk/panels/player/AccountPanel"
import { GachaPanel, type PoolId } from "@/desk/panels/shop/GachaPanel"
import { MarketPanel } from "@/desk/panels/shop/MarketPanel"
import { QuestBoard } from "@/desk/panels/quests/QuestBoard"
import { ShopStall } from "@/desk/panels/shop/ShopStall"
import { MailTray } from "@/desk/panels/mail/MailTray"
import { isHintId, type HintId } from "@/tutorial/hints"
import { PanelHint } from "@/tutorial/PanelHint"
import type { TutorialStep } from "@/tutorial/types"
import {
  isMarketReadOnly,
  isModuleClosed,
  isModuleUnlocked,
  lockHintOf,
} from "@/tutorial/unlocks"

import { HudIcon, type HudIconName } from "./HudIcon"
import { HudPanel, HudTitle } from "./HudPanel"
import "./desk-panels.css"
import { useT } from "@/i18n/messages"

/** 桌面打开面板需要的全部数据和回调（桌面持有） */
export interface DeskPanelsProps {
  ref?: Ref<PanelHandle>
  panel: PanelId
  accountTab?: "about"
  /** 打开时从哪里展开（视口坐标，通常是被点的物件中心） */
  origin?: { x: number; y: number } | null
  userId: string | null
  username: string | null
  publicId?: number | null
  avatarUrl?: string | null
  coins?: number
  hero?: ApiUserCard | null
  onSelect: (id: PanelId) => void
  onClose: () => void
  onLogout?: () => void
  onHeroClaimed?: () => void
  level: number
  tutorialDone: boolean
  tutorialStep: TutorialStep
  linkedAccount: boolean
  onLocked?: (id: PanelId, need: number) => void
  /** 远征状态（桌面持有，远征面板和桌上铺开的地图共用） */
  run: DeskRun
  notify: (text: string, kind?: "info" | "success" | "error") => void
  /** 邮件里收下了附件：刷新钱包、卡包、卡牌和等级 */
  onMailGranted: () => void
}

export const PANEL_ICON: Record<PanelId, HudIconName> = {
  codex: "codex",
  about: "about",
  album: "album",
  deck: "deck",
  battle: "map",
  market: "shop",
  account: "account",
  quests: "flag",
  shop: "shop",
  mail: "mail",
  packs: "packs",
  backpack: "backpack",
}

/**
 * 浮在桌面上的实体板（DeskStage）和自带边框的道具（任务板）；卡册 / 图鉴那本书另算。
 */
const BARE_PANELS = new Set<PanelId>([
  "quests",
  "packs",
  "shop",
  "deck",
  "mail",
  "backpack",
  "account",
  "market",
  "battle",
])

/** 毕业后第一次打开这个面板时讲哪条提示；市场没解锁时讲怎么解锁 */
function hintFor(panel: PanelId, unlocked: boolean): HintId | null {
  if (panel === "market") return unlocked ? "market" : "market-locked"
  return isHintId(panel) ? panel : null
}

/**
 * 一物一界面：按 panel 渲染对应物件的 HUD 界面。
 * 卡册和图鉴共用书籍外壳，图鉴作为卡册书签进入，不再单独占桌面位置。
 */
export function DeskPanels(props: DeskPanelsProps) {
  const { ref, panel, origin, onClose, onSelect } = props
  /** 背包里点「去抽卡」时带过来的卡池 */
  const [gachaPool, setGachaPool] = useState<PoolId>("normal")
  const openGacha = (pool: PoolId) => {
    setGachaPool(pool)
    onSelect("packs")
  }
  const meta = OBJECT_META[panel]
  const progress = {
    level: props.level,
    tutorialDone: props.tutorialDone,
    tutorialStep: props.tutorialStep,
    linkedAccount: props.linkedAccount,
  }
  const unlocked = isModuleUnlocked(panel, progress)
  /** 市场只差绑定 osu!（教程做完、等级够了）：照样能逛，买卖换成去绑定的引导 */
  const marketReadOnly = panel === "market" && isMarketReadOnly(progress)
  const hint =
    props.userId && props.tutorialDone && !isModuleClosed(panel) ? hintFor(panel, unlocked) : null
  const shelf = isBookShelf(panel) ? panel : null
  const body = unlocked ? (
    <PanelBody {...props} gachaPool={gachaPool} openGacha={openGacha} />
  ) : marketReadOnly ? (
    <MarketPanel
      userId={props.userId}
      readOnly
      onBindAccount={() => onSelect("account")}
    />
  ) : (
    <LockedPanel panel={panel} hint={lockHintOf(panel, progress)} />
  )

  return (
    <HudPanel
      key={shelf ? "card-book" : panel}
      ref={ref}
      id={panel}
      label={meta.label}
      icon={PANEL_ICON[panel]}
      origin={origin}
      onClose={onClose}
      onOpen={onSelect}
      className={`hud-panel--${panel}`}
      frame={
        ((shelf || BARE_PANELS.has(panel)) && unlocked) || marketReadOnly
          ? "bare"
          : "window"
      }
      placeKey={shelf ? "card-book" : panel}
      dock={shelf ? "left" : "right"}
    >
      {shelf && unlocked ? (
        <CardBook shelf={shelf} progress={progress}>
          {body}
        </CardBook>
      ) : (
        body
      )}
      {hint && <PanelHint key={hint} userId={props.userId} hint={hint} />}
    </HudPanel>
  )
}

function PanelBody(
  props: DeskPanelsProps & {
    gachaPool: PoolId
    openGacha: (pool: PoolId) => void
  }
) {
  const userKey = props.userId ?? "guest"
  switch (props.panel) {
    case "packs":
      return <GachaPanel key={userKey} userId={props.userId} initialPool={props.gachaPool} />
    case "backpack":
      return (
        <BackpackPanel
          key={userKey}
          userId={props.userId}
          onOpenGacha={props.openGacha}
          onHeroClaimed={props.onHeroClaimed}
        />
      )
    case "album":
      return <AlbumPanel key={userKey} userId={props.userId} />
    case "codex":
      return <CodexPanel key={userKey} userId={props.userId} />
    case "deck":
      return <DeckPanel key={userKey} userId={props.userId} notify={props.notify} />
    case "battle":
      return (
        <ExpeditionPanel
          key={userKey}
          userId={props.userId}
          level={props.level}
          run={props.run}
          notify={props.notify}
        />
      )
    case "market":
      return <MarketPanel key={userKey} userId={props.userId} />
    case "account":
      return (
        <AccountPanel
          key={userKey}
          initialTab={props.accountTab}
          userId={props.userId}
          username={props.username}
          publicId={props.publicId}
          avatarUrl={props.avatarUrl}
          level={props.userId ? props.level : undefined}
          hero={props.hero}
          onLogout={props.onLogout}
          onOpenBackpack={() => props.onSelect("backpack")}
          showNotice
        />
      )
    case "shop":
      return (
        <ShopStall
          key={userKey}
          userId={props.userId}
          coins={props.coins ?? 0}
          notify={props.notify}
        />
      )
    case "mail":
      return (
        <MailTray
          key={userKey}
          userId={props.userId}
          notify={props.notify}
          onGranted={props.onMailGranted}
        />
      )
    case "quests":
      return (
        <QuestBoard
          key={userKey}
          userId={props.userId}
          linkedAccount={props.linkedAccount}
          notify={props.notify}
        />
      )
    default:
      return null
  }
}

/** 从链接直接打开了还没解锁，或者总开关关着的面板 */
function LockedPanel({ panel, hint }: { panel: PanelId; hint: string }) {
  const t = useT()
  const meta = OBJECT_META[panel]
  const closed = isModuleClosed(panel)
  return (
    <>
      <HudTitle
        icon={PANEL_ICON[panel]}
        name={meta.label}
        status={t(closed ? "lock.closedTag" : "desk.hud.statusLocked")}
      />
      <div className="desk-panels__locked" role="note">
        <HudIcon name="lock" />
        <b>
          {closed
            ? t("lock.closed", { name: meta.label })
            : t("desk.hud.notUnlocked", { label: meta.label })}
        </b>
        {!closed && <p>{hint}。</p>}
      </div>
    </>
  )
}
