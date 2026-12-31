/**
 * 油价：60s 接口 → 汽油价格网（60s 的原始来源）→ 聚合数据（填了 key 才用）→ 东方财富
 *
 * 60s 的油价抓自汽油价格网，该站海外 CDN 节点回源失败（522），部署在海外的 60s 实例都查不到，
 * 而国内访问正常。所以 60s 失败时直接读源站：国内的机器人能拿到市县价、98# 和调价预测；
 * 海外的机器人连不上，用东方财富的省级价格兜底。
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { OtherApi } from "./constants.js"
import { getJson, getText } from "./http.js"
import { juheGet, juheKey } from "./juhe.js"
import { readSaved, save } from "./store.js"
import { sixBase, sixGet } from "./six.js"

const REGIONS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/oil/regions.json")
const CACHE_TTL = 3600e3
const SIX_DOWN_TTL = 10 * 60e3   // 60s 刚失败过，这段时间内不再试
const SITE_DOWN_TTL = 30 * 60e3  // 源站同理；海外要等 10 秒才报 522，没必要每次都等
const SITE_TIMEOUT = 4_000
const HEDGE_MS = 2_000           // 60s 这么久没回就先把备用源查起来，免得它失败后再从头等

const downUntil = new Map() // 来源 → 恢复重试的时间
const isDown = key => downUntil.get(key) > Date.now()

/** 是来源本身不可用（超时 / 连不上 / 5xx），而不是这个地区查不到 */
function isOutage(e) {
  if (e.skipped) return true
  if (e.status) return e.status >= 500
  return e.name === "AbortError" || e.type === "system" || /HTTP 5\d\d/.test(e.message)
}

async function guard(key, ttl, fn) {
  if (isDown(key)) throw new Error(`${key} 刚失败过，暂不重试`)
  try {
    return await fn()
  } catch (e) {
    if (isOutage(e)) downUntil.set(key, Date.now() + ttl)
    throw e
  }
}

