import { EVENT_POOLS, POOL_ORDER } from "@/desk/lib/rarity"
import { useFlat } from "@/flat/context"
import { HomeHead } from "@/flat/home/HomeHead"
import { Link } from "@/flat/Link"
import { FLAT_ROUTES } from "@/flat/router"
import { packName } from "@/flat/ui/Rewards"

/** 常驻卡池在前，活动包随后，内容表之外的（神秘卡包）排最后 */
const KNOWN_ORDER: readonly string[] = [...POOL_ORDER, ...EVENT_POOLS]

/** 首页的卡包卡：每种卡包还有几包，和去开包的按钮 */
export function PacksCard({ primary }: { primary: boolean }) {
  const { packs } = useFlat()
  const pools = packs
    ? [...KNOWN_ORDER, ...Object.keys(packs).filter((pool) => !KNOWN_ORDER.includes(pool))].filter(
        (pool) => (packs[pool] ?? 0) > 0,
      )
    : []

  const total = pools.reduce((sum, pool) => sum + (packs?.[pool] ?? 0), 0)

  return (
    <section className={`fl-card home-packs ${primary ? "fl-card--accent" : ""}`}>
      <HomeHead
        major
        eyebrow="卡包"
        tone={total > 0 ? "good" : undefined}
        title={packs === null ? "正在数卡包" : total > 0 ? `${total.toLocaleString("en-US")} 包可开` : "没有卡包了"}
        sub={packs !== null && total === 0 ? "远征、成就和签到都能拿到卡包。" : undefined}
      />
      {packs !== null && pools.length > 0 && (
        <ul className="home-packs__list">
          {pools.map((pool) => (
            <li key={pool}>
              <span>{packName(pool)}</span>
              <span className="bk-num">×{packs?.[pool]}</span>
            </li>
          ))}
        </ul>
      )}
      <Link
        className={`bk-btn bk-btn--block ${primary ? "bk-btn--main" : ""}`}
        to={FLAT_ROUTES.packs}
      >
        开包
      </Link>
    </section>
  )
}
