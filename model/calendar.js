import { foreignFestival, toLunar } from "./festival.js"
import { dayPlan, loadTable } from "./holiday.js"
import { birthdayOf, currentMoyuStyle, eggOf } from "./moyuText.js"

/** 万年历：一个月的公历 / 农历 / 节气 / 节日 / 放假调休，以及某一天的干支和宜忌 */

export const MIN_YEAR = 1901
export const MAX_YEAR = 2100

const WEEK = ["一", "二", "三", "四", "五", "六", "日"]
const ALMANAC_MAX = 10 // 宜忌各最多列几项
const BIRTHDAY_SINCE = 2026 // 更早的年份还没有这些角色，不标生日

const LUNAR_FEST = {
  "1-1": "春节", "1-15": "元宵节", "2-2": "龙抬头", "5-5": "端午节", "7-7": "七夕",
  "7-15": "中元节", "8-15": "中秋节", "9-9": "重阳节", "12-8": "腊八节",
}
const SOLAR_FEST = {
  "1-1": "元旦", "3-8": "妇女节", "3-12": "植树节", "4-1": "愚人节",
  "5-1": "劳动节", "5-4": "青年节", "6-1": "儿童节", "7-1": "建党节", "8-1": "建军节",
  "9-10": "教师节", "10-1": "国庆节",
}
// 某月第 n 个周日
const SUNDAY_FEST = { "5-2": "母亲节", "6-3": "父亲节" }

const pad = n => String(n).padStart(2, "0")
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const monday = d => (d.getDay() + 6) % 7 // 周一=0..周日=6

function festivalOf(d, lunar) {
  const m = d.getMonth() + 1, day = d.getDate()
  if (addDays(d, 1).getDate() !== day) {
    // 除夕：第二天是正月初一（腊月可能只有 29 天）
    const next = toLunar(addDays(d, 1))
    if (next.getMonth() === 1 && next.getDay() === 1) return "除夕"
  }
  return LUNAR_FEST[`${lunar.getMonth()}-${lunar.getDay()}`] // 闰月的月份是负数，不会误配
    || SOLAR_FEST[`${m}-${day}`]
    || (d.getDay() === 0 && SUNDAY_FEST[`${m}-${Math.ceil(day / 7)}`])
    || foreignFestival(d)?.name
    || ""
}

function cellOf(d, date, table, style) {
  const lunar = toLunar(d)
  const festival = festivalOf(d, lunar)
  const term = lunar.getJieQi()
  const k = keyOf(d)
  const born = d.getFullYear() >= BIRTHDAY_SINCE && birthdayOf(d, style)
  return {
    day: d.getDate(),
    icon: born ? "🎂" : "",
    text: festival || term || (born && `${born.nick}生日`) || (lunar.getDay() === 1 ? `${lunar.getMonthInChinese()}月` : lunar.getDayInChinese()),
    special: !!(festival || term || born),
    weekend: monday(d) >= 5,
    other: d.getMonth() !== date.getMonth(),
    active: k === keyOf(date),
    mark: table.holidays[k] ? "休" : table.workdays[k] ? "班" : "",
  }
}

/**
 * 解析「万年历」后面的日期：空 = 今天；上月 / 下月；2027；2027年2月；2027-2-6；2月；2月6日
 * @returns {Date|null} 认不出或日期不存在时返回 null
 */
