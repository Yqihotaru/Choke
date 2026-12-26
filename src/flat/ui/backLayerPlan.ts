/**
 * 返回层的判断，全是纯函数，不碰浏览器（执行在 backLayer.ts）。
 *
 * 每开一层就在当前地址上多压一条历史，记录里写着它在本页之上第几层（backLayer: 1、2…）。
 * 刷新、换页都不改变这个层数的含义，所以只要拿「记录里的层数」和「实际开着的层数」对账就够了。
 */

/** 这条历史记录是本页之上的第几层；普通页面是 0 */
export function layerDepth(state: unknown): number {
  const depth = (state as { backLayer?: unknown } | null)?.backLayer
  return typeof depth === "number" && Number.isInteger(depth) && depth > 0
    ? depth
    : 0
}

/** 按了返回：落在第 here 层、开着 open 层，要从最上面关几层 */
export function layersToClose(open: number, here: number): number {
  return Math.max(0, open - here)
}

export type LayerMove =
  | { kind: "none" }
  /** 再压几条 */
  | { kind: "push"; count: number }
  /** history.go 的步数：负数收回多压的，正数回到刚退出来的 */
  | { kind: "go"; delta: number }

/**
 * 对账：历史停在第 here 层，应该是第 want 层。
 * ahead 是刚按返回退过的条数：那一层没关成（正忙）时往前走回去，不重新压——
 * 没有点击就压的记录，Chrome 按返回时会直接跳过，玩家就离开整页了。
 */
export function planLayerMove(
  here: number,
  want: number,
  ahead = 0
): LayerMove {
  if (want < here) return { kind: "go", delta: want - here }
  if (want === here) return { kind: "none" }
  if (ahead > 0)
    return { kind: "go", delta: Math.min(ahead, want - here) }
  return { kind: "push", count: want - here }
}

/** 退回来处要走几步：来处上面还压着手机聊天抽屉、弹层时一起退掉 */
export function stepsToPrevious(state: unknown): number {
  const drawer = (state as { chatDrawer?: unknown } | null)?.chatDrawer
  return 1 + (drawer ? 1 : 0) + layerDepth(state)
}
