import { readSaved, save } from "./store.js"
import { doubanMovies, maoyanMovies } from "./sources.js"
import { cstToday } from "./time.js"
import { tmdbKey, tmdbMovies } from "./tmdb.js"

/**
 * 本周电影：本周上映、下周上映、正在热映。豆瓣有评分和类型，猫眼有想看人数，两边合起来用，
 * 哪个不通就只用另一个；都不通时用 TMDB（要 key）。
 */

const DAY = 86400e3
const FRESH = 6 * 3600e3 // 这段时间内重复查不再联网
const KEEP = 3 * DAY // 来源不通时，存下的最多顶几天
const MAX = { now: 16, next: 12, hot: 8 }

const addDays = (ymd, n) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10)

/** 「12.31」→ 2026-12-31：豆瓣不写年份，取离今天最近的那一年 */
function fullDate(md) {
  const m = md?.match(/^(\d\d)\.(\d\d)$/)
  if (!m) return ""
  const today = cstToday()
  const year = Number(today.slice(0, 4))
  const gap = d => Math.abs(new Date(d) - new Date(today))
  return [year - 1, year, year + 1].map(y => `${y}-${m[1]}-${m[2]}`).sort((a, b) => gap(a) - gap(b))[0]
}

async function fromDouban() {
  const lists = await Promise.all(["movie_showing", "movie_soon"].map(c => doubanMovies(c)))
  return [...new Map(lists.flat().map(x => [x.id, { ...x, date: fullDate(x.date) }])).values()]
}

/** 比较用的片名，只去掉空格标点和「（重映版）」；「沙丘2」和「沙丘3」是两部，数字要留着 */
const titleKey = s => s.toLowerCase().replace(/[（(][^（()）]*(版|重映)[）)]/g, "").replace(/[\s:：·・,，.。!！?？\-—~～“”"'‘’《》()（）]/g, "")

/** 两边合并，同一部以豆瓣的资料为主、猫眼的日期为准（它带年份） */
function merge(douban, maoyan) {
  const out = new Map(douban.map((x, i) => [titleKey(x.title), { ...x, order: i }]))
  for (const m of maoyan) {
    const key = titleKey(m.title)
    const d = out.get(key)
    out.set(key, d ? { ...d, date: m.date, wish: m.wish, shows: m.shows, cover: d.cover || m.cover } : { ...m, order: 999 })
  }
  return [...out.values()]
}

/** @returns {{ list: { title, date, rating, genre, cover, wish?, shows?, order }[], source: string }} */
async function load(monday) {
  const [d, m] = await Promise.allSettled([fromDouban(), maoyanMovies()])
  const ok = [["豆瓣", d], ["猫眼", m]].filter(([name, r]) => {
    if (r.status === "fulfilled" && r.value.length) return true
    logger.warn(`[Huitian-daily] 本周电影: ${name}不可用(${r.reason?.message || "返回空"})`)
    return false
  })
  if (ok.length) return { list: merge(d.value || [], m.value || []), source: ok.map(x => x[0]).join("、") }
  if (!tmdbKey()) throw d.reason || m.reason || new Error("电影列表是空的")
  const list = await tmdbMovies(addDays(monday, -30), addDays(monday, 13))
  if (!list.length) throw new Error("电影列表是空的")
  return { list: list.map((x, i) => ({ ...x, order: i })), source: "TMDB" }
}

/** @returns {{ now: object[], next: object[], hot: object[], monday: string, source: string, stale: string }} */
export async function getWeekMovies() {
  const today = cstToday()
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
  const saved = await readSaved("movies")
  let data = saved
  if (!saved || Date.now() - saved.at > FRESH) {
    try {
      data = { at: Date.now(), ...await load(monday) }
      await save("movies", data)
    } catch (e) {
      if (!saved || Date.now() - saved.at > KEEP) throw e
      logger.warn(`[Huitian-daily] 本周电影更新失败(${e.message})，用上次的`)
    }
  }
  const { list, source, at } = data
  const between = (a, b) => list.filter(x => x.date >= a && x.date <= b)
  // 先挑想看人数多的，再按日期排；没有人数时按豆瓣的顺序
  const pick = (arr, max) => [...arr].sort((a, b) => (b.wish || 0) - (a.wish || 0) || a.order - b.order).slice(0, max)
    .sort((a, b) => a.date.localeCompare(b.date))
  const old = Date.now() - at > FRESH ? new Date(at + 8 * 3600e3) : null
  return {
    monday, source,
    now: pick(between(monday, addDays(monday, 6)), MAX.now),
    next: pick(between(addDays(monday, 7), addDays(monday, 13)), MAX.next),
    // 老片重映的上映日期是当年的，只要近两个月的
    hot: between(addDays(monday, -60), addDays(monday, -1)).sort((a, b) => (b.shows || 0) - (a.shows || 0) || a.order - b.order).slice(0, MAX.hot),
    stale: old ? `更新失败，这是 ${old.getUTCMonth() + 1}月${old.getUTCDate()}日 的数据` : "",
  }
}
