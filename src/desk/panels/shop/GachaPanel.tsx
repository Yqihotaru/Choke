import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react"

import { playSfx } from "@/audio/sfx"
import { GameCardFace } from "@/card/GameCardFace"
import { RARITIES, type CardFaceData } from "@/card/types"
import type { PackId } from "@choke/shared/content"
import { emitTutorialEvent, requestTutorialStarter } from "@/tutorial/events"
import { useTutorialProgress } from "@/tutorial/store"
import { MultiPackOpener } from "@/flat/packs/MultiPackOpener"
import type { CardData } from "@/desk/lib/types"

import {
  ApiError,
  fetchPackInventory,
  openPack as apiOpenPack,
  openPackBatch,
  type OpenPackResult,
} from "@/desk/session/api"
import { emitDeskData, onDeskData } from "@/desk/session/events"
import {
  GACHA_OPEN_EVENT,
  startCardPointerDrag,
  toDeskCard,
  type GachaOpenDetail,
} from "@/desk/lib/drag"
import { resolvePulledCards } from "@/desk/opening/cards"
import { RARITY_COLOR } from "@/desk/lib/rarity"
import { useGameConfig } from "@/desk/session/useGameConfig"
import { HudIcon } from "@/desk/hud/HudIcon"
import { HudLogin } from "@/desk/hud/HudLogin"
import { usePanel } from "@/desk/hud/HudPanel"
import { GachaRack, GachaRackLogin } from "@/desk/panels/shop/GachaRack"

/** 「跳过动画」：开出的卡直接摆在面板里，方便连抽 */
const SKIP_KEY = "choke.gacha.skipAnim"
const MULTI_OPEN = 5

type MultiSettlement = {
  id: number
  packs: CardData[][]
  pool: PoolId
  bonusCount: number
  skip: boolean
}

export type PoolId = PackId

interface Pool {
  id: PoolId
  name: string
  /** 活动包：库存为 0 时隐藏 */
  event?: boolean
}

const POOLS: Pool[] = [
  { id: "starter", name: "新手", event: true },
  { id: "normal", name: "普通" },
  { id: "golden", name: "黄金" },
  { id: "radiant", name: "璀璨" },
  { id: "sky", name: "天穹" },
  { id: "prism", name: "棱彩" },
  { id: "bulk", name: "补给" },
]

/** 把服务端结果解析成卡面，详情拿不到的卡用结果里的字段兜底 */
async function resolveFaces(result: OpenPackResult) {
  const allPulled = result.bonus
    ? [...result.results, result.bonus]
    : result.results
  const pulled = await resolvePulledCards(allPulled)
  return pulled.map((face, index) => ({
    ...face,
    userCardId: allPulled[index]!.userCardId,
  }))
}

/**
 * 抽卡台：桌面压暗，各卡池的迷你卡包摊在底下，选中的抬到桌垫正中。
 * 点抬起的卡包就交给桌面的开包层：卡包从这里飞到面前，在开包层里撕开、抽卡、翻牌；
 * 打开「跳过动画」时，开出的卡直接摆在桌垫上。
 */
