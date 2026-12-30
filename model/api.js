import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import fetch from "node-fetch"
import { OtherApi } from "./constants.js"
import { get as cfg } from "./config.js"
import { VERSION } from "./version.js"

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"

// bgm.tv 要求非浏览器客户端用「应用名/版本 (项目主页)」标识 UA，并会封禁浏览器/请求库默认 UA。
// https://github.com/bangumi/api 见 README 的 User-Agent 约定。
const BGM_UA = `OriginSXC/Huitian-daily/${VERSION} (https://github.com/OriginSXC/Huitian-daily)`

function apiCfg() { return cfg("api") }

const SIX_DEFAULT = "https://60s.b23.run"
const FUEL_REGIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/oil/regions.json")
const LEGACY_TTL = 6 * 3600e3
const legacyUntil = new Map() // 只支持 v2 的旧实例 → 到期时间，期内不再先试 v3

/**
 * 请求 60s 接口：优先 v3（直接返回业务数据），实例还没升级时退回 v2（{ code, message, data } 包装）。
 * v2 官方 2027-07-01 停服，仅为兼容用户自填的旧实例；两版字段名不同，由调用方归一成 v3 的写法。
 */
async function sixGet(v3Path, v2Path) {
  const base = (apiCfg().six_base || SIX_DEFAULT).replace(/\/+$/, "")
  if (!(legacyUntil.get(base) > Date.now())) {
    try {
      return await getJson(`${base}/v3/${v3Path}`)
    } catch (e) {
      if (e.status !== 404) throw e
    }
  }
  const j = await getJson(`${base}/v2/${v2Path}`)
  // v2 出错时也可能是 HTTP 200，要看 code
  if (j?.code !== 200) throw new Error(`${j?.message || "返回异常"} ${base}/v2/${v2Path}`)
  legacyUntil.set(base, Date.now() + LEGACY_TTL)
  return j.data
}

