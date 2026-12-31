import { getJson, UA } from "./http.js"
import { baikePlatforms, doubanCollection, doubanDetail, doubanSearch } from "./sources.js"
import { get as cfg } from "./config.js"
import { VARIETY_REGIONS } from "./constants.js"
import { readSaved, save } from "./store.js"
import { cstTime, cstToday } from "./time.js"
import { discoverDrama, discoverVariety, findOnTmdb, tmdbKey, tmdbShow } from "./tmdb.js"

/**
 * 一周热剧 / 综艺的更新表，结构与番剧周表相同（周一→周日 7 天）。
 * 热剧：TVmaze 的国内播出表（未来 7 天）。
 * 综艺：国内用追剧日历整理的周表，海外用 TVmaze；填了 TMDB 的 key 时两边都用它补充。
 * 封面和评分从豆瓣补。来源不多，所以把拿到的存到本地，不通时先用旧的顶上。
 */

const CALENDAR = "https://gist.githubusercontent.com/huangxd-/5ae61c105b417218b9e5bad7073d2f36/raw"
const DAY = 86400e3
const FRESH = 3 * 3600e3 // 这段时间内重复查不再联网
const PLATFORM_MAX = 2 // 每部最多写几个平台
const DAY_MAX = 12 // 每天最多几部，4 列 3 行

// keep：来源不通时，存下的最多顶几天。热剧存的是 7 天，到第 7 天仍有当天的；综艺每周固定，可以更久
const KINDS = {
  drama:   { load: loadDrama, collections: ["tv_domestic", "tv_hot"], keep: 6 * DAY },
  variety: { load: loadVariety, collections: ["show_domestic", "show_hot"], keep: 14 * DAY },
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
const weekdayOf = ymd => (new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7 // 周一 = 0
/** 今天在周表里的下标 */
export const todayIndex = () => weekdayOf(cstToday())
const hasCn = s => /[\u4e00-\u9fff]/.test(s)

export async function mapLimit(list, limit, fn) {
  const out = []
  let next = 0
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < list.length) {
      const i = next++
      out[i] = await fn(list[i])
    }
  }))
  return out
}

/* ---------------- 热剧：TVmaze ---------------- */

/** TVmaze 限制每 10 秒约 20 次，超了等一会儿再试 */
async function tvmaze(url) {
  for (let i = 0; ; i++) {
    try {
      return await getJson(`https://api.tvmaze.com/${url}`, { headers: { "User-Agent": UA }, timeout: 12_000 })
    } catch (e) {
      if (e.status !== 429 || i >= 3) throw e
      await sleep(3000 + Math.random() * 1000)
    }
  }
}

/** 中文名，国内的排前面；查到过的存本地，剧名不会变 */
async function cnNames(shows) {
  const saved = (await readSaved("names")) || {}
  const missing = shows.filter(s => !saved[s.id])
  await mapLimit(missing, 4, async s => {
    try {
      const akas = await tvmaze(`shows/${s.id}/akas`)
      const names = akas.filter(a => hasCn(a.name)).sort((a, b) => (b.country?.code === "CN") - (a.country?.code === "CN")).map(a => a.name)
      if (names.length) saved[s.id] = [...new Set(names)]
    } catch (e) { logger.warn(`[Huitian-daily] TVmaze 剧名 ${s.id}: ${e.message}`) }
  })
  if (missing.length) await save("names", { ...await readSaved("names"), ...saved })
  return saved
}

const WEB_CHANNELS = { "Tencent QQ": "腾讯视频", iQIYI: "爱奇艺", iQiyi: "爱奇艺", Youku: "优酷", "Mango TV": "芒果TV", Bilibili: "B站", bilibili: "B站", Migu: "咪咕视频" }

/** 国内未来 7 天的播出表，每天是 [{ show, eps }] */
async function cnSchedule(type) {
  return mapLimit([0, 1, 2, 3, 4, 5, 6].map(cstToday), 4, async date => {
    const shows = new Map()
    for (const ep of await tvmaze(`schedule/web?date=${date}&country=CN`)) {
      const s = ep._embedded?.show
      if (s?.type !== type) continue
      if (!shows.has(s.id)) shows.set(s.id, { show: s, eps: [] })
      if (ep.number && ep.season < 1900) shows.get(s.id).eps.push(ep.number) // 按年份分季的，集数是当年的，不写
    }
    return { date, list: [...shows.values()] }
  })
}
const episodeSpan = eps => {
  if (!eps.length) return ""
  const [from, to] = [Math.min(...eps), Math.max(...eps)]
  return `第 ${from === to ? from : `${from}-${to}`} 集`
}
const showsOf = days => [...new Map(days.flatMap(d => d.list).map(x => [x.show.id, x.show])).values()]

