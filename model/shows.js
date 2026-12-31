import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { getJson, UA } from "./http.js"
import { doubanCollection, doubanSearch } from "./sources.js"
import { cstToday } from "./time.js"

/**
 * 一周热剧 / 综艺的更新表，结构与番剧周表相同（周一→周日 7 天）。
 * 热剧：TVmaze 的国内播出表（未来 7 天）；综艺：TVmaze 没有收录，用追剧日历整理的周表。
 * 封面和评分从豆瓣补。播出时间都只有一个来源，所以把拿到的存到本地，来源不通时先用旧的顶上。
 */

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/cache/shows")
const VARIETY = "https://gist.githubusercontent.com/huangxd-/5ae61c105b417218b9e5bad7073d2f36/raw/zongyi_week.json"
const DAY = 86400e3
const FRESH = 3 * 3600e3 // 这段时间内重复查不再联网
const DAY_MAX = 12 // 每天最多几部，4 列 3 行

// keep：来源不通时，存下的最多顶几天。热剧存的是 7 天，到第 7 天仍有当天的；综艺每周固定，可以更久
const KINDS = {
  drama:   { load: loadDrama, collections: ["tv_domestic", "tv_hot"], keep: 6 * DAY, from: "播出时间：TVmaze · 评分：豆瓣" },
  variety: { load: loadVariety, collections: ["show_domestic", "show_hot"], keep: 14 * DAY, from: "播出时间：追剧日历 · 评分：豆瓣" },
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
const weekdayOf = ymd => (new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7 // 周一 = 0
/** 今天在周表里的下标 */
export const todayIndex = () => weekdayOf(cstToday())
const hasCn = s => /[\u4e00-\u9fff]/.test(s)

async function readSaved(name) {
  try { return JSON.parse(await fs.readFile(path.join(DIR, `${name}.json`), "utf8")) } catch { return null }
}
async function save(name, data) {
  try {
    await fs.mkdir(DIR, { recursive: true })
    const file = path.join(DIR, `${name}.json`)
    await fs.writeFile(`${file}.tmp`, JSON.stringify(data))
    await fs.rename(`${file}.tmp`, file)
  } catch (e) { logger.warn(`[Huitian-daily] 保存 ${name} 失败: ${e.message}`) }
}

async function mapLimit(list, limit, fn) {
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
  if (missing.length) await save("names", saved)
  return saved
}

async function loadDrama() {
  const days = await mapLimit([0, 1, 2, 3, 4, 5, 6].map(cstToday), 4, async date => {
    const shows = new Map()
    for (const ep of await tvmaze(`schedule/web?date=${date}&country=CN`)) {
      const s = ep._embedded?.show
      if (!s || s.type !== "Scripted") continue // 动画归番剧
      if (!shows.has(s.id)) shows.set(s.id, { show: s, eps: [] })
      if (ep.number) shows.get(s.id).eps.push(ep.number)
    }
    return { date, list: [...shows.values()] }
  })
  const names = await cnNames([...new Map(days.flatMap(d => d.list).map(x => [x.show.id, x.show])).values()])
  const week = Array.from({ length: 7 }, () => [])
  for (const { date, list } of days) {
    week[weekdayOf(date)] = list.map(({ show, eps }) => {
      const [from, to] = [Math.min(...eps), Math.max(...eps)]
      return {
        names: names[show.id] || [show.name],
        cover: show.image?.medium || "",
        weight: show.weight || 0,
        short: (show.runtime || show.averageRuntime || 60) < 10, // 微短剧
        year: Number(date.slice(0, 4)),
        when: eps.length ? `第 ${from === to ? from : `${from}-${to}`} 集` : "",
      }
    })
  }
  return week
}

/* ---------------- 综艺：追剧日历周表 ---------------- */

const EN_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

async function loadVariety() {
  const d = await getJson(VARIETY, { timeout: 8000 })
    .catch(() => getJson(`https://gh-proxy.com/${VARIETY}`, { timeout: 8000 })) // 国内多半连不上 GitHub
  return EN_DAYS.map(k => (d?.[k] || []).filter(x => x?.title).map(x => ({ names: [x.title] })))
}

/* ---------------- 封面和评分：豆瓣 ---------------- */

/** 比较用的剧名：去掉空格标点和季数，「骑有此理 第四季」和「骑有此理」算同一部 */
const plain = s => s.replace(/[\s:：·,，!！?？]/g, "").replace(/(第[\d一二三四五六七八九十]+[季部]|特别篇|\d+)$/, "")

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
      .sort((a, b) => (a.rank === b.rank ? (b.weight || 0) - (a.weight || 0) : a.rank - b.rank)).slice(0, DAY_MAX)
  }
  const rest = new Map(week.flat().filter(x => !found.has(x.names[0])).map(x => [x.names[0], x]))
  await mapLimit([...rest.values()], 4, async it => {
    const list = await doubanSearch(it.names[0]).catch(() => [])
    const same = list.filter(x => plain(x.title) === plain(it.names[0]))
    // 重名的取年份对得上的；国产剧播出年份和豆瓣可能差一年
    const hit = it.year ? same.find(x => Math.abs(x.year - it.year) <= 1) : same[0]
    if (hit) found.set(it.names[0], hit)
  })
  return week.map(day => day.map(it => {
    const db = found.get(it.names[0])
    return { name: db?.title || it.names[0], covers: [db?.cover, it.cover].filter(Boolean), score: db?.rating > 0 ? Number(db.rating).toFixed(1) : null, unrated: !!db && !(db.rating > 0), when: it.when || "" }
  }))
}

/* ---------------- 对外 ---------------- */

/** @returns {{ week: {name, covers, score, unrated, when}[][], note: string, from: string }} week 为周一→周日，from 是其中最早的一天 */
export async function getShowWeek(kind) {
  const { load, collections, keep, from } = KINDS[kind]
  const saved = await readSaved(`week-${kind}`)
  if (saved?.from === cstToday() && Date.now() - saved.at < FRESH) return { ...saved, note: from }
  try {
    const raw = await load()
    if (!raw.some(d => d.length)) throw new Error("更新表是空的")
    const week = await addDouban(raw, collections)
    const data = { at: Date.now(), from: cstToday(), week }
    await save(`week-${kind}`, data)
    return { ...data, note: from }
  } catch (e) {
    if (!saved || Date.now() - saved.at > keep) throw e
    logger.warn(`[Huitian-daily] ${kind} 周表更新失败(${e.message})，用上次的`)
    const at = new Date(saved.at + 8 * 3600e3)
    return { ...saved, note: `${from} · 更新失败，这是 ${at.getUTCMonth() + 1}月${at.getUTCDate()}日 的数据` }
  }
}
