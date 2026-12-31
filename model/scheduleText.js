/**
 * 把定时配置翻成人话，给「日报帮助」用。
 * 只认常见写法（固定时分 + 每天 / 每周几 / 每月几号），其它复杂 cron 原样展示，绝不抛错。
 */
import { get as cfg } from "./config.js"

const WEEK = ["周日", "周一", "周二", "周三", "周四", "周五", "周六", "周日"]
const CACHE_CN = { bangumi: "番剧", epic: "Epic", history: "历史上的今天", huitian_daily: "日报", moyu: "摸鱼" }
const pad = n => String(n).padStart(2, "0")
const isNum = s => /^\d+$/.test(s)
const isAny = s => s === "*" || s === "?"

function weekText(dow) {
  if (/^[0-7]$/.test(dow)) return `每${WEEK[dow]}`
  let m = dow.match(/^([0-7])-([0-7])$/)
  if (m) return `${WEEK[m[1]]}至${WEEK[m[2]]}`
  if (/^[0-7](,[0-7])+$/.test(dow)) return `每${dow.split(",").map(d => WEEK[d]).join("、")}`
  return null
}

/** '0 40 8 * * ?' → '每天 08:40'；认不出来就原样返回 */
export function cronToText(cron) {
  const raw = String(cron ?? "").trim()
  let f = raw.split(/\s+/)
  if (f.length === 5) f = ["0", ...f]
  if (f.length < 6) return raw
  const [sec, min, hour, dom, mon, dow] = f
  if (!isNum(sec) || !isNum(min) || !isNum(hour) || mon !== "*") return raw
  const time = `${pad(hour)}:${pad(min)}${Number(sec) ? `:${pad(sec)}` : ""}`
  if (isAny(dom) && isAny(dow)) return `每天 ${time}`
  if (isAny(dom)) { const w = weekText(dow); return w ? `${w} ${time}` : raw }
  if (isNum(dom) && isAny(dow)) return `每月${Number(dom)}日 ${time}`
  return raw
}

const TASKS = [
  { app: "report",  sw: "isAutoPush", title: "回天日报推送", push: true },
  { app: "moyu",    sw: "isAutoPush", title: "摸鱼日历推送", push: true },
  { app: "bangumi", sw: "isAutoPush", title: "今日番剧推送", push: true },
  { app: "drama",   sw: "isAutoPush", title: "热剧更新推送", push: true },
  { app: "variety", sw: "isAutoPush", title: "综艺更新推送", push: true },
  { app: "cleanup", sw: "enable",     title: "清理缓存" },
]

/** @returns {{cmd: string, desc: string}[]} 与帮助页 cmd-row 同结构 */
export function scheduleItems() {
  return TASKS.map(t => {
    const c = cfg(t.app)
    const on = c[t.sw] !== false && !!String(c.cron ?? "").trim()
    const notes = []
    if (!on) notes.push("已关闭")
    else {
      if (c.jitter > 0) notes.push(`随机延后 ≤${c.jitter}s`)
      if (t.push && !(c.groupList || []).length) notes.push("未设置推送群")
    }
    let desc = t.title
    if (t.app === "cleanup" && on) {
      const targets = (c.targets?.length ? c.targets : ["bangumi", "epic"]).map(x => CACHE_CN[x] || x)
      desc += `：${targets.join("、")}`
    }
    if (notes.length) desc += `（${notes.join("，")}）`
    return { cmd: on ? cronToText(c.cron) : "—", desc }
  })
}