// AniList 兜底用：airingAt 是绝对秒级时间戳，统一按 CST(UTC+8) 折算“放送在星期几/哪天”
const CST_OFFSET = 8 * 3600
function cstParts(sec) {
  const d = new Date((sec + CST_OFFSET) * 1000)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay() }
}
function weekdayMon0(sec) { const w = cstParts(sec).w; return w === 0 ? 6 : w - 1 } // 周一=0..周日=6
function ymdFromSec(sec) { const p = cstParts(sec); return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}` }

async function getJson(url, opts = {}) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), opts.timeout ?? apiCfg().timeout_ms ?? 15_000)
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal })
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { status: res.status })
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

async function getText(url, opts = {}) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), opts.timeout ?? apiCfg().timeout_ms ?? 15_000)
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
    return await res.text()
  } finally {
    clearTimeout(timer)
  }
}

// 油价备用源：东方财富数据中心（省级，随国内成品油调价更新）。60s 的油价来自单一网站，它宕机时所有实例都查不到
const FUEL_BACKUP_TTL = 3600e3
let fuelBackup = null // { at, promise: Map<省份, 归一后的油价> }

function loadFuelBackup() {
  if (fuelBackup && Date.now() - fuelBackup.at < FUEL_BACKUP_TTL) return fuelBackup.promise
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
    if (!map.size) throw new Error("油价备用源返回空")
    return map
  })()
  fuelBackup = { at: Date.now(), promise }
  promise.catch(() => { if (fuelBackup?.promise === promise) fuelBackup = null }) // 失败不缓存
  return promise
}

let fuelRegions = null
/** 地名 → 所属省份（备用源只有省级价格）。匹配规则同 60s：按结尾匹配，取最短的那个 */
function provinceOf(name) {
  fuelRegions ??= Object.entries(JSON.parse(fs.readFileSync(FUEL_REGIONS, "utf8")))
  for (const key of [name, name.replace(/((壮族|回族|维吾尔)?自治区|自治州|地区|[省市区县])$/, "")]) {
    if (key.length < 2) continue
    let best = null
    for (const [province, subs] of fuelRegions) {
      if (province === key) return province
      for (const sub of subs ? subs.split(" ") : []) {
        const full = province + sub
        if (full.endsWith(key) && (!best || full.length < best.len)) best = { province, len: full.length }
      }
    }
    if (best) return best.province
  }
  return null
}

export const api = {
  /**
   * 抓取远程图片并转成 base64 data URI，失败/超时返回空串。
   * 渲染前用它把外链图内联进模板，避免 Chromium 穿代理实时加载外链图
   * 导致 networkidle 一直不触发、goto 超时（整张日报作废）。
   * 非 http(s) 值原样返回（本地路径/已是 data URI 时不动它）。
   * 传数组则依次尝试，取第一张抓成功的（如高清封面失败退回小图）。
   */
  async fetchImageDataURI(url, timeout) {
    if (Array.isArray(url)) {
      for (const u of url) {
        const got = await this.fetchImageDataURI(u, timeout)
        if (got) return got
      }
      return ""
    }
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
      return typeof url === "string" ? url : ""
    }
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeout ?? apiCfg().image_timeout_ms ?? 8_000)
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        headers: { "User-Agent": UA, Referer: "https://www.bilibili.com/" },
      })
      if (!res.ok) return ""
      const ct = (res.headers.get("content-type") || "image/png").split(";")[0].trim()
      const buf = Buffer.from(await res.arrayBuffer())
      return `data:${ct};base64,${buf.toString("base64")}`
    } catch {
      return ""
    } finally {
      clearTimeout(timer)
    }
  },
  /** 60s 读世界：{ date, image, news: string[] } */
  async get60s() {
    const d = await sixGet("60s", "60s")
    // v3 的新闻条目可能带链接（{ title, url }），统一成纯文本
    return { ...d, news: (d?.news || []).map(n => (typeof n === "string" ? n : n?.title)).filter(Boolean) }
  },
  /** 油价：60s 接口优先（精确到市县），失败或没有价格时用备用源的省级价格 */
  async getFuelPrice(region = "昆山") {
    const q = encodeURIComponent(region)
    let err
    try {
      const d = await sixGet(`fuel-price?location=${q}`, `fuel-price?region=${q}`)
      if (d?.items?.some(it => Number(it.price) > 0)) return d
      err = new Error("60s 油价返回空")
    } catch (e) { err = e }
    const province = provinceOf(region)
    const backup = province && (await loadFuelBackup()).get(province)
    if (!backup) throw err
    logger.debug?.(`[Huitian-daily] 油价 ${region} 改用备用源(${province}): ${err.message}`)
    return backup
  },
  /** Epic 免费游戏 */
  async getEpicFree() {
    const list = await sixGet("epic", "epic")
    const now = Date.now()
    return (Array.isArray(list) ? list : []).map(g => {
      const startAt = g.freeStartAt ?? g.free_start_at
      const endAt = g.freeEndAt ?? g.free_end_at
      return {
        title: g.title,
        cover: g.cover,
        seller: g.seller,
        description: g.description,
        originalPriceText: g.originalPriceText ?? g.original_price_desc,
        freeStart: g.freeStart ?? g.free_start,
        freeEnd: g.freeEnd ?? g.free_end,
        // 旧实例的 is_free_now 判断有误，有时间戳就自己算
        isFreeNow: startAt ? now >= startAt && (!endAt || now < endAt) : !!(g.isFreeNow ?? g.is_free_now),
      }
    })
  },
  /** 历史上的今天 */
  async getTodayInHistory() {
    const d = await sixGet("history", "today-in-history")
    return d && { ...d, items: d.items?.map(it => ({ ...it, type: it.type ?? it.event_type })) }
  },
  /** 一言 */
  async getHitokoto()    { return getJson(OtherApi.hitokoto) },
  /** B 站热搜（直连官方接口，需 UA/Referer/Origin） */
  async getBili() {
    return getJson(OtherApi.biliHot, {
      headers: {
        "User-Agent": UA,
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9",
        Referer: "https://www.bilibili.com/",
        Origin: "https://www.bilibili.com",
      },
    })
  },
  /** IT 之家 RSS：返回前 11 条标题 */
  async getIT() {
    const xml = await getText(OtherApi.it)
    let titles = []
    try {
      const { load } = await import("cheerio")
      const $ = load(xml, { xmlMode: true })
      $("channel > item > title").each((_, el) => {
        const t = $(el).text().trim()
        if (t) titles.push(t)
      })
    } catch {
      const re = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>/g
      let m
      while ((m = re.exec(xml))) {
        let t = m[1].trim()
        t = t.replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "")
        if (t) titles.push(t)
      }
    }
    return titles.slice(0, 11)
  },
  /** Bangumi 番剧日程（bgm.tv 用合规应用 UA，浏览器 UA 会被禁；今日 502 是其源站故障非 UA 问题） */
  async getAnime() {
    return getJson(OtherApi.anime, { headers: { "User-Agent": BGM_UA } })
  },

  /**
   * AniList 番剧兜底：拉本周放送，整形成与 bgm calendar 同构的 7 元素数组（周一=0..周日=6），
   * 每个元素 { items: [{ name_cn, name, images, rating, collection, air_date }] }，
   * 让下游 shapeAnimeItem / 日报动漫模块无需改动即可复用。
   * bgm 不同的是：AniList 无“在看人数”，评分为 0-100（这里折算 0-10），中文名仅国产番有（日番为日文原名）。
   */
  async getAnimeAniList() {
    const query = `query ($page:Int,$start:Int,$end:Int){
      Page(page:$page, perPage:50){
        pageInfo{ hasNextPage }
        airingSchedules(airingAt_greater:$start, airingAt_lesser:$end, sort:TIME){
          airingAt
          media{ title{ native romaji english } coverImage{ extraLarge large medium } averageScore format }
        }
      }
    }`
    const nowSec = Math.floor(Date.now() / 1000)
    // 以 CST 今天 00:00 为起点，覆盖未来 7 天（含今天）
    const start = Math.floor((nowSec + CST_OFFSET) / 86400) * 86400 - CST_OFFSET
    const end = start + 7 * 86400
    const week = Array.from({ length: 7 }, () => ({ items: [] }))
    const seen = new Set()
    for (let page = 1; page <= 6; page++) {
      const j = await getJson(OtherApi.anilist, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": BGM_UA },
        body: JSON.stringify({ query, variables: { page, start, end } }),
      })
      const arr = j?.data?.Page?.airingSchedules || []
      for (const a of arr) {
        const m = a.media || {}
        if (m.format === "MUSIC") continue
        const name = m.title?.native || m.title?.romaji || m.title?.english || ""
        if (!name) continue
        const wd = weekdayMon0(a.airingAt)
        const key = `${wd}|${name}`
        if (seen.has(key)) continue // 同一番同一天去重（补番/多集）
        seen.add(key)
        week[wd].items.push({
          name_cn: null,
          name,
          images: {
            common: m.coverImage?.large || m.coverImage?.medium || "",
            large: m.coverImage?.extraLarge || "",
          },
          rating: { score: m.averageScore ? m.averageScore / 10 : null, total: null },
          collection: { doing: null },
          air_date: ymdFromSec(a.airingAt),
        })
      }
      if (!j?.data?.Page?.pageInfo?.hasNextPage) break
    }
    return week
  },

  /**
   * 番剧日程（带兜底）：bgm 官方 → AniList → null。
   * @returns { schedule: 7元素数组|null, source: "bgm"|"anilist"|null }
   */
  async getAnimeSchedule() {
    try {
      const v = await this.getAnime()
      if (Array.isArray(v) && v.length) return { schedule: v, source: "bgm" }
      logger.warn("[Huitian-daily] bgm 番剧返回空，转 AniList 兜底")
    } catch (e) {
      logger.warn(`[Huitian-daily] bgm 番剧失败(${e.message})，转 AniList 兜底`)
    }
    try {
      const v = await this.getAnimeAniList()
      if (Array.isArray(v) && v.some(d => d.items.length)) return { schedule: v, source: "anilist" }
      logger.warn("[Huitian-daily] AniList 兜底返回空")
    } catch (e) {
      logger.warn(`[Huitian-daily] AniList 兜底也失败: ${e.message}`)
    }
    return { schedule: null, source: null }
  },
}