export function parseCalendarDate(text, now = new Date()) {
  const s = text.trim()
  if (!s || /^(今天|今日|本月|这个?月)$/.test(s)) return now
  const shift = { 上月: -1, 上个月: -1, 下月: 1, 下个月: 1 }[s]
  if (shift) return new Date(now.getFullYear(), now.getMonth() + shift, 1)

  const m = s.match(/^(\d{4})(?:年|[-/.]|$)(?:(\d{1,2})(?:月|[-/.]|$)(?:(\d{1,2})[日号]?)?)?$/)
  const short = !m && s.match(/^(\d{1,2})(?:月|[-/.])(?:(\d{1,2})[日号]?)?$/)
  if (!m && !short) return null
  const [y, mo, d] = m
    ? [+m[1], +(m[2] ?? 1), +(m[3] ?? 1)]
    : [now.getFullYear(), +short[1], +(short[2] ?? 1)]
  const date = new Date(y, mo - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  // 只说到月份且就是本月时，高亮今天
  const dayGiven = m ? m[3] : short[2]
  if (!dayGiven && y === now.getFullYear() && mo === now.getMonth() + 1) return now
  return date
}

/**
 * @param date 要高亮的日期，月历取它所在的月份
 * @param style 摸鱼日历选了哪些画风：标出选中角色的生日，高亮的那天是彩蛋日时也标出来
 */
export function buildCalendar(date, table, style = currentMoyuStyle()) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1)
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0)
  const start = addDays(first, -monday(first))
  const total = Math.ceil((monday(first) + last.getDate()) / 7) * 7
  const cells = Array.from({ length: total }, (_, i) => cellOf(addDays(start, i), date, table, style))
  const since = date.getFullYear() >= BIRTHDAY_SINCE
  const born = since && birthdayOf(date, style)
  const egg = since && !born && eggOf(dayPlan(table, date), date, style)
  if (egg) cells.find(c => c.active).icon = egg.icon

  const lunar = toLunar(date)
  const next = lunar.getNextJieQi(true) // 按天算，不含当天
  const s = next.getSolar()
  const nextDate = new Date(s.getYear(), s.getMonth() - 1, s.getDay())
  return {
    title: `${date.getFullYear()}年${date.getMonth() + 1}月`,
    cells,
    day: {
      solar: `${date.getMonth() + 1}月${date.getDate()}日 星期${WEEK[monday(date)]}`,
      lunar: `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`,
      ganzhi: `${lunar.getYearInGanZhi()}${lunar.getYearShengXiao()}年 ${lunar.getMonthInGanZhi()}月 ${lunar.getDayInGanZhi()}日`,
      term: lunar.getJieQi(),
      nextTerm: { name: next.getName(), date: `${s.getMonth()}月${s.getDay()}日`, days: Math.round((nextDate - date) / 86400e3) },
      yi: lunar.getDayYi().slice(0, ALMANAC_MAX),
      ji: lunar.getDayJi().slice(0, ALMANAC_MAX),
      fun: born ? { icon: "🎂", text: `${born.name}的生日` } : egg ? { icon: egg.icon, text: `${egg.name}的彩蛋日` } : null,
    },
  }
}

function toHtml(c) {
  const cell = x => `<div class="cal-cell${x.other ? " other" : ""}${x.weekend ? " weekend" : ""}${x.active ? " active" : ""}">` +
    (x.mark ? `<i class="cal-mark ${x.mark === "休" ? "rest" : "work"}">${x.mark}</i>` : "") + (x.icon ? `<i class="cal-icon">${x.icon}</i>` : "") +
    `<b>${x.day}</b><span${x.special ? ' class="special"' : ""}>${x.text}</span></div>`
  const { day: d } = c
  return `<div class="cal">
    <div class="cal-head"><b>${c.title}</b><div>${d.ganzhi}</div></div>
    <div class="cal-grid">
      ${WEEK.map((w, i) => `<div class="cal-week${i >= 5 ? " weekend" : ""}">${w}</div>`).join("")}
      ${c.cells.map(cell).join("\n      ")}
    </div>
    <div class="cal-day">
      <div class="cal-info"><b>${d.solar}</b> 农历${d.lunar}${d.term ? ` · 今日${d.term}` : ""} · 距${d.nextTerm.name}（${d.nextTerm.date}）${d.nextTerm.days}天</div>
      <div class="cal-row"><i class="yi">宜</i><span>${d.yi.join(" ") || "无"}</span></div>
      <div class="cal-row"><i class="ji">忌</i><span>${d.ji.join(" ") || "无"}</span></div>${d.fun ? `
      <div class="cal-row"><i>${d.fun.icon}</i><span>${d.fun.text}</span></div>` : ""}
    </div>
  </div>`
}

/** 万年历 HTML 片段 */
export async function calendarHtml(date = new Date(), style) {
  return toHtml(buildCalendar(addDays(date, 0), await loadTable(), style))
}
