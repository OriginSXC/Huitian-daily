import fetch from "node-fetch"
import { get as cfg } from "./config.js"

/**
 * 网络请求。连不上的主机短时间内不再碰：有的代理环境（proxychains）连接是同步的，
 * 连一个不通的地址就会把整个机器人卡住好几秒，十几张封面挨个试会卡上一分钟。
 */

export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"

const hosts = new Map() // 主机 → { fails, until, ok, okAt, probe, busy, queue }

const ALIVE = 60e3 // 这么久以内成功过，就当主机是通的
const ALIVE_LIMIT = 5

/**
 * @param limit  连续几次连不上就先歇着
 * @param rest   歇多久（毫秒）
 * @param slow    超时算几次，默认 1；偶尔慢一下不等于不通
 * @param probe  还没连通过的主机，先放一个请求探路，其余等它的结果
 * @param parallel  同一主机最多同时几个请求，多的排队
 */
async function guarded(key, { limit, rest, probe, slow = 1, parallel = Infinity }, run) {
  if (!hosts.has(key)) hosts.set(key, { fails: 0, until: 0, ok: false, okAt: 0, probe: null, busy: 0, queue: [] })
  const h = hosts.get(key)
  if (probe && !h.ok && h.probe) await h.probe
  while (h.busy >= parallel && h.until <= Date.now()) await new Promise(r => h.queue.push(r))
  if (h.until > Date.now()) throw Object.assign(new Error(`${key} 刚才连不上，暂不重试`), { skipped: true })

  let done
  if (probe && !h.ok && !h.probe) h.probe = new Promise(r => { done = r })
  h.busy++
  try {
    const res = await run()
    h.ok = true
    h.okAt = Date.now()
    h.fails = 0
    return res
  } catch (e) {
    // 有 HTTP 状态码说明主机是通的，只算超时和连接失败
    if (!e.status && (e.name === "AbortError" || e.type === "system")) {
      // 刚刚还通的主机偶尔超时一两张很正常，连着好几次才算断了
      const alive = Date.now() - h.okAt < ALIVE
      if (!alive) h.ok = false
      h.fails += e.name === "AbortError" ? slow : 1
      if (h.fails >= (alive ? Math.max(limit, ALIVE_LIMIT) : limit)) {
        h.ok = false
        h.until = Date.now() + rest
        h.fails = 0
      }
    }
    throw e
  } finally {
    h.busy--
    h.queue.splice(0).forEach(go => go())
    if (done) {
      h.probe = null
      done()
    }
  }
}

async function request(url, { timeout, ...opts }, read, rule) {
  const host = new URL(url).host
  return guarded(rule.key + host, rule, async () => {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeout ?? cfg("api").timeout_ms ?? 15_000)
    try {
      const res = await fetch(url, { ...opts, signal: ctl.signal })
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { status: res.status })
      return await read(res)
    } finally {
      clearTimeout(timer)
    }
  })
}

const API_RULE = { key: "", limit: 2, rest: 50e3 } // 要短于 report.push_retry_delay_ms，推送重试时能再试
// 容易不通的主机（图床、豆瓣）：一次连不上就歇 5 分钟，并发时先放一个探路
const FRAGILE = { limit: 1, rest: 5 * 60e3, probe: true }
const IMG_RULE = { key: "图片 ", ...FRAGILE, parallel: 8 } // 一次几十张，全挤在一起容易超时
const FRAGILE_RULE = { key: "", ...FRAGILE, slow: 0.5 }

/** @param opts.fragile  这个主机在部分网络下连不通，失败一次就先跳过 */
export const getJson = (url, { fragile, ...opts } = {}) => request(url, opts, r => r.json(), fragile ? FRAGILE_RULE : API_RULE)
export const getText = (url, opts = {}) => request(url, opts, r => r.text(), API_RULE)
export const getBuffer = (url, opts = {}) => request(url, opts, async r => Buffer.from(await r.arrayBuffer()), API_RULE)

/**
 * 抓取远程图片并转成 base64 data URI，失败/超时返回空串。
 * 渲染前用它把外链图内联进模板，避免 Chromium 穿代理实时加载外链图
 * 导致 networkidle 一直不触发、goto 超时（整张日报作废）。
 * 非 http(s) 值原样返回（本地路径/已是 data URI 时不动它）。
 * 传数组则依次尝试，取第一张抓成功的（如高清封面失败退回小图）。
 */
export async function fetchImageDataURI(url, timeout, again = true) {
  if (Array.isArray(url)) {
    for (const u of url) {
      const got = await fetchImageDataURI(u, timeout)
      if (got) return got
    }
    return ""
  }
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return typeof url === "string" ? url : ""
  // 这几家图床都按来源页放行
  const Referer = /\.doubanio\.com\//.test(url) ? "https://m.douban.com/" : /\.gtimg\.com\//.test(url) ? "https://sports.qq.com/" : "https://www.bilibili.com/"
  try {
    return await request(url, { timeout: timeout ?? cfg("api").image_timeout_ms ?? 8_000, headers: { "User-Agent": UA, Referer } }, async res => {
      const type = (res.headers.get("content-type") || "image/png").split(";")[0].trim()
      return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`
    }, IMG_RULE)
  } catch (e) {
    // 超时的再试一次；主机真断了的话已经被标记跳过，会立刻返回
    return again && !e.status && !e.skipped ? fetchImageDataURI(url, timeout, false) : ""
  }
}