export function GachaPanel({
  userId,
  initialPool = "normal",
}: {
  userId: string | null
  initialPool?: PoolId
}) {
  const panel = usePanel()
  /** null = 还没手动选过：有活动包时默认停在活动包上 */
  const [picked, setPool] = useState<PoolId | null>(
    initialPool === "normal" ? null : initialPool
  )
  const [ownerId, setOwnerId] = useState(userId)
  const [cards, setCards] = useState<(CardFaceData & { userCardId: number })[]>(
    []
  )
  const [multi, setMulti] = useState<MultiSettlement | null>(null)
  const [resultPool, setResultPool] = useState<PoolId | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [packs, setPacks] = useState<{
    userId: string
    data: Record<string, number>
  } | null>(null)
  const [packsFailed, setPacksFailed] = useState(false)
  const config = useGameConfig()
  const [skipAnim, setSkipAnim] = useState(
    () => localStorage.getItem(SKIP_KEY) === "1"
  )
  const tutorial = useTutorialProgress(userId)
  /** 抬到面前的卡包，开包层从这里放大出来 */
  const artRef = useRef<HTMLButtonElement>(null)
  const ownerRef = useRef<{ userId: string | null } | null>(null)
  const requestRef = useRef<object | null>(null)
  const multiSeq = useRef(0)
  /** 已经交给开包层：面板正在收起，再点也不能多开一包 */
  const handedOff = useRef(false)

  // 账号切换不能沿用上一位玩家的结果或加载状态。
  if (ownerId !== userId) {
    setOwnerId(userId)
    setCards([])
    setMulti(null)
    setResultPool(null)
    setLoading(false)
    setError(null)
    setPacksFailed(false)
  }

  useLayoutEffect(() => {
    ownerRef.current = { userId }
    requestRef.current = null
    return () => {
      ownerRef.current = null
      requestRef.current = null
    }
  }, [userId])

  const loadPacks = useCallback(
    (isCurrent: () => boolean = () => true) => {
      if (!userId) return
      fetchPackInventory(userId)
        .then((data) => {
          if (!isCurrent()) return
          setPacks({ userId, data: data.packs })
          setPacksFailed(false)
        })
        .catch(() => {
          if (isCurrent()) setPacksFailed(true)
        })
    },
    [userId]
  )

  useEffect(() => {
    let cancelled = false
    loadPacks(() => !cancelled)
    return () => {
      cancelled = true
    }
  }, [loadPacks])

  // 桌面补发新手卡包后，面板里的库存数字要跟上
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const off = onDeskData("packs", () => loadPacks(() => !cancelled))
    return () => {
      cancelled = true
      off()
    }
  }, [userId, loadPacks])

  const packSize = config?.packSize ?? 5
  const currentPacks = packs && packs.userId === userId ? packs.data : null
  const visiblePools = POOLS.filter(
    (item) => !item.event || (currentPacks?.[item.id] ?? 0) > 0
  )
  const fallbackPool =
    visiblePools.find((item) => item.event)?.id ?? initialPool
  const wanted = picked ?? fallbackPool
  // 活动包开完就隐藏，选中的包消失时回到普通包
  const pool: PoolId = visiblePools.some((item) => item.id === wanted)
    ? wanted
    : "normal"
  const current = POOLS.find((item) => item.id === pool) ?? POOLS[0]!
  const catalog = config?.packs.find((item) => item.id === pool)
  const packCount = currentPacks?.[pool] ?? 0
  const inventoryUnknown = packsFailed && !currentPacks
  const showResults = cards.length > 0
  const canOpen = !!userId && !loading && packCount > 0 && !inventoryUnknown

  function selectPool(id: PoolId) {
    if (id === pool || loading) return
    playSfx("pick")
    setPool(id)
    setCards([])
    setError(null)
  }

  function toggleSkip() {
    const next = !skipAnim
    setSkipAnim(next)
    localStorage.setItem(SKIP_KEY, next ? "1" : "0")
  }

  async function handleOpenPack() {
    const owner = ownerRef.current
    if (!userId || owner?.userId !== userId || requestRef.current) return

    // 对写请求只放弃过期的展示结果，不中止可能已经消耗卡包的 POST。
    const request = {}
    requestRef.current = request
    const isCurrent = () =>
      ownerRef.current === owner && requestRef.current === request
    let consumed = false
    setError(null)

    // 服务端请求：卡包一旦核销就要记账，展示是否还需要由调用方决定
    const requestPack = async () => {
      let result: OpenPackResult
      try {
        result = await apiOpenPack(pool, packSize)
      } catch (reason) {
        // 没库存了或请求没有明确结果：库存数字以服务端为准重新读一次
        const code = reason instanceof ApiError ? reason.code : undefined
        if (code === "no_packs" || code === "timeout" || code === "network") {
          loadPacks(() => ownerRef.current === owner)
        }
        throw new Error(reason instanceof Error ? reason.message : "开包失败", {
          cause: reason,
        })
      }
      consumed = true
      if (result.packs && ownerRef.current === owner) {
        setPacks({ userId, data: result.packs })
      }
      emitDeskData("packs")
      return { result, faces: await resolveFaces(result) }
    }

    try {
      if (!skipAnim) {
        // 有开包层：开包层撕开时才由桌面请求服务端，面板这里不提前核销。
        const art = artRef.current?.getBoundingClientRect()
        const handled = window.dispatchEvent(
          new CustomEvent<GachaOpenDetail>(GACHA_OPEN_EVENT, {
            cancelable: true,
            detail: {
              userId,
              pool,
              rect:
                art && art.width > 0
                  ? {
                      left: art.left,
                      top: art.top,
                      width: art.width,
                      height: art.height,
                    }
                  : undefined,
              open: async () => {
                const { result, faces } = await requestPack()
                return { packs: result.packs, faces }
              },
            },
          })
        )
        if (handled) {
          handedOff.current = true
          requestRef.current = null
          return
        }
      }

      // 跳过动画，或者桌面已有另一场开包（不覆盖它）：在面板里直接摆卡
      setLoading(true)
      setCards([])
      const { faces } = await requestPack()
      if (!isCurrent()) return
      setCards(faces)
      // 卡一张张拍到桌上，最后按这一包里最好的那张收个尾
      faces.forEach((_, i) =>
        playSfx("deal", { delay: 0.06 + i * 0.09, rate: 0.92 + i * 0.05 })
      )
      const best = Math.max(
        ...faces.map((card) => RARITIES.indexOf(card.rarity))
      )
      playSfx(
        best >= RARITIES.indexOf("L")
          ? "levelup"
          : best >= RARITIES.indexOf("E")
            ? "success"
            : "tab",
        { delay: 0.1 + faces.length * 0.09 }
      )
      if (faces.some((card) => card.foil))
        playSfx("shine", { delay: 0.2 + faces.length * 0.09 })
      emitTutorialEvent("pack-opened")
    } catch (reason) {
      if (!isCurrent()) return
      playSfx("error")
      const message = reason instanceof Error ? reason.message : "开包失败"
      setError(
        consumed
          ? `卡包已开启，卡牌已收入卡册；${message}。请到卡册查看。`
          : message
      )
    } finally {
      if (isCurrent()) {
        requestRef.current = null
        setLoading(false)
      }
    }
  }

  async function drawMulti(target: PoolId, repeating = false) {
    const owner = ownerRef.current
    if (!userId || owner?.userId !== userId || requestRef.current || handedOff.current || (currentPacks?.[target] ?? 0) < MULTI_OPEN) return
    const request = {}
    requestRef.current = request
    if (!repeating) setMulti(null)
    setError(null)
    setLoading(true)
    playSfx("open")
    let consumed = false
    try {
      const result = await openPackBatch(target, MULTI_OPEN)
      consumed = true
      emitDeskData("packs")
      if (requestRef.current !== request) return
      setPacks({ userId, data: result.packs })
      emitTutorialEvent("pack-opened", { count: result.opens.length, left: result.packs[target] })
      const pulled = result.opens.flatMap(({ results, bonus }) => bonus ? [...results, bonus] : results)
      const faces = await resolvePulledCards(pulled)
      if (requestRef.current !== request) return
      let index = 0
      let bonusCount = 0
      const grouped = result.opens.map((open) => {
        const group = open.results.map((card) => toDeskCard(faces[index++]!, card.userCardId))
        if (open.bonus) {
          group.push({ ...toDeskCard(faces[index++]!, open.bonus.userCardId), isBonus: true })
          bonusCount += 1
        }
        return group
      })
      setMulti({
        id: ++multiSeq.current,
        packs: grouped,
        pool: target,
        bonusCount,
        skip: skipAnim,
      })
    } catch (reason) {
      if (requestRef.current !== request) return
      loadPacks(() => ownerRef.current === owner)
      if (repeating) playSfx("error")
      setError(consumed ? "卡包已开启，卡牌已收入卡册，请到卡册查看。" : reason instanceof Error ? reason.message : "连开失败")
    } finally {
      if (requestRef.current === request) {
        requestRef.current = null
        setLoading(false)
      }
    }
  }

  /** 点抬起的卡包：交给开包层（飞到面前，在那里撕开）；跳过动画时在面板里直接开 */
  const openLifted = () => {
    if (!canOpen || handedOff.current) return
    if (skipAnim) playSfx("tear", { volume: 0.7 })
    setResultPool(pool)
    void handleOpenPack()
  }

  const sendAllToDesk = () => {
    if (!cards.length) return
    playSfx("whoosh")
    cards.forEach((_, i) =>
      playSfx("deal", {
        delay: 0.3 + i * 0.07,
        rate: 0.92 + i * 0.05,
        volume: 0.75,
      })
    )
    const payload = cards.map((card) => toDeskCard(card, card.userCardId))
    emitDeskData("cards", payload)
    setCards([])
  }

  const needsStarter =
    !loading &&
    !!userId &&
    !inventoryUnknown &&
    packCount <= 0 &&
    tutorial.tutorialStep === "gacha-open"
  const retryInventory = () => {
    playSfx("click")
    loadPacks()
  }

  if (!userId) {
    return (
      <GachaRackLogin>
        <HudLogin
          icon="packs"
          title="登录后开包"
          text="抽到的卡会直接写入你的账号。"
        />
      </GachaRackLogin>
    )
  }

  const results = showResults ? (
    <div className="gacha-results" aria-busy={loading} aria-live="polite">
      <div className="gacha-results__row">
        {cards.map((card, index) => (
              <div
                className="gacha-results__card"
                // key 用卡实例：拖走一张时，剩下的不会重新挂载、再翻一遍
                key={card.userCardId}
                role="group"
                aria-label={card.name}
                data-rarity={card.rarity}
                style={
                  {
                    "--i": index,
                    "--glow": RARITY_COLOR[card.rarity],
                  } as CSSProperties
                }
                onPointerDown={(event) =>
                  startCardPointerDrag(
                    event,
                    { card: toDeskCard(card, card.userCardId) },
                    {
                      onDrop: () =>
                        setCards((current) =>
                          current.filter(
                            (item) => item.userCardId !== card.userCardId
                          )
                        ),
                    }
                  )
                }
                title="拖到桌面"
              >
                <GameCardFace card={card} />
              </div>
            ))}
      </div>
      {!loading && (
        <div className="gacha-results__actions">
          <p>已收入卡册。想摆到桌上，就把卡拖出去。</p>
          <button
            type="button"
            className="hud-btn hud-btn--ghost"
            disabled={cards.length === 0}
            onClick={sendAllToDesk}
          >
            全部发到桌面
          </button>
          {resultPool === pool && canOpen && (
            <button type="button" className="hud-btn hud-btn--primary" onClick={openLifted}>
              再开一包
            </button>
          )}
          <button type="button" className="hud-btn hud-btn--ghost" onClick={() => setCards([])}>完成</button>
        </div>
      )}
    </div>
  ) : undefined

  return (
    <>
      <GachaRack
        pools={visiblePools.map((item) => ({
          id: item.id,
          name: item.name,
          count: inventoryUnknown ? null : (currentPacks?.[item.id] ?? 0),
        }))}
        pool={pool}
        onSelect={selectPool}
        selectDisabled={loading}
        canOpen={canOpen}
        results={results}
        hint={
          canOpen
            ? skipAnim
              ? "点一下卡包，直接拆开"
              : "点一下卡包，拿到面前撕开"
            : inventoryUnknown
              ? "库存没读出来"
              : `没有${current.name}卡包了`
        }
        onOpen={openLifted}
        artRef={artRef}
        packSize={packSize}
        weights={catalog?.weights}
        foilRate={catalog?.foilRate}
        skip={skipAnim}
        onSkip={toggleSkip}
        skipDisabled={loading}
        notices={
          !multi && (error || (packsFailed && currentPacks)) ? (
            <>
              {error && (
                <p className="gacha-info__error" role="alert">
                  {error}
                </p>
              )}
              {packsFailed && currentPacks && (
                <p className="gacha-info__error" role="alert">
                  库存刷新失败，数量可能不是最新的。
                </p>
              )}
            </>
          ) : null
        }
        actions={
          canOpen && packCount >= MULTI_OPEN ? (
            <button type="button" className="hud-btn hud-btn--primary" onClick={() => void drawMulti(pool)}>
              连开 {MULTI_OPEN} 包
            </button>
          ) : loading ? <p role="status">开包中……</p> : needsStarter ? (
            <button
              type="button"
              className="hud-btn hud-btn--primary"
              onClick={() => {
                playSfx("click")
                requestTutorialStarter()
              }}
            >
              领取新手卡包
            </button>
          ) : packsFailed ? (
            <button
              type="button"
              className="hud-btn"
              onClick={retryInventory}
            >
              <HudIcon name="refresh" />
              重新读取库存
            </button>
          ) : !canOpen && !loading ? (
            <button
              type="button"
              className="hud-btn hud-btn--ghost"
              onClick={() => panel.open("backpack")}
            >
              去背包看看
              <HudIcon name="arrow-right" />
            </button>
          ) : null
        }
      />
      {multi && (
        <MultiPackOpener
          key={multi.id}
          packs={multi.packs}
          pool={multi.pool}
          bonusCount={multi.bonusCount}
          skip={multi.skip}
          remaining={currentPacks?.[multi.pool] ?? 0}
          busy={loading}
          error={error}
          onAgain={() => void drawMulti(multi.pool, true)}
          onClose={() => setMulti(null)}
        />
      )}
    </>
  )
}