/** 本周更新的国漫：[{ names, premiered, platform, days: { 周几的下标: "第 N 集" } }]，给番剧图用 */
export async function cnAnimations() {
  const schedule = await cnSchedule("Animation")
  const names = await cnNames(showsOf(schedule))
  const out = new Map()
  for (const { date, list } of schedule) {
    for (const { show: s, eps } of list) {
      if (!names[s.id]) continue
      if (!out.has(s.id)) out.set(s.id, { names: names[s.id], premiered: s.premiered, platform: WEB_CHANNELS[s.webChannel?.name] || "", days: {} })
      out.get(s.id).days[weekdayOf(date)] = episodeSpan(eps)
    }
  }
  return [...out.values()]
}

async function loadDrama() {
  let days
  try {
    days = await cnSchedule("Scripted") // 动画归番剧
  } catch (e) {
    if (!tmdbKey()) throw e
    logger.warn(`[Huitian-daily] 热剧: TVmaze 不可用(${e.message})，改用 TMDB`)
    return { week: await tmdbWeek(await discoverDrama(), "CN"), source: "TMDB" }
  }
  const names = await cnNames(showsOf(days))
  const week = Array.from({ length: 7 }, () => [])
  for (const { date, list } of days) {
    week[weekdayOf(date)] = list.map(({ show, eps }) => {
      return {
        names: names[show.id] || [show.name],
        cover: show.image?.medium || "",
        platforms: [WEB_CHANNELS[show.webChannel?.name]].filter(Boolean),
        weight: show.weight || 0,
        short: (show.runtime || show.averageRuntime || 60) < 10, // 微短剧
        year: Number(date.slice(0, 4)),
        when: episodeSpan(eps),
      }
    })
  }
  return { week, source: "TVmaze" }
}

/* ---------------- 综艺 ---------------- */

const EN_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
const VARIETY_TYPES = new Set(["Reality", "Talk Show", "Game Show", "Variety"])
const DAILY = 4 // 一周播这么多天以上的海外节目（早间新闻、深夜脱口秀）不放，免得天天占位置
const OVERSEAS_DAY_MAX = 6 // 海外的每个地区每天最多几部
const emptyWeek = () => Array.from({ length: 7 }, () => [])

const regionsOf = () => {
  const list = [cfg("variety").regions].flat().filter(k => VARIETY_REGIONS[k])
  return list.length ? list : ["CN"]
}

const varietyFile = name => getJson(`${CALENDAR}/zongyi_${name}.json`, { timeout: 8000 })
  .catch(() => getJson(`https://gh-proxy.com/${CALENDAR}/zongyi_${name}.json`, { timeout: 8000 })) // 国内多半连不上 GitHub

/** 国内：追剧日历周表，每天是 [{ names, tmdb }] */
async function varietyCalendar() {
  const optional = name => varietyFile(name).catch(e => {
    logger.warn(`[Huitian-daily] 综艺${name === "today" ? "今天" : "明天"}的单子没拿到: ${e.message}`)
    return []
  })
  // 这两份在零点后半小时内才换成新一天的，之前是前一天的
  const early = cstTime(Date.now()).slice(11, 16) < "00:30"
  const [d, ...near] = await Promise.all([varietyFile("week"), ...(early ? [] : [optional("today"), optional("tomorrow")])])
  const week = EN_DAYS.map(k => d?.[k] || [])
  // 周表里当天和第二天的常常不全，用单独的两份补上
  near.forEach((list, i) => { if (Array.isArray(list)) week[(todayIndex() + i) % 7] = [...week[(todayIndex() + i) % 7], ...list] })
  return week.map(day => [...new Map(day.filter(x => x?.title).map(x => [x.title, { names: [x.title], tmdb: x.tmdb_id }])).values()])
}

/** TMDB 的平台名 → 中文；国产的认不出就不写，海外的原样写 */
const NETWORKS = {
  "tencent video": "腾讯视频", iqiyi: "爱奇艺", youku: "优酷", "mango tv": "芒果TV", bilibili: "B站", "migu video": "咪咕视频", weibo: "微博",
  "hunan tv": "湖南卫视", "hunan television": "湖南卫视", "zhejiang television": "浙江卫视", "dragon television": "东方卫视", "jiangsu television": "江苏卫视",
  "beijing television": "北京卫视", "guangdong television": "广东卫视", "tianjin television": "天津卫视", "guizhou tv": "贵州卫视", sctv: "四川卫视", "tvb jade": "翡翠台",
}
export function platformsOf(show) {
  const home = show.origin.includes("CN")
  const list = show.networks.map(n => NETWORKS[n.toLowerCase()] || (!home || /^CCTV-\d+$/.test(n) ? n : "")).filter(Boolean)
  const tv = show.name.match(/^[\u4e00-\u9fff]{2}卫视/) // 各台的晚会多半没标平台
  return list.length || !tv ? list : [tv[0]]
}

