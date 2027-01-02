import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * 本地农历与节日：不依赖放假安排（新一年的安排通常 11 月前后才公布），
 * 用 resources/moyu/lunar.js（lunar-javascript）换算。日报、摸鱼日历、万年历共用。
 */

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/moyu/lunar.js")

let lib
/** 农历库；加载失败返回 null */
export function lunarLib() {
  if (lib !== undefined) return lib
  try {
    // UMD 包，插件是 ESM 不能直接 require，注入 module/exports 执行
    const module = { exports: {} }
    new Function("module", "exports", fs.readFileSync(LIB, "utf8"))(module, module.exports)
    lib = module.exports.Solar && module.exports.Lunar ? module.exports : null
  } catch (err) {
    logger.warn(`[Huitian-daily] 农历库加载失败，农历和节日倒计时不可用: ${err.message}`)
    lib = null
  }
  return lib
}

/** 公历 Date → 农历对象（lunar-javascript 的 Lunar）；农历库不可用时返回 null */
export function toLunar(d) {
  return lunarLib()?.Solar.fromYmd(d.getFullYear(), d.getMonth() + 1, d.getDate()).getLunar() ?? null
}

// [名称, 类型, 月, 日]；term 为节气（清明每年 4/4~4/6 浮动）
const FESTIVALS = [
  ["元旦", "solar", 1, 1],
  ["春节", "lunar", 1, 1],
  ["清明", "term"],
  ["劳动节", "solar", 5, 1],
  ["端午", "lunar", 5, 5],
  ["中秋", "lunar", 8, 15],
  ["国庆", "solar", 10, 1],
]

const toDate = solar => new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay())

function festivalDate(f, year) {
  if (f[1] === "solar") return new Date(year, f[2] - 1, f[3])
  if (f[1] === "term") return toDate(lunarLib().Lunar.fromYmd(year, 1, 1).getJieQiTable()[f[0]])
  return toDate(lunarLib().Lunar.fromYmd(year, f[2], f[3]).getSolar())
}

const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** 当天农历，如 { monthCN: "冬月", dayCN: "廿二" }；农历库不可用时返回 null */
export function lunarOf(d) {
  const l = toLunar(d)
  return l && { monthCN: `${l.getMonthInChinese()}月`, dayCN: l.getDayInChinese() }
}

/**
 * 各节日下一次到来的日期与剩余天数（不含当天），按时间先后排序。
 * 农历节日按"明年的农历日期"重新换算，不能简单把公历年份 +1。
 * @returns {{name: string, date: Date, days: number}[]}  农历库不可用时返回 []
 */
export function upcomingFestivals(now = new Date()) {
  if (!lunarLib()) return []
  const today = startOfDay(now)
  const list = []
  for (const f of FESTIVALS) {
    let d = festivalDate(f, today.getFullYear())
    if (d && d <= today) d = festivalDate(f, today.getFullYear() + 1)
    list.push({ name: f[0], date: d, days: Math.round((d - today) / 86400000) })
  }
  return list.sort((a, b) => a.days - b.days)
}

/** 某年某月第 n 个星期几（周日 = 0）是几号 */
const nthWeekday = (year, month, weekday, n) => 1 + ((weekday - new Date(year, month - 1, 1).getDay() + 7) % 7) + (n - 1) * 7

/** 复活节：春分后第一次满月之后的星期日，公历算法（Meeus/Jones/Butcher） */
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100
  const h = (19 * a + b - (b >> 2) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return [Math.floor(n / 31), (n % 31) + 1]
}

/** 国外的节日，返回 { key, name } 或 undefined；感恩节美国是 11 月第四个星期四，加拿大是 10 月第二个星期一 */
export function foreignFestival(d) {
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate()
  const [em, ed] = easter(y)
  if (m === 2 && day === 14) return { key: "qingren", name: "情人节" }
  if (m === em && day === ed) return { key: "fuhuo", name: "复活节" }
  if (m === 10 && day === nthWeekday(y, 10, 1, 2)) return { key: "ganen-ca", name: "加国感恩节" }
  if (m === 10 && day === 31) return { key: "wansheng", name: "万圣节" }
  if (m === 11 && day === nthWeekday(y, 11, 4, 4)) return { key: "ganen", name: "感恩节" }
  if (m === 12 && day === 25) return { key: "shengdan", name: "圣诞节" }
}
