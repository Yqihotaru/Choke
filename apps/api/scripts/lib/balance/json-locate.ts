// 在 JSON 原文里定位数字叶子并原地替换，只改数值，不动缩进、换行和键序。
// 导表靠它把改动压到最小：没变的行一个字节都不会动，git diff 只会出现真正改了的数。

export type JsonNode =
  | { kind: "num"; start: number; end: number; value: number }
  | { kind: "str"; start: number; end: number; value: string }
  | { kind: "lit"; start: number; end: number }
  | { kind: "arr"; start: number; end: number; items: JsonNode[] }
  | { kind: "obj"; start: number; end: number; entries: { key: string; node: JsonNode }[] }

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const LITERAL = /true|false|null/y

export function parseJsonAst(text: string): JsonNode {
  let pos = 0

  const fail = (message: string): never => {
    throw new Error(`JSON 第 ${text.slice(0, pos).split("\n").length} 行：${message}`)
  }
  const skip = () => {
    while (pos < text.length && /[\s\uFEFF]/.test(text[pos]!)) pos += 1
  }
  const match = (re: RegExp): string | undefined => {
    re.lastIndex = pos
    return re.exec(text)?.[0]
  }

  function string(): Extract<JsonNode, { kind: "str" }> {
    const start = pos
    pos += 1
    while (pos < text.length && text[pos] !== '"') pos += text[pos] === "\\" ? 2 : 1
    if (text[pos] !== '"') fail("字符串没有结束")
    pos += 1
    return { kind: "str", start, end: pos, value: JSON.parse(text.slice(start, pos)) as string }
  }

  function value(): JsonNode {
    skip()
    const start = pos
    const ch = text[pos]
    if (ch === "{") {
      pos += 1
      const entries: { key: string; node: JsonNode }[] = []
      skip()
      if (text[pos] === "}") pos += 1
      else {
        for (;;) {
          skip()
          if (text[pos] !== '"') fail("对象的键必须是字符串")
          const key = string().value
          skip()
          if (text[pos] !== ":") fail("缺少冒号")
          pos += 1
          entries.push({ key, node: value() })
          skip()
          if (text[pos] === ",") pos += 1
          else if (text[pos] === "}") {
            pos += 1
            break
          } else fail("对象里缺少逗号或右花括号")
        }
      }
      return { kind: "obj", start, end: pos, entries }
    }
    if (ch === "[") {
      pos += 1
      const items: JsonNode[] = []
      skip()
      if (text[pos] === "]") pos += 1
      else {
        for (;;) {
          items.push(value())
          skip()
          if (text[pos] === ",") pos += 1
          else if (text[pos] === "]") {
            pos += 1
            break
          } else fail("数组里缺少逗号或右方括号")
        }
      }
      return { kind: "arr", start, end: pos, items }
    }
    if (ch === '"') return string()
    const num = match(NUMBER)
    if (num !== undefined) {
      pos += num.length
      return { kind: "num", start, end: pos, value: Number(num) }
    }
    const lit = match(LITERAL)
    if (lit !== undefined) {
      pos += lit.length
      return { kind: "lit", start, end: pos }
    }
    return fail(`看不懂的字符 ${JSON.stringify(ch)}`)
  }

  const root = value()
  skip()
  if (pos < text.length) fail("根节点之后还有多余内容")
  return root
}

// ---------- 路径 ----------
// 写法：card.levelExpTotal.L、card.levelCurve.normal[2][1]、boxes.daily-packs.resources[id=coins].worth
// 方括号里是数字 = 数组下标；是 key=value = 在对象数组里找 key 等于 value 的那一项

type Seg = { key: string } | { index: number } | { field: string; equals: string }

export function parsePath(path: string): Seg[] {
  const segs: Seg[] = []
  const re = /([^.[\]]+)|\[([^\]]*)\]/g
  for (let m = re.exec(path); m; m = re.exec(path)) {
    if (m[1] !== undefined) segs.push({ key: m[1] })
    else if (/^\d+$/.test(m[2]!)) segs.push({ index: Number(m[2]) })
    else {
      const eq = m[2]!.indexOf("=")
      if (eq <= 0) throw new Error(`路径 ${path} 里的 [${m[2]}] 既不是下标也不是 key=value`)
      segs.push({ field: m[2]!.slice(0, eq), equals: m[2]!.slice(eq + 1) })
    }
  }
  if (segs.length === 0) throw new Error("路径是空的")
  return segs
}

export function resolvePath(root: JsonNode, path: string): JsonNode | undefined {
  let node: JsonNode | undefined = root
  for (const seg of parsePath(path)) {
    if (!node) return undefined
    if ("key" in seg) node = node.kind === "obj" ? node.entries.find((e) => e.key === seg.key)?.node : undefined
    else if ("index" in seg) node = node.kind === "arr" ? node.items[seg.index] : undefined
    else {
      node =
        node.kind === "arr"
          ? node.items.find((item) => {
              if (item.kind !== "obj") return false
              const hit = item.entries.find((e) => e.key === seg.field)?.node
              return hit !== undefined && (hit.kind === "str" || hit.kind === "num") && String(hit.value) === seg.equals
            })
          : undefined
    }
  }
  return node
}

/** 某个节点下所有数字叶子（用来检查表有没有漏掉 JSON 里的键） */
export function numberLeaves(node: JsonNode, prefix = ""): { path: string; node: Extract<JsonNode, { kind: "num" }> }[] {
  if (node.kind === "num") return [{ path: prefix, node }]
  if (node.kind === "obj") return node.entries.flatMap((e) => numberLeaves(e.node, prefix ? `${prefix}.${e.key}` : e.key))
  if (node.kind === "arr") return node.items.flatMap((item, i) => numberLeaves(item, `${prefix}[${i}]`))
  return []
}

export interface TextPatch {
  start: number
  end: number
  text: string
}

export function applyPatches(source: string, patches: TextPatch[]): string {
  let out = source
  for (const p of [...patches].sort((a, b) => b.start - a.start)) out = out.slice(0, p.start) + p.text + out.slice(p.end)
  return out
}
