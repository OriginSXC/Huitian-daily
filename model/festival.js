import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * 本地节日倒计时：不依赖放假安排（新一年的安排通常 11 月前后才公布），
 * 用 resources/moyu/solarlunar.min.js 算公历/农历节日。摸鱼日历与日报共用。
 */

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/moyu/solarlunar.min.js")

let lunar
function loadLunar() {
  if (lunar !== undefined) return lunar
  try {
    // UMD 包，插件是 ESM 不能直接 require，注入 module/exports 执行
    const module = { exports: {} }
    new Function("module", "exports", fs.readFileSync(LIB, "utf8"))(module, module.exports)
    lunar = typeof module.exports.lunar2solar === "function" ? module.exports : null
  } catch (err) {
    logger.warn(`[Huitian-daily] 农历库加载失败，节日倒计时不可用: ${err.message}`)
    lunar = null
  }
  return lunar
}

// [名称, 类型, 月, 日]；term 为第 n 个节气（清明=7，日期每年 4/4~4/5 浮动）
const FESTIVALS = [
  ["元旦", "solar", 1, 1],
  ["春节", "lunar", 1, 1],
  ["清明", "term", 7],
  ["劳动节", "solar", 5, 1],
  ["端午", "lunar", 5, 5],
  ["中秋", "lunar", 8, 15],
  ["国庆", "solar", 10, 1],
]

function festivalDate(lib, f, year) {
  if (f[1] === "solar") return new Date(year, f[2] - 1, f[3])
  if (f[1] === "term") {
    const day = lib.getTerm(year, f[2])
    return day > 0 ? new Date(year, 3, day) : null
  }
  const r = lib.lunar2solar(year, f[2], f[3])
  return r && r !== -1 ? new Date(r.cYear, r.cMonth - 1, r.cDay) : null
}

const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** 当天农历，如 { monthCN: "冬月", dayCN: "廿二" }；农历库不可用时返回 null */
export function lunarOf(d) {
  const r = loadLunar()?.solar2lunar(d.getFullYear(), d.getMonth() + 1, d.getDate())
  return r && r !== -1 ? { monthCN: r.monthCn, dayCN: r.dayCn } : null
}

/**
 * 各节日下一次到来的日期与剩余天数（不含当天），按时间先后排序。
 * 农历节日按"明年的农历日期"重新换算，不能简单把公历年份 +1。
 * @returns {{name: string, date: Date, days: number}[]}  农历库不可用时返回 []
 */
export function upcomingFestivals(now = new Date()) {
  const lib = loadLunar()
  if (!lib) return []
  const today = startOfDay(now)
  const list = []
  for (const f of FESTIVALS) {
    let d = festivalDate(lib, f, today.getFullYear())
    if (d && d <= today) d = festivalDate(lib, f, today.getFullYear() + 1)
    if (!d) continue
    list.push({ name: f[0], date: d, days: Math.round((d - today) / 86400000) })
  }
  return list.sort((a, b) => a.days - b.days)
}