const NEXT_DAY = new Set(["US", "GB"]) // TMDB 只有当地日期；欧美晚上播，到北京是第二天
const FAR_DAYS = 100 // 一口气排到这么多天以后的，是网课、合集之类

/** 按单集的名字写「第 N 期」或「第 N 集」；晚会这种每年算一集的、名字是标题的不写 */
function episodeText(eps) {
  for (const unit of ["期", "集"]) {
    const nums = eps.map(e => Number(e.name.match(new RegExp(`第\\s*(\\d{1,4})\\s*${unit}`))?.[1]))
    if (!nums.length || nums.some(n => !n)) continue
    const [from, to] = [Math.min(...nums), Math.max(...nums)]
    return `第 ${from === to ? from : `${from}-${to}`} ${unit}`
  }
  return ""
}

/** 把 TMDB 的若干综艺排进周表；info 里记下每个编号的资料，scheduled 表示这周排了具体日期 */
async function tmdbWeek(ids, region, info = new Map()) {
  const week = emptyWeek()
  const shift = NEXT_DAY.has(region) ? 1 : 0
  await mapLimit(ids, 8, async id => {
    const show = await tmdbShow(id).catch(() => null)
    if (!show?.name) return
    const base = { tmdb: id, cover: show.cover, platforms: platformsOf(show), weight: show.popularity }
    info.set(id, { ...base, scheduled: false })
    if (show.episodes.some(e => e.date > cstToday(FAR_DAYS))) return
    const days = new Map()
    for (const e of show.episodes) {
      const date = new Date(new Date(`${e.date}T00:00:00Z`).getTime() + shift * DAY).toISOString().slice(0, 10)
      if (date < cstToday() || date > cstToday(6)) continue
      days.set(date, [...(days.get(date) || []), e])
    }
    if (!days.size || (region !== "CN" && days.size >= DAILY)) return
    info.get(id).scheduled = true
    for (const [date, eps] of days) week[weekdayOf(date)].push({ ...base, names: [show.name], region, when: episodeText(eps) })
  })
  return week
}

/** 海外：TVmaze 的播出表，时间换成北京时间；有 TMDB 的 key 时换成中文名 */
async function tvmazeVariety(region) {
  const from = NEXT_DAY.has(region) ? -1 : 0
  const urls = Array.from({ length: 7 - from }, (_, i) => cstToday(from + i)).flatMap(d => [`schedule?country=${region}&date=${d}`, `schedule/web?country=${region}&date=${d}`])
  const shows = new Map()
  for (const ep of (await mapLimit(urls, 4, tvmaze)).flat()) {
    const s = ep.show || ep._embedded?.show
    if (!s || !VARIETY_TYPES.has(s.type) || (s.schedule?.days?.length || 0) >= DAILY || !ep.airstamp) continue
    const at = cstTime(ep.airstamp)
    if (at.slice(0, 10) < cstToday() || at.slice(0, 10) > cstToday(6)) continue
    if (!shows.has(s.id)) shows.set(s.id, { show: s, at: new Map() })
    const { at: days } = shows.get(s.id)
    if (!days.has(at.slice(0, 10))) days.set(at.slice(0, 10), ep.airtime ? at.slice(11, 16) : "") // 网络平台的没有具体时间
  }
  const saved = (await readSaved("overseas")) || {}
  if (tmdbKey()) {
    await mapLimit([...shows.values()].filter(x => !saved[x.show.id]), 6, async ({ show }) => {
      const hit = await findOnTmdb(show.externals || {}).catch(() => undefined)
      if (hit !== undefined) saved[show.id] = hit || {} // 没收录的也记下，免得每次都查
    })
    await save("overseas", saved)
  }
  const week = emptyWeek()
  for (const { show, at } of shows.values()) {
    if (at.size >= DAILY) continue
    const tm = saved[show.id] || {}
    for (const [date, time] of at) {
      week[weekdayOf(date)].push({
        names: [tm.name || show.name], tmdb: tm.id, cover: tm.cover || show.image?.medium || "", weight: show.weight || 0, region,
        platforms: [(show.webChannel || show.network)?.name].filter(Boolean), when: time && `北京时间 ${time}`,
      })
    }
  }
  return week
}

