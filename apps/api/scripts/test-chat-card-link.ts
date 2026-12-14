/**
 * 聊天里卡片分享链接的识别：只认本站的 /cards/<uuid>，中文里链接后面直接跟字也要认，外站不认。
 *
 *   pnpm --filter @choke/api exec tsx scripts/test-chat-card-link.ts
 */
import assert from "node:assert/strict"

import { findCardLink } from "@choke/shared/chat"

const SITE = "https://choke.example"
const ID = "475e1c9a-ed5a-4b57-b177-0444feae4baa"

const find = (text: string) => findCardLink(text, SITE)

assert.deepEqual(find(`${SITE}/cards/${ID}`), { uuid: ID, rest: "" }, "只贴链接")
assert.deepEqual(find(`看看这张 ${SITE}/cards/${ID} 怎么样`), { uuid: ID, rest: "看看这张 怎么样" }, "链接在中间，空白收拢")
assert.deepEqual(find(`看看这张 ${SITE}/cards/${ID}，怎么样`), { uuid: ID, rest: "看看这张，怎么样" }, "链接后面直接跟中文标点和字")
assert.deepEqual(find(`${SITE}/cards/${ID}。`), { uuid: ID, rest: "。" }, "链接后面的句号不算链接")
assert.deepEqual(find(`(${SITE}/cards/${ID})`), { uuid: ID, rest: "()" }, "括号里")
assert.deepEqual(find(`/cards/${ID}`), { uuid: ID, rest: "" }, "不带域名的站内路径也认")
assert.deepEqual(find(`${SITE}/cards/${ID}?from=chat#top`), { uuid: ID, rest: "" }, "带查询串和锚点一起去掉")
assert.equal(find(`${SITE}/cards/${ID.toUpperCase()}`)?.uuid, ID, "大写 uuid 统一成小写")

assert.equal(find(`https://evil.example/cards/${ID}`), null, "外站的不认")
assert.equal(find(`http://choke.example/cards/${ID}`), null, "协议不同算不同站点")
assert.equal(find(`${SITE}.evil.example/cards/${ID}`), null, "域名只是前缀相同的不认")
assert.equal(find(`${SITE}/cards/not-a-uuid`), null, "uuid 格式不对")
assert.equal(find(`${SITE}/cards/${ID}0`), null, "uuid 后面还连着字符，不是完整的 uuid")
assert.equal(find(`${SITE}/market/cards/${ID}`), null, "路径不是 /cards/ 开头")
assert.equal(find(`${SITE}/albums`), null, "不是卡片页")
assert.equal(find("普通的一句话"), null, "没有链接")
assert.equal(find(""), null, "空文字")

// 先出现外站的，后面还有本站的：外站那条跳过，认本站的
assert.equal(find(`https://evil.example/cards/${ID} 和 ${SITE}/cards/${ID}`)?.uuid, ID, "跳过外站继续找")

console.log("chat-card-link 全部通过")
