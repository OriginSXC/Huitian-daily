import { BGM_UA } from "./api.js"
import { get as cfg } from "./config.js"
import { getJson } from "./http.js"
import { cnAnimations, mapLimit, plain, platformsOf } from "./shows.js"
import { readSaved, save } from "./store.js"
import { cstToday } from "./time.js"
import { searchTmdb, tmdbKey, tmdbNetworks } from "./tmdb.js"

/**
 * 番剧图列哪些、在哪些平台播。
 * 标准只有一个：番组计划的「在看」人数达到 bangumi.min_watching，日番、国漫一样；开播两周内的新番人还没来，不受限制。
 * 番组计划的周表里国漫很少，从 TVmaze 的国内播出表补，再到番组计划查在看人数，按同样的标准选。
 * 平台：日番用公开数据集 bangumi-data，按编号对；国漫用 TVmaze 的，还没有的看番组计划条目里写没写，填了 TMDB 的 key 时再去那边找。
 * 这些数据每天更新一次，拿不到就只用周表，不影响出图。
 */

const DATA = ["https://cdn.jsdelivr.net/npm/bangumi-data@0.3/dist/data.json", "https://unpkg.com/bangumi-data@0.3/dist/data.json"]
const DAY = 86400e3
const WAIT = 15_000 // 出图最多等这么久，超过就先不写，下载好了下次用
const MAX = 2 // 每部最多写几个平台
const NEW_DAYS = 14 // 开播这么多天以内算新番
const EXTRA_MAX = 6 // 每天最多补几部国漫
const KEEP_MIN = 3 // 某天达标的太少时，至少留几部

// 排在前面的优先
const HOME = { bilibili: "B站", qq: "腾讯视频", iqiyi: "爱奇艺", youku: "优酷", mgtv: "芒果TV", acfun: "A站" }
const ABROAD = {
  gamer: "动画疯", netflix: "Netflix", disneyplus: "Disney+", crunchyroll: "Crunchyroll", ani_one: "Ani-One", muse_tw: "木棉花",
  viu: "Viu", prime: "Prime Video", abema: "ABEMA", unext: "U-NEXT", danime: "dアニメ", nicovideo: "niconico", youtube: "YouTube",
}
const pick = (table, sites) => Object.keys(table).filter(k => sites.has(k)).slice(0, MAX).map(k => table[k])

async function download() {
  let d, err
  for (const url of DATA) {
    try { d = await getJson(url, { timeout: 30_000 }); break } catch (e) { err = e }
  }
  if (!d?.items) throw err || new Error("bangumi-data 返回空")
  const byId = {}
  for (const it of d.items) {
    const id = it.sites.find(s => s.site === "bangumi")?.id
    if (!id) continue
    const sites = new Set(it.sites.map(s => s.site))
    const [home, abroad] = [pick(HOME, sites), pick(ABROAD, sites)]
    if (home.length || abroad.length) byId[id] = [home.join(" / "), abroad.join(" / ")]
  }
  return byId
}

/** 番组计划里剧场版、番外这些不算正在更新的那一季 */
const SIDE = /剧场版|特别篇|番外|小剧场|短片|动态漫|PV|OVA/i
const daysApart = (a, b) => Math.abs(new Date(a) - new Date(b)) / DAY

/** 在番组计划里找国漫正在更新的那一季；show 为 { names, premiered } */
async function findOnBangumi(show) {
  const day = cstToday(7)
  for (const name of show.names.slice(0, 2)) {
    const d = await getJson("https://api.bgm.tv/v0/search/subjects?limit=20", {
      method: "POST", timeout: 10_000, headers: { "Content-Type": "application/json", "User-Agent": BGM_UA },
      body: JSON.stringify({ keyword: name, sort: "match", filter: { type: [2] } }),
    })
    const list = (d?.data || []).filter(x => x.date && x.date <= day && !SIDE.test(nameOf(x)))
    const seasons = list.filter(x => plain(nameOf(x)).startsWith(plain(name))).sort((a, b) => b.date.localeCompare(a.date))
    if (seasons.length) return seasons[0]
    // 改过名的（《道诡异仙》叫《火旺》）：搜索排第一、首播日期又对得上的就是
    if (list[0] && show.premiered && daysApart(list[0].date, show.premiered) <= 60) return list[0]
  }
  return null
}

/** 本周更新的国漫，字段和周表的条目一样，另有 days（周几 → 第几集）和 platform */
async function donghua() {
  const shows = await cnAnimations()
  const found = await mapLimit(shows, 3, async show => {
    const x = await findOnBangumi(show).catch(e => { logger.warn(`[Huitian-daily] 番组计划查不到 ${show.names[0]}: ${e.message}`); return null })
    return x && {
      id: x.id, name: x.name, name_cn: x.name_cn, images: x.images, air_date: x.date, days: show.days, platform: show.platform,
      rating: { score: x.rating?.score, total: x.rating?.total }, collection: { doing: x.collection?.doing ?? 0 },
    }
  })
  return [...new Map(found.filter(Boolean).map(x => [x.id, x])).values()]
}