/** 同一天里同一部只留一条，前面的优先 */
function mergeWeeks(weeks) {
  return emptyWeek().map((_, d) => {
    const seen = new Set()
    return weeks.flatMap(w => w[d]).filter(x => {
      const keys = [x.tmdb && `t${x.tmdb}`, plain(x.names[0])].filter(Boolean)
      if (keys.some(k => seen.has(k))) return false
      keys.forEach(k => seen.add(k))
      return true
    })
  })
}

/** 一个地区的周表。两个来源各查各的，有一个能用就行 */
async function varietyOf(region) {
  const home = region === "CN"
  const base = (home ? varietyCalendar() : tvmazeVariety(region)).then(v => ({ v }), e => ({ e }))
  const found = tmdbKey() ? await discoverVariety(region, home ? 2 : 1).then(v => ({ v }), e => ({ e })) : null
  const { v: week, e } = await base
  const sources = []
  const weeks = []
  if (found?.v) {
    const info = new Map()
    // 追剧日历里有编号的一起查，TMDB 分类没标对的也能带上
    const ids = [...new Set([...found.v, ...(home && week ? week.flat().map(x => x.tmdb).filter(Boolean) : [])])]
    weeks.push(await tmdbWeek(ids, region, info))
    sources.push("TMDB")
    // 国内的这周在 TMDB 上有日期就以它为准；很多节目它只录到上一期，仍按周表来，只借用资料。海外的 TVmaze 有具体时间，优先
    if (week) home ? weeks.push(week.map(day => day.filter(x => !info.get(x.tmdb)?.scheduled).map(x => ({ ...info.get(x.tmdb), ...x })))) : weeks.unshift(week)
  } else {
    if (found?.e) logger.warn(`[Huitian-daily] ${VARIETY_REGIONS[region]}综艺: ${found.e.message}，只用${home ? "追剧日历" : "TVmaze"}`)
    if (!week) throw e
    weeks.push(week)
  }
  if (week) sources.push(home ? "追剧日历" : "TVmaze")
  else logger.warn(`[Huitian-daily] ${VARIETY_REGIONS[region]}综艺: ${home ? "追剧日历" : "TVmaze"}不可用(${e.message})，只用 TMDB`)
  const merged = mergeWeeks(weeks)
  return { sources, week: home ? merged : merged.map(day => day.sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, OVERSEAS_DAY_MAX)) }
}

async function loadVariety() {
  const regions = regionsOf()
  const list = await Promise.all(regions.map(k => varietyOf(k).catch(e => ({ e, k }))))
  const ok = list.filter(x => x.week)
  if (!ok.length) throw list[0].e
  for (const x of list) if (x.e) logger.warn(`[Huitian-daily] ${VARIETY_REGIONS[x.k]}综艺没拿到: ${x.e.message}`)
  return { week: mergeWeeks(ok.map(x => x.week)), source: [...new Set(ok.flatMap(x => x.sources))].join("、") }
}

/* ---------------- 封面和评分：豆瓣 ---------------- */

/** 比较用的剧名：去掉空格标点和季数，「骑有此理 第四季」和「骑有此理」算同一部 */
const SEASON = /第[\d一二三四五六七八九十]+[季部]|\d$/
export const plain = s => s.replace(/[\s:：·,，!！?？]/g, "").replace(/(第[\d一二三四五六七八九十]+[季部]|特别篇|\d+)$/, "")

const isOverseas = x => Number(!!x.region && x.region !== "CN")

