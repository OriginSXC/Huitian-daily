import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import fetch from "node-fetch"
import { lunarOf, upcomingFestivals } from "./festival.js"

/**
 * 摸鱼日历：放假 / 调休 / 倒计时全部本地计算（60s v3 起不再提供 moyu 接口）。
 * 放假安排每天联网更新一次：优先 ShuYZ 中国节假日日历，备用 chinese-days；都取不到就用随插件附带的一份。
 */

const BUNDLED = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/moyu/holidays.json")
const REMOTE = [
  { url: "https://www.shuyz.com/githubfiles/china-holiday-calender/master/holidayCal.ics", parse: parseIcs },
  { url: "https://cdn.jsdelivr.net/npm/chinese-days/dist/chinese-days.json", parse: parseChineseDays },
]
const FETCH_TIMEOUT = 6000
const TTL_OK = 24 * 3600e3
const TTL_FAIL = 3600e3

let table = null // { holidays: { "YYYY-MM-DD": 节日名 }, workdays: { … } }
let nextFetch = 0

/** ICS 日历：一天一个事件，SUMMARY 形如 "春节 假期 第1天/共9天" / "春节 补班 第1天/共2天" */
export function parseIcs(text) {
  const t = { holidays: {}, workdays: {} }
  const events = text.replace(/\r?\n[ \t]/g, "").split("BEGIN:VEVENT").slice(1) // 先还原折行
  for (const ev of events) {
    const field = k => ev.match(new RegExp(`^${k}[^:\\r\\n]*:(.*)$`, "m"))?.[1].trim() || ""
    const [name, kind] = field("SUMMARY").split(/\s+/)
    const start = field("DTSTART").match(/^(\d{4})(\d{2})(\d{2})/)
    const target = kind === "假期" ? t.holidays : kind === "补班" ? t.workdays : null
    if (!target || !start) continue
    const end = field("DTEND").slice(0, 8) // 不含当天
    let d = new Date(+start[1], start[2] - 1, +start[3])
    do {
      target[key(d)] = name
      d = addDays(d, 1)
    } while (key(d).replace(/-/g, "") < end)
  }
  return t
}

/** chinese-days：值形如 "Spring Festival,春节,4"，只留中文名 */
export function parseChineseDays(text) {
  const j = JSON.parse(text)
  const pick = o => Object.fromEntries(Object.entries(o || {}).map(([d, v]) => [d, String(v).split(",")[1] || String(v)]))
  return { holidays: pick(j.holidays), workdays: pick(j.workdays) }
}