let job = null
/** 平台数据和国漫各自更新，哪个失败都接着用上次的 */
function refresh(saved) {
  return job ??= (async () => {
    const [byId, extra] = await Promise.all([download, donghua].map(fn => fn().catch(e => {
      logger.warn(`[Huitian-daily] 番剧数据: ${e.message}`)
      return null
    })))
    // 有一半没拿到的，一小时后再试
    const data = { at: byId && extra ? Date.now() : Date.now() - DAY + 3600e3, byId: byId || saved?.byId || {}, extra: extra || saved?.extra || [] }
    await save("anime", data)
    return data
  })().finally(() => { job = null })
}

async function readData() {
  let data = await readSaved("anime")
  if (data?.extra && Date.now() - data.at <= DAY) return data
  if (!data?.extra) data = null
  let timer
  const late = new Promise(r => { timer = setTimeout(r, data ? 0 : WAIT, null) }) // 有旧的就先用着，后台更新
  data = (await Promise.race([refresh(data).catch(() => null), late])) || data
  clearTimeout(timer)
  return data || { byId: {}, extra: [] }
}

const nameOf = it => it.name_cn || it.name || ""
/** 原名是汉字、没有假名的，基本是国漫 */
const isChinese = it => /[\u4e00-\u9fff]/.test(it.name || "") && !/[\u3040-\u30ff]/.test(it.name)

/** 番组计划条目里的「在线播放平台」，多数没填 */
async function bangumiPlatforms(id) {
  const d = await getJson(`https://api.bgm.tv/v0/subjects/${id}`, { timeout: 10_000, headers: { "User-Agent": BGM_UA } })
  const v = d?.infobox?.find(f => f.key === "在线播放平台")?.value
  const text = Array.isArray(v) ? v.map(x => x.v).join("、") : v || ""
  const list = text.split(/[、,，/\n]/).map(x => x.replace(/[（(].*?[）)]/g, "").trim()).filter(x => x && x.length <= 12)
    .map(x => (/哔哩|bilibili/i.test(x) ? "B站" : x))
  const home = list.filter(x => Object.values(HOME).includes(x) || /咪咕|搜狐|西瓜/.test(x))
  return home.length ? home.slice(0, MAX).join(" / ") : list.length ? `海外 ${list.slice(0, MAX).join(" / ")}` : ""
}

/** 按名字去 TMDB 找国漫的平台 */
async function tmdbPlatforms(key) {
  const hit = (await searchTmdb(key)).find(x => plain(x.name) === key)
  return hit ? platformsOf(await tmdbNetworks(hit.id)).slice(0, MAX).join(" / ") : ""
}

/** 前面都没查到平台的，去番组计划和 TMDB 找；找没找到都存下来，每周重查一次。返回 编号 → { at, text } */
async function searchMissing(items, data) {
  const saved = (await readSaved("anime-platforms")) || {}
  const tag = tmdbKey() ? "tmdb" : "" // 填了 key 之后，之前没找到的重新查
  const todo = items.filter(it => !it.platform && !data.byId[it.id]
    && !(saved[it.id] && (saved[it.id].text || saved[it.id].tag === tag) && Date.now() - saved[it.id].at < 7 * DAY))
  await mapLimit(todo, 4, async it => {
    try {
      const text = await bangumiPlatforms(it.id) || (tag && isChinese(it) ? await tmdbPlatforms(plain(nameOf(it))) : "")
      saved[it.id] = { at: Date.now(), tag, text }
    } catch (e) { logger.warn(`[Huitian-daily] 番剧平台: ${nameOf(it)} ${e.message}`) }
  })
  if (todo.length) await save("anime-platforms", saved)
  return saved
}

const watching = it => it.collection?.doing ?? 0

/** 按标准挑一天的，在看人数多的在前 */
function pickDay(items) {
  const min = Number(cfg("bangumi").min_watching ?? 50)
  const sorted = [...items].sort((a, b) => watching(b) - watching(a))
  const today = cstToday()
  const ok = sorted.filter(it => watching(it) >= min || (it.air_date <= today && it.air_date > cstToday(-NEW_DAYS)))
  return ok.length >= KEEP_MIN ? ok : sorted.slice(0, KEEP_MIN)
}

/**
 * @param schedule  周表，周一→周日 7 天，每天 { items }
 * @param source  "bgm" 才有在看人数，备用的 AniList 没有，原样返回
 * @returns {{ week: object[][], platformOf: (item) => string }} platformOf 给出平台文字，如「B站」「海外 动画疯」，不知道时为空串
 */
export async function selectAnime(schedule, source) {
  const data = await readData()
  let week = schedule.map(d => d.items || [])
  if (source === "bgm") {
    const listed = new Set(week.flat().map(it => it.id))
    const extra = data.extra.filter(it => !listed.has(it.id))
    const min = Number(cfg("bangumi").min_watching ?? 50)
    week = week.map((items, i) => {
      const more = extra.filter(it => it.days[i] != null && watching(it) >= min).sort((a, b) => watching(b) - watching(a)).slice(0, EXTRA_MAX)
      return pickDay([...items, ...more.map(it => ({ ...it, when: it.days[i] }))])
    })
  }
  const known = new Map(data.extra.map(it => [it.id, it.platform]))
  const extra = source === "bgm" ? await searchMissing(week.flat().filter(it => !known.get(it.id)), data).catch(() => ({})) : {}
  const platformOf = it => {
    const [home, abroad] = data.byId[it.id] || []
    return home || it.platform || known.get(it.id) || extra[it.id]?.text || (abroad ? `海外 ${abroad}` : "")
  }
  return { week, platformOf }
}