async function addDouban(week, collections) {
  const lists = await Promise.all(collections.map(c => doubanCollection(c, 50).catch(() => [])))
  const hot = lists.flat()
  const rank = new Map()
  hot.forEach((x, i) => { if (!rank.has(plain(x.title))) rank.set(plain(x.title), i) })
  const found = new Map() // 剧名 → 豆瓣条目，同一部剧一周内会出现多次
  for (const it of week.flat()) {
    const key = it.names.map(plain).find(n => rank.has(n))
    it.rank = key ? rank.get(key) : Infinity
    if (key) found.set(it.names[0], hot[it.rank])
  }
  for (const [i, day] of week.entries()) {
    // 豆瓣榜上有的在前，其余按 TVmaze 的热度；微短剧不在榜上就不放
    week[i] = day.filter(x => !x.short || x.rank < Infinity)
      .sort((a, b) => isOverseas(a) - isOverseas(b) || (a.rank === b.rank ? (b.weight || 0) - (a.weight || 0) : a.rank - b.rank)).slice(0, DAY_MAX)
  }
  // 榜上没有的逐个找；找到的条目存本地，下次不用再搜（豆瓣限制搜索次数）
  const rest = new Map(week.flat().filter(x => !found.has(x.names[0]) && hasCn(x.names[0])).map(x => [x.names[0], x]))
  const saved = (await readSaved("douban")) || {}
  await mapLimit([...rest.values()], 3, async it => {
    const name = it.names[0]
    let hit = saved[name]
    if (!hit || Date.now() - hit.at > (hit.id ? 60 : 3) * DAY) {
      const list = await doubanSearch(name).catch(() => null)
      if (!list) return
      // 综艺每季一个条目，搜到的可能是老的一季，名字和评分都不对；没分季的常青节目不看年份
      const thisYear = Number(cstToday().slice(0, 4))
      const same = list.filter(x => plain(x.title) === plain(name)).sort((a, b) => b.year - a.year)
        .filter(x => it.year || !SEASON.test(x.title) || x.year >= thisYear - 1)
      // 重名的取年份对得上的；国产剧播出年份和豆瓣可能差一年
      hit = (it.year ? same.find(x => Math.abs(x.year - it.year) <= 1) : same[0]) || (hit?.id ? hit : {})
      saved[name] = { ...hit, at: Date.now() } // 没找到的也记下，过几天再找
    }
    if (!hit.id) return
    found.set(name, { ...hit, ...await doubanDetail(hit.id).catch(() => null) })
  })
  if (rest.size) await save("douban", saved)
  const out = week.map(day => day.map(it => {
    const db = found.get(it.names[0])
    return {
      name: db?.title || it.names[0], covers: [db?.cover, it.cover].filter(Boolean), when: it.when || "",
      score: db?.rating > 0 ? Number(db.rating).toFixed(1) : null, unrated: db?.rating === 0,
      platforms: [...(it.platforms || []), ...(db?.platforms || [])],
    }
  }))
  await addBaikePlatforms(out.flat())
  return out
}

/** 只有电视台、或只是跟播和片段的，还想知道网上哪里能看 */
const isWeak = p => /卫视$|台$|^CCTV|咪咕视频|微博|YouTube/.test(p)

/** 没有网络平台的，去百度百科查；查到过的存本地，不会变 */
async function addBaikePlatforms(items) {
  const saved = (await readSaved("platforms")) || {}
  const lack = items.filter(x => x.platforms.every(isWeak))
  const names = [...new Set(lack.map(x => x.name))].filter(n => hasCn(n) && !saved[n])
  await mapLimit(names, 4, async name => {
    const full = name.replace(/\s/g, "")
    for (const key of new Set([full, plain(name)])) { // 先查这一季的词条，没有再查整部的
      const got = await baikePlatforms(key).catch(() => [])
      if (got.length) { saved[name] = got; return }
    }
  })
  if (names.length) await save("platforms", saved)
  for (const x of lack) x.platforms = [...(saved[x.name] || []), ...x.platforms]
  // 网络平台在前，电视台在后
  for (const x of items) x.platforms = [...new Set(x.platforms)].sort((a, b) => isWeak(a) - isWeak(b)).slice(0, PLATFORM_MAX)
}

/* ---------------- 对外 ---------------- */

/** @returns {{ week: {name, covers, score, unrated, platforms, when}[][], note: string, from: string }} week 为周一→周日，from 是其中最早的一天 */
export async function getShowWeek(kind) {
  const { load, collections, keep } = KINDS[kind]
  const tag = kind === "variety" ? `${regionsOf()} ${tmdbKey() ? "tmdb" : ""}` : "" // 换了地区或填了 key 就重新查
  const noteOf = d => `播出时间：${d.source || "TVmaze"} · 评分：豆瓣`
  const saved = await readSaved(`week-${kind}`)
  if (saved?.from === cstToday() && (saved.tag ?? "") === tag && Date.now() - saved.at < FRESH) return { ...saved, note: noteOf(saved) }
  try {
    const { week: raw, source } = await load()
    if (!raw.some(d => d.length)) throw new Error("更新表是空的")
    const week = await addDouban(raw, collections)
    const data = { at: Date.now(), from: cstToday(), tag, source, week }
    await save(`week-${kind}`, data)
    return { ...data, note: noteOf(data) }
  } catch (e) {
    if (!saved || Date.now() - saved.at > keep) throw e
    logger.warn(`[Huitian-daily] ${kind} 周表更新失败(${e.message})，用上次的`)
    const at = new Date(saved.at + 8 * 3600e3)
    return { ...saved, note: `${noteOf(saved)} · 更新失败，这是 ${at.getUTCMonth() + 1}月${at.getUTCDate()}日 的数据` }
  }
}