/** 有 92# 或 95# 才算有效；源站个别页面（如深圳）停在 90#/93#/97# 的旧数据 */
function assertValid(d, from) {
  if (!d?.items?.some(it => /^9[25]#/.test(it.name) && Number(it.price) > 0)) throw new Error(`${from} 没有可用的油价`)
  return d
}

/** 北京时间 YYYY-MM-DD HH:mm */
function cstNow() { return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ") }

/* ---------------- 地区 ---------------- */

let regions = null // [{ province, region, path, parts: [市, 县] }]，按名字长度升序
function loadRegions() {
  if (regions) return regions
  const list = []
  for (const [province, [root, subs]] of Object.entries(JSON.parse(fs.readFileSync(REGIONS_FILE, "utf8")))) {
    list.push({ province, region: province, path: root, parts: [] })
    const cities = new Map() // 市的拼音路径 → 市名，用来把「苏州昆山」拆成市和县
    for (const item of subs ? subs.split(" ") : []) {
      const [name, sub] = item.split(":")
      const [cityPath, county] = sub.split("/")
      if (!county) cities.set(cityPath, name)
      const cityName = cities.get(cityPath)
      const parts = county && cityName && name.startsWith(cityName) ? [cityName, name.slice(cityName.length)] : [name]
      list.push({ province, region: province + name, path: `${root}/${sub}`, parts })
    }
  }
  return (regions = list.sort((a, b) => a.region.length - b.region.length))
}

/** 匹配规则同 60s：按结尾匹配，取名字最短的；带「省/市/县」等后缀的去掉后再试一次 */
export function findRegion(name) {
  const bare = name.replace(/((壮族|回族|维吾尔)?自治区|自治州|地区|[省市区县])$/, "")
  for (const key of new Set([name, bare])) {
    const hit = key.length >= 2 && loadRegions().find(r => r.region.endsWith(key))
    if (hit) return hit
  }
  return null
}

/* ---------------- 各来源 ---------------- */

async function fromSix(region) {
  const q = encodeURIComponent(region)
  const d = await guard(`60s ${sixBase()}`, SIX_DOWN_TTL, () => sixGet(`fuel-price?location=${q}`, `fuel-price?region=${q}`, { backup: false }))
  return assertValid(d, "60s")
}

async function parseSite(html, region) {
  const { load } = await import("cheerio") // 用到才载入：没装依赖时只影响这个来源
  const $ = load(html)
  const items = []
  $("#youjia dl").each((_, dl) => {
    const dds = $(dl).find("dd")
    $(dl).find("dt").each((i, dt) => {
      const name = $(dt).text().trim().replace(/^[^0-9]+/, "")
      const price = Number.parseFloat($(dds[i]).text())
      if (name && price > 0) items.push({ name, price })
    })
  })

  const text = $("#youjiaCont").text()
  const date = text.match(/下次油价(\d+月\d+日\d+时)调整/)?.[1]
  const direction = text.match(/预计(上调|下调|搁浅)/)?.[1]
  let trend = null
  if (date || direction) {
    const ton = text.match(/(?:上调|下调)\d+元\/吨/)?.[0]
    const liter = text.match(/\((\d+\.?\d*元\/升[-~]\d+\.?\d*元\/升)\)/)?.[1]
    const parts = []
    if (date) parts.push(`下次调价时间: ${date}`)
    if (direction === "搁浅") parts.push("预计搁浅（不调整）")
    else if (direction) parts.push(`预计${ton || direction}${liter ? ` (${liter})` : ""}`)
    trend = { direction: direction || "", description: parts.join("，") }
  }
  return { region, trend, items, updated: `${cstNow()} · 数据：汽油价格网` }
}

const siteCache = new Map() // path → { at, data }
async function fromSite(target) {
  const hit = siteCache.get(target.path)
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.data
  const html = await guard("汽油价格网", SITE_DOWN_TTL, () => getText(`${OtherApi.fuelSite}/${target.path}.shtml`, { timeout: SITE_TIMEOUT }))
  const data = assertValid(await parseSite(html, target.region), "汽油价格网")
  siteCache.set(target.path, { at: Date.now(), data })
  return data
}

let eastmoney = null // { at, promise: Map<省份, 油价> }
function loadEastmoney() {
  if (eastmoney && Date.now() - eastmoney.at < CACHE_TTL) return eastmoney.promise
  const promise = (async () => {
    // 按日期倒序取最近几次调价，每个省留最新一条（调价当天各省可能不是同时更新）
    const j = await getJson(`${OtherApi.fuelBackup}&sortColumns=DIM_DATE,CITYNAME&sortTypes=-1,1&pageSize=100&pageNumber=1`)
    const map = new Map()
    for (const r of j?.result?.data || []) {
      if (map.has(r.CITYNAME)) continue
      const items = [["92#汽油", r.V92], ["95#汽油", r.V95], ["0#柴油", r.V0]]
        .filter(([, v]) => Number(v) > 0)
        .map(([name, v]) => ({ name, price: Number(Number(v).toFixed(2)) }))
      if (!items.length) continue
      const date = String(r.DIM_DATE || "").slice(0, 10)
      const diff = Number(r.ZDE92) || 0
      map.set(r.CITYNAME, {
        region: r.CITYNAME,
        trend: null,
        note: `最近一次调价：${date}，92#汽油每升${diff ? `${diff > 0 ? "上调" : "下调"} ${Math.abs(diff).toFixed(2)} 元` : "价格未变"}`,
        items,
        updated: `${date} 调价 · 数据：东方财富`,
      })
    }
    if (!map.size) throw new Error("东方财富油价返回空")
    return map
  })()
  eastmoney = { at: Date.now(), promise }
  promise.catch(() => { if (eastmoney?.promise === promise) eastmoney = null }) // 失败不缓存
  return promise
}

/** 聚合数据：一次返回全部省份，省级价格，比东方财富多 98# */
async function fromJuhe(target, em) {
  const list = await juheGet("oil", "query")
  const r = (Array.isArray(list) ? list : []).find(x => String(x.city || "").trim() === target.province)
  const items = [["92#汽油", r?.["92h"]], ["95#汽油", r?.["95h"]], ["98#汽油", r?.["98h"]], ["0#柴油", r?.["0h"]]]
    .filter(([, v]) => Number(v) > 0)
    .map(([name, v]) => ({ name, price: Number(v) }))
  // 聚合数据没有调价信息，用东方财富的补上
  const note = await em.then(m => m.get(target.province)?.note, () => undefined)
  return assertValid({ region: target.province, trend: null, note, items, updated: `${cstNow()} · 数据：聚合数据` }, "聚合数据")
}

/** 源站和东方财富同时查，源站信息更全，拿到就优先用；聚合数据有额度，源站不行才查 */
async function fromBackup(region) {
  const target = findRegion(region)
  if (!target) throw new Error(`没有「${region}」的油价`)
  const em = loadEastmoney()
  em.catch(() => {})
  try { return await fromSite(target) } catch {}
  if (juheKey("oil")) {
    try { return await fromJuhe(target, em) } catch (e) { logger.warn(`[Huitian-daily] ${e.message}，改用东方财富`) }
  }
  const d = (await em).get(target.province)
  if (!d) throw new Error(`东方财富没有「${target.province}」的油价`)
  return d
}

/* ---------------- 对外 ---------------- */

const KEEP = 14 * 24 * 3600e3 // 来源都不通时，存下的最多用几天；油价十个工作日调一次

let writing = Promise.resolve() // 一次查好几个省时排队写，免得互相覆盖
function remember(region, data) {
  writing = writing.then(async () => {
    const saved = (await readSaved("fuel")) || {}
    const recent = Object.entries(saved).filter(([k, v]) => k !== region && Date.now() - v.at < KEEP).slice(-40)
    await save("fuel", Object.fromEntries([...recent, [region, { at: Date.now(), data }]]))
  }).catch(() => {})
}

/** 某地区的油价；查到就存一份，都查不到时用存下的并注明 */
export async function getFuelPrice(region) {
  try {
    const data = await lookup(region)
    remember(region, data)
    return data
  } catch (e) {
    const old = (await readSaved("fuel"))?.[region]
    if (!old || Date.now() - old.at > KEEP) throw e
    logger.warn(`[Huitian-daily] ${region}油价: ${e.message}，用上次的`)
    return { ...old.data, trend: null, updated: `${old.data.updated}（现在连不上，这是上次查到的）` }
  }
}

async function lookup(region) {
  const six = fromSix(region)
  const settled = six.then(() => true, () => false)
  let timer
  const slow = new Promise(r => { timer = setTimeout(r, HEDGE_MS, false) })
  // 60s 失败或迟迟没回才启动备用源，之后谁先成功用谁
  const backup = Promise.race([settled, slow]).then(ok => (ok ? six : fromBackup(region)))
  try {
    return await Promise.any([six, backup])
  } catch (e) {
    throw e.errors?.at(-1) ?? e
  } finally {
    clearTimeout(timer)
  }
}
