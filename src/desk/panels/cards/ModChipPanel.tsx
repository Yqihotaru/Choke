import { useCallback, useEffect, useState } from "react"
import { LuTrash2 } from "react-icons/lu"

import { marketListingFees } from "@choke/shared/economy"
import { MOD_SLOT_COUNT } from "@choke/shared/mod-chips/rules"
import type { ModChipListingView, ModChipView } from "@choke/shared/mod-chips/view"

import {
  buyModChipListing,
  dismantleModChip,
  fetchModChipListings,
  fetchModChips,
  listModChip,
  setModSlots,
  unlistModChip,
  upgradeModChip,
} from "@/desk/session/api"

const MOD_NAME: Record<string, string> = {
  DT: "加速",
  HD: "隐匿",
  HR: "高压",
  EZ: "宽松",
  NF: "兜底",
  SD: "赌狗",
  FL: "聚光",
}

const SUB_NAME: Record<string, string> = {
  atk: "攻击",
  int: "智力",
  def: "防御",
  hp: "生命",
  crit: "暴击率",
  critDmg: "暴击伤害",
  upkeep: "回合维护",
  interrupt: "打断",
  pen: "穿透",
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : "操作失败，请稍后重试"
}

function chipTitle(chip: ModChipView) {
  return `${chip.kind} ${MOD_NAME[chip.kind] ?? ""} · ${"★".repeat(chip.stars)} · Lv ${chip.level}/${chip.maxLevel}${chip.bound ? " · 绑定" : ""}`
}

function chipStatus(chip: ModChipView, userCardId: number) {
  if (chip.equipped) return chip.equipped.userCardId === userCardId ? "装在这张卡上" : "装在别的卡上"
  if (chip.listed) return "市场挂单中"
  return "空闲"
}