async function fetchRemote({ url, parse }) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT)
  try {
    const res = await fetch(url, { signal: ctl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const t = parse(await res.text())
    if (!Object.keys(t.holidays).length || !Object.keys(t.workdays).length) throw new Error("数据为空")
    return t
  } finally {
    clearTimeout(timer)
  }
}

/** 放假表 { holidays, workdays }，键为 YYYY-MM-DD；每天联网更新一次 */
export async function loadTable() {
  if (!table) table = JSON.parse(fs.readFileSync(BUNDLED, "utf8"))
  if (Date.now() < nextFetch) return table
  nextFetch = Date.now() + TTL_FAIL
  for (const src of REMOTE) {
    try {
      const t = await fetchRemote(src)
      // 按年份覆盖：安排有调整时整年换新；万一镜像给的是旧版，也不会丢掉已有年份
      const years = new Set(Object.keys(t.holidays).map(k => k.slice(0, 4)))
      const keep = o => Object.fromEntries(Object.entries(o).filter(([k]) => !years.has(k.slice(0, 4))))
      table = {
        holidays: { ...keep(table.holidays), ...t.holidays },
        workdays: { ...keep(table.workdays), ...t.workdays },
      }
      nextFetch = Date.now() + TTL_OK
      break
    } catch (e) {
      logger.warn(`[Huitian-daily] 放假数据更新失败: ${src.url} - ${e.message}`)
    }
  }
  return table
}

const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const isWeekendDay = d => d.getDay() === 0 || d.getDay() === 6

/** 从 first 起连续放假的日子（含相连的普通周末） */
function holidayBlock(t, first) {
  const off = d => !!t.holidays[key(d)] || (isWeekendDay(d) && !t.workdays[key(d)])
  let start = first
  while (off(addDays(start, -1))) start = addDays(start, -1)
  const days = []
  for (let d = start; off(d); d = addDays(d, 1)) days.push(d)
  return days
}

/** 当天放什么假；今年的安排还没有数据时，至少认得出节日当天 */
function holidayOf(t, today) {
  const name = t.holidays[key(today)]
  if (name || Object.keys(t.holidays).some(k => k.startsWith(`${today.getFullYear()}-`))) return name
  const fest = upcomingFestivals(addDays(today, -1))[0]
  return fest?.days === 1 ? fest.name : undefined
}

/**
 * 今天是什么日子，给文案用。kind：holiday 放假 / weekend 周末 / makeup 调休上班 / eve 明天放假 / friday 明天周末 / normal
 * @returns {{ kind, name?, day?, total?, last?, untilWork, untilOff, offName? }}
 *   name 假期名（调休时是为哪个假期调的）；day / total 假期第几天、共几天；last 明天就要上班；makeupNext 明天是调休；
 *   untilWork / untilOff 离上班、离休息还有几天；offName 下次休息是放假时的假期名
 */
export function dayPlan(t, now) {
  const today = addDays(now, 0)
  const off = d => !!holidayOf(t, d) || (isWeekendDay(d) && !t.workdays[key(d)])
  const until = want => {
    let n = 1
    while (n < 60 && off(addDays(today, n)) !== want) n++
    return n
  }
  const untilWork = until(false), untilOff = until(true)
  const base = { untilWork, untilOff, offName: holidayOf(t, addDays(today, untilOff)) }
  // 同一个假期的连续天数
  const span = (d, step) => {
    const name = holidayOf(t, d)
    let n = 0
    while (holidayOf(t, addDays(d, step * (n + 1))) === name) n++
    return n
  }
  const name = holidayOf(t, today)
  if (name) {
    const before = span(today, -1)
    return { ...base, kind: "holiday", name, day: before + 1, total: before + 1 + span(today, 1), last: untilWork === 1 }
  }
  if (off(today)) return { ...base, kind: "weekend", last: untilWork === 1, makeupNext: !!t.workdays[key(addDays(today, 1))] }
  if (untilOff === 1 && base.offName) return { ...base, kind: "eve", name: base.offName, total: span(addDays(today, 1), 1) + 1 }
  if (t.workdays[key(today)]) return { ...base, kind: "makeup", name: t.workdays[key(today)] }
  return { ...base, kind: untilOff === 1 ? "friday" : "normal" }
}

export const getDayPlan = async (now = new Date()) => dayPlan(await loadTable(), now)

/** @returns 当天的摸鱼信息；nextHoliday 为 null 表示放假安排还没公布 */
export async function getMoyuCalendar(now = new Date()) {
  return calcMoyu(await loadTable(), now)
}

export function calcMoyu(t, now) {
  const today = addDays(now, 0)
  const dow = today.getDay()
  const isWeekend = isWeekendDay(today)

  const holidayName = holidayOf(t, today)

  // 正在放的假期要整段跳过，否则假期中"下个摸鱼日"会指向明天
  let from = addDays(today, 1)
  if (holidayName) while (t.holidays[key(from)]) from = addDays(from, 1)
  let nextHoliday = null
  for (let i = 0, d = from; i < 366; i++, d = addDays(d, 1)) {
    const name = t.holidays[key(d)]
    if (!name) continue
    const days = holidayBlock(t, d).filter(x => x > today)
    const names = new Set(days.map(x => t.holidays[key(x)]).filter(Boolean))
    const workdays = Object.keys(t.workdays)
      .filter(k => names.has(t.workdays[k]) && Math.abs(new Date(`${k}T00:00:00`) - d) < 40 * 86400e3 && k > key(today))
      .sort()
      .map(k => `${Number(k.slice(5, 7))}/${Number(k.slice(8))}`)
    nextHoliday = {
      name,
      date: key(days[0]),
      until: Math.round((days[0] - today) / 86400e3),
      duration: days.length,
      workdays,
    }
    break
  }

  return {
    lunar: lunarOf(today),
    isWeekend,
    isWorkday: !holidayName && (!isWeekend || !!t.workdays[key(today)]),
    currentHoliday: holidayName ? { name: holidayName } : null,
    nextHoliday,
    toWeekEnd: 6 - dow,                  // 周日算到下周六
    toFriday: (5 - dow + 7) % 7,
  }
}