export function ModChipPanel({
  userId,
  userCardId,
  onChanged,
}: {
  userId: string
  userCardId: number
  onChanged?: () => void
}) {
  const [chips, setChips] = useState<ModChipView[]>([])
  const [material, setMaterial] = useState(0)
  const [listings, setListings] = useState<ModChipListingView[]>([])
  const [slots, setSlots] = useState<(number | null)[]>(() => Array.from({ length: MOD_SLOT_COUNT }, () => null))
  const [prices, setPrices] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  // 读完之前不显示「还没有芯片」，免得把加载中 / 读取失败说成空背包
  const [loaded, setLoaded] = useState<"loading" | "ready" | "error">("loading")
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  const load = useCallback(
    () =>
      Promise.all([fetchModChips(userId), fetchModChipListings()]).then(([payload, market]) => {
        setChips(payload.chips)
        setMaterial(payload.material)
        setLoaded("ready")
        setListings(market)
        setSlots(
          Array.from({ length: MOD_SLOT_COUNT }, (_, slot) => {
            const here = payload.chips.find((c) => c.equipped?.userCardId === userCardId && c.equipped.slot === slot)
            return here?.id ?? null
          }),
        )
      }),
    [userId, userCardId],
  )

  useEffect(() => {
    load().catch((err: unknown) => {
      setLoaded((prev) => (prev === "ready" ? prev : "error"))
      setMessage({ text: errorText(err), error: true })
    })
  }, [load])

  const run = async (text: string, action: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      await action()
      await load()
      onChanged?.()
      setMessage({ text, error: false })
    } catch (err) {
      setMessage({ text: errorText(err), error: true })
    } finally {
      setBusy(false)
    }
  }

  // 能放进这张卡的槽：没挂单，且没装在别的卡上（或者就装在这张卡上）
  const selectable = chips.filter((c) => !c.listed && (!c.equipped || c.equipped.userCardId === userCardId))
  const optionsFor = (index: number) =>
    selectable.filter((c) => c.id === slots[index] || !slots.includes(c.id))

  const forSale = listings.filter((l) => l.sellerId !== userId)

  return (
    <div className="bk-box" style={{ display: "grid", gap: 10 }}>
      <div className="bk-label">MOD 芯片 · 升级素材 {material}</div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {slots.map((value, index) => (
          <label key={index} style={{ display: "grid", gap: 4 }}>
            <span className="bk-label">槽 {index + 1}</span>
            <select
              className="bk-input"
              value={value ?? ""}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.value ? Number(event.target.value) : null
                setSlots((prev) => prev.map((v, i) => (i === index ? next : v)))
              }}
            >
              <option value="">空</option>
              {optionsFor(index).map((c) => (
                <option key={c.id} value={c.id}>
                  {chipTitle(c)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button
          type="button"
          className="bk-btn bk-btn--sm bk-btn--main"
          disabled={busy}
          onClick={() => void run("槽位已保存", () => setModSlots(userId, userCardId, slots))}
        >
          保存槽位
        </button>
      </div>

      {loaded === "loading" ? (
        <p className="bk-label">正在读取芯片背包…</p>
      ) : loaded === "error" ? (
        <p className="bk-label">芯片背包没读出来，关掉卡牌详情再打开试试。</p>
      ) : chips.length === 0 ? (
        <p className="bk-label">还没有芯片。远征宝箱、精英和 Boss 会掉落，也能在下面的芯片市场买到。</p>
      ) : (
        <ul style={{ display: "grid", gap: 8, listStyle: "none", padding: 0, margin: 0 }}>
          {chips.map((chip) => (
            <li key={chip.id} className="bk-box" style={{ display: "grid", gap: 4 }}>
              <div>{chipTitle(chip)}</div>
              <div className="bk-label" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {chip.subs.map((sub) => (
                  <span key={sub.stat}>
                    {SUB_NAME[sub.stat] ?? sub.stat} +{(sub.value * 100).toFixed(1)}%
                  </span>
                ))}
                <span>{chipStatus(chip, userCardId)}</span>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {chip.upgrade && !chip.listed && (
                  <button
                    type="button"
                    className="bk-btn bk-btn--sm"
                    disabled={busy}
                    onClick={() => void run("已升级", () => upgradeModChip(userId, chip.id))}
                  >
                    升级（{chip.upgrade.coins} 金币 + {chip.upgrade.material} 素材）
                  </button>
                )}
                {!chip.equipped && !chip.listed && (
                  <button
                    type="button"
                    className="bk-btn bk-btn--sm"
                    disabled={busy}
                    onClick={() => void run(`已分解，得到 ${chip.dismantleMaterial} 素材`, () => dismantleModChip(userId, chip.id))}
                  >
                    <LuTrash2 size={14} aria-hidden />
                    分解（+{chip.dismantleMaterial} 素材）
                  </button>
                )}
                {!chip.bound && !chip.equipped && !chip.listed && (
                  <>
                    <input
                      className="bk-input bk-num"
                      inputMode="numeric"
                      placeholder="售价"
                      style={{ width: 100 }}
                      value={prices[chip.id] ?? ""}
                      onChange={(event) => setPrices((prev) => ({ ...prev, [chip.id]: event.target.value }))}
                    />
                    <button
                      type="button"
                      className="bk-btn bk-btn--sm"
                      disabled={busy}
                      onClick={() => {
                        const price = Number(prices[chip.id])
                        if (!Number.isInteger(price) || price <= 0) {
                          setMessage({ text: "先填一个大于 0 的整数售价", error: true })
                          return
                        }
                        const fees = marketListingFees(price)
                        void run(`已挂单（先付税与押金 ${fees.upfrontTotal} 金币）`, () =>
                          listModChip(userId, chip.id, price),
                        )
                      }}
                    >
                      挂单
                    </button>
                  </>
                )}
                {chip.listed && (
                  <button
                    type="button"
                    className="bk-btn bk-btn--sm"
                    disabled={busy}
                    onClick={() => {
                      const id = chip.listingId ?? listings.find((l) => l.sellerId === userId && l.chip.id === chip.id)?.id
                      if (id) void run("已下架", () => unlistModChip(userId, id))
                    }}
                  >
                    下架
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="bk-label">芯片市场</div>
      {forSale.length === 0 ? (
        <p className="bk-label">暂时没有人挂售芯片。</p>
      ) : (
        <ul style={{ display: "grid", gap: 6, listStyle: "none", padding: 0, margin: 0 }}>
          {forSale.map((listing) => (
            <li key={listing.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span>{chipTitle(listing.chip)}</span>
              <b className="bk-num">{listing.price} 金币</b>
              <button
                type="button"
                className="bk-btn bk-btn--sm"
                disabled={busy}
                onClick={() => void run("已购买", () => buyModChipListing(userId, listing.id))}
              >
                购买
              </button>
            </li>
          ))}
        </ul>
      )}

      {message && (
        <p className={`card-detail__message ${message.error ? "is-error" : ""}`} role={message.error ? "alert" : "status"}>
          {message.text}
        </p>
      )}
    </div>
  )
}
