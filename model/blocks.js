import { api } from "./api.js"
import { get as cfg } from "./config.js"
import { calendarHtml } from "./calendar.js"
import { CURRENCIES, DOUBAN_LISTS, LEAGUES, HistoryEventType } from "./constants.js"
import { ModuleError } from "./errors.js"
import { blockSettings } from "./modules.js"
import { columns, getMatches, getTable } from "./leagues.js"
import { findRegion, getFuelPrice } from "./fuel.js"
import { getLogo } from "./logos.js"
import { coverWidth } from "./render.js"
import { getShowWeek, todayIndex } from "./shows.js"
import { cstTime, cstToday } from "./time.js"
import { getWeather, weatherIcon } from "./weather.js"

/**
 * 日报和摸鱼日历共用的模块。各函数返回 HTML 片段，没有可用数据时返回 null（会重试），
 * 重试也没用的抛 ModuleError；样式在 resources/common/blocks.css。
 */

export const escapeHtml = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/* ---------------- 封面 ---------------- */

/**
 * 按封面清晰度（render.cover_width 的 150 / 200 / 400 三档）换成对应大小的图，返回依次尝试的地址；
 * 换不了大小的图床原样返回
 */
export function coverUrls(url) {
  const width = coverWidth()
  if (/\.doubanio\.com\//.test(url || "")) {
    // s 270px / m 540px / l 1080px
    return [url.replace(/\/[sml]_ratio_poster\//, `/${width > 200 ? "m" : "s"}_ratio_poster/`), url].filter((u, i, a) => a.indexOf(u) === i)
  }
  if (/^https:\/\/cdn\d*\.(epicgames\.com|unrealengine\.com)\//.test(url || "") && !url.includes("?")) {
    // 原图有 1MB 左右，让它的 CDN 缩小；横图比竖版封面占得宽，取大一些
    const w = { 150: 320, 200: 480, 400: 960 }[width]
    return [`${url}?h=${w * 9 / 16}&w=${w}&quality=medium&resize=1`, url]
  }
  return [url]
}

/* ---------------- 历史上的今天 ---------------- */

const HISTORY_MAX = 10

/** 百科的条目里偶尔夹着链接代码，有的还没写完整 */
const plainText = s => String(s ?? "").replace(/<[^<>]*(>|$)/g, "").replace(/&nbsp;/g, " ").trim()

/** 按年份排序并配好分类样式 */
export async function getHistoryData() {
  const data = await api.getTodayInHistory()
  if (!data?.items) throw new Error("today-in-history 返回缺少 items")
  const year = it => (/^\d+$/.test(it.year) ? Number(it.year) : 0)
  const items = [...data.items].sort((a, b) => year(a) - year(b)).map(it => {
    const t = HistoryEventType[it.type] || HistoryEventType.event
    return { ...it, title: plainText(it.title), description: plainText(it.description), _label: t.label, _color: t.color, _emoji: t.emoji }
  })
  return { ...data, items }
}

/** 精简列表；条目太多时优先留「事件」 */
async function historyHtml() {
  const { items } = await getHistoryData()
  const keep = new Set([...items].sort((a, b) => (b._label === "事件") - (a._label === "事件")).slice(0, HISTORY_MAX))
  return items.filter(it => keep.has(it)).map(it =>
    `<div class="hist-row"><b style="color:${it._color}">${escapeHtml(it.year)}</b><i style="background:${it._color}">${it._label}</i><span>${escapeHtml(it.title)}</span></div>`,
  ).join("\n") || null
}

/* ---------------- Epic ---------------- */

const EPIC_MAX = 4

// "2027-01-08 00:00:00" → "1/8 00:00"
const shortTime = s => String(s || "").replace(/^\d{4}[-/]0?(\d+)[-/]0?(\d+)\s+(\d{2}:\d{2}).*$/, "$1/$2 $3")

async function epicHtml() {
  const games = (await api.getEpicFree()).slice(0, EPIC_MAX)
  if (!games.length) return null
  const covers = await Promise.all(games.map(g => api.fetchImageDataURI(coverUrls(g.cover))))
  return `<div class="epic-grid">${games.map((g, i) => `
    <div class="epic-card">
      <div class="epic-cover">${covers[i] ? `<img src="${covers[i]}" />` : ""}<i class="${g.isFreeNow ? "now" : "soon"}">${g.isFreeNow ? "正在免费" : "即将免费"}</i></div>
      <b>${escapeHtml(g.title)}</b>
      <span>${escapeHtml(g.isFreeNow ? `${shortTime(g.freeEnd)} 截止` : `${shortTime(g.freeStart)} 开始`)}</span>
    </div>`).join("")}</div>`
}

/* ---------------- 今日热剧 / 今日综艺 ---------------- */

/** 封面墙：一行 5 个，带评分，同一行的剧名、集数、平台各自对齐；items 为 [{ title, rating, cover, when?, platforms? }]，cover 可以是几个候选地址，有 when 时写在剧名下面、不标名次 */
export async function posterGrid(items) {
  if (!items.length) return null
  const covers = await Promise.all(items.map(x => api.fetchImageDataURI([x.cover].flat().flatMap(coverUrls))))
  return `<div class="db-grid${covers.some(Boolean) ? "" : " no-cover"}">${items.map((x, i) => `
    <div><div class="db-cover">${covers[i] ? `<img src="${covers[i]}" />` : "<small>暂无封面</small>"}${x.when == null ? `<i>${i + 1}</i>` : ""}${x.rating > 0 ? `<em>${Number(x.rating).toFixed(1)}</em>` : ""}</div>
      <b>${escapeHtml(x.title)}</b>${x.when ? `<span class="db-when">${escapeHtml(x.when)}</span>` : ""}${x.platforms ? `<span class="db-platform">${escapeHtml(x.platforms)}</span>` : ""}</div>`).join("")}</div>`
}

export const SHOW_MAX = 10 // 两行

/** 今天更新的热剧 / 综艺；今天没有更新时整块不显示 */
async function todayShowsHtml(kind) {
  const { week } = await getShowWeek(kind)
  const items = week[todayIndex()]
  if (!items.length) throw new ModuleError(`今天没有${kind === "drama" ? "热剧" : "综艺"}更新`, { hidden: true })
  return posterGrid(items.slice(0, SHOW_MAX).map(x => ({ title: x.name, rating: x.score, cover: x.covers, when: x.when, platforms: x.platforms?.join(" / ") })))
}

/* ---------------- 赛事 ---------------- */

const logoImg = src => (src ? `<img src="${src}" />` : "<i></i>")

/** 同一个队标只抓一次，返回 { 地址: data URI } */
async function inlineLogos(urls) {
  const list = [...new Set(urls.filter(Boolean))]
  const data = await Promise.all(list.map(getLogo))
  return Object.fromEntries(list.map((u, i) => [u, data[i]]))
}

function dateTitle(day) {
  const i = [cstToday(-1), cstToday(), cstToday(1)].indexOf(day)
  const [, m, d] = day.split("-").map(Number)
  return `${m}月${d}日 周${"日一二三四五六"[new Date(`${day}T00:00:00`).getDay()]}${i >= 0 ? ` · ${["昨天", "今天", "明天"][i]}` : ""}`
}

/** @param tagged  比赛带 league 时在前面标出联赛名（几个联赛混排时用） */
async function matchesHtml(matches, tagged = false) {
  const logos = await inlineLogos(matches.flatMap(m => [m.leftLogo, m.rightLogo]))
  const days = Map.groupBy ? [...Map.groupBy(matches, m => m.time.slice(0, 10))] : Object.entries(matches.reduce((o, m) => ((o[m.time.slice(0, 10)] ??= []).push(m), o), {}))
  return days.map(([day, list]) => `<div class="fb-day">${dateTitle(day)}</div>` + list.map(m => `
    <div class="fb-match"><span class="fb-time">${m.time.slice(11, 16)}${tagged ? `<em>${escapeHtml(m.league)}</em>` : ""}</span>
      <b class="fb-home">${escapeHtml(m.left)}</b>${logoImg(logos[m.leftLogo])}
      <strong class="${m.leftScore == null ? "vs" : ""}">${m.leftScore == null ? "VS" : `${m.leftScore} : ${m.rightScore}`}</strong>
      ${logoImg(logos[m.rightLogo])}<b>${escapeHtml(m.right)}</b><span class="fb-status">${escapeHtml(m.note || m.status)}</span></div>`).join("")).join("")
}

/** 一个联赛的近期赛程：最近打完的和接下来的 */
export async function leagueMatchesHtml(key) {
  const all = await getMatches(key)
  const now = cstTime(Date.now())
  const done = all.filter(m => m.status === "完场")
  const next = all.filter(m => m.status !== "完场" && (m.time >= now || m.leftScore != null || m.status))
  const list = [...done.slice(-10), ...next.slice(0, 12)]
  return list.length ? matchesHtml(list) : `<div class="mk-note">近期没有比赛，可能在休赛期</div>`
}

export async function leagueTableHtml(key) {
  const groups = (await getTable(key)).filter(g => g.rows.length)
  if (!groups.length) return `<div class="mk-note">暂时没有排名，可能在休赛期</div>`
  const rows = groups.flatMap(g => g.rows)
  const logos = await inlineLogos(rows.map(t => t.logo))
  const head = columns(LEAGUES[key])
  const zones = [...new Map(rows.filter(t => t.zone).map(t => [t.zone, t.color]))]
  const table = g => `<table class="fb-table"><tr><th></th><th></th><th>${escapeHtml(g.name || "球队")}</th>${head.map(h => `<th>${h}</th>`).join("")}</tr>
    ${g.rows.map(t => `<tr><td><i style="${t.color ? `background:${escapeHtml(t.color)};color:#fff` : ""}">${escapeHtml(t.rank)}</i></td><td>${logoImg(logos[t.logo])}</td><td>${escapeHtml(t.team)}</td>
      ${t.cells.map((c, i) => `<td>${i === head.length - 1 ? `<b>${escapeHtml(c)}</b>` : escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</table>`
  return `<div class="fb-tables${groups.length > 1 ? " two" : ""}">${groups.map(table).join("")}</div>` +
    (zones.length ? `<div class="fb-zones">${zones.map(([text, color]) => `<span><i style="background:${escapeHtml(color)}"></i>${escapeHtml(text)}</span>`).join("")}</div>` : "")
}

const SPORTS_MAX = 12
const SPORTS_EACH = 5

/** 日报 / 摸鱼日历里的模块：所选赛事今明两天（到后天早上）的比赛，每个赛事最多 SPORTS_EACH 场 */
async function sportsHtml({ leagues }) {
  const keys = Object.keys(LEAGUES).filter(k => (leagues || []).includes(k))
  if (!keys.length) throw new ModuleError("没有选择赛事")
  const results = await Promise.allSettled(keys.map(async k => (await getMatches(k)).map(m => ({ ...m, league: LEAGUES[k].name }))))
  if (results.every(r => r.status === "rejected")) throw results[0].reason
  const from = `${cstToday()} 00:00`
  const to = `${cstToday(2)} 08:00` // 欧美联赛常在凌晨开赛
  const lists = results.map(r => (r.value || []).filter(m => m.time >= from))
  const near = lists.map(l => l.filter(m => m.time <= to))
  // 没打的优先，不够再用今天已经打完的补
  const pick = l => [...l.filter(m => m.status !== "完场"), ...l.filter(m => m.status === "完场").reverse()].slice(0, SPORTS_EACH)
  const list = near.flatMap(pick).slice(0, Math.max(SPORTS_MAX, near.filter(l => l.length).length)).sort((a, b) => a.time.localeCompare(b.time))
  if (list.length) return matchesHtml(list, true)
  const first = lists.flat().sort((a, b) => a.time.localeCompare(b.time))[0]
  return `<div class="mk-note">${first ? `今明两天没有比赛，下一场在 ${dateTitle(first.time.slice(0, 10))}` : "近期没有比赛"}</div>`
}

/* ---------------- 豆瓣一周口碑榜 ---------------- */

const DOUBAN_TOP = 5

/** 今天轮到的榜单：榜单一周才更新一次，选了多个就每天换一个，免得天天一样 */
function doubanToday(lists) {
  const list = Object.keys(DOUBAN_LISTS).filter(k => (lists || []).includes(k))
  const day = Math.floor((Date.now() + 8 * 3600e3) / 86400e3) // 北京时间的第几天
  return list.length ? list[day % list.length] : "movie"
}

export async function doubanHtml(list) {
  return posterGrid((await api.getDoubanWeekly(list)).slice(0, DOUBAN_TOP))
}

export const doubanTitle = list => `豆瓣一周口碑 · ${DOUBAN_LISTS[list].name}`

/* ---------------- 天气 / 空气质量 / 生活指数 ---------------- */

const FORECAST_DAYS = 6

function dayName(date, i) {
  if (i < 2) return ["今天", "明天"][i]
  return `周${"日一二三四五六"[new Date(`${date}T00:00:00`).getDay()]}`
}

async function weatherHtml({ city }) {
  const d = await getWeather(city)
  if (!d) return null
  const { now } = d
  // 同类预警市、区会各发一条，只留一条
  const alerts = [...new Set(d.alerts.map(a => `${a.type}${a.level}预警`))]
  return `<div class="wt-now"><i>${weatherIcon(now.condition)}</i><b>${now.temperature == null || now.temperature === "" ? "—" : `${escapeHtml(now.temperature)}°`}</b>
      <div>${escapeHtml(now.condition)}<br /><span>${escapeHtml([now.wind, now.humidity && `湿度 ${now.humidity}%`].filter(Boolean).join(" · "))}</span></div>
      <div class="wt-alerts">${alerts.map(a => `<em>⚠️ ${escapeHtml(a)}</em>`).join("")}</div></div>
    <div class="wt-days">${d.daily.slice(0, FORECAST_DAYS).map((x, i) => `
      <div><span>${dayName(x.date, i)}</span><i>${weatherIcon(x.condition)}</i><span>${escapeHtml(x.condition)}</span><b>${escapeHtml(x.min)}~${escapeHtml(x.max)}°</b></div>`).join("")}</div>`
}

// 国标 AQI 六级配色
const AQI_COLORS = ["#22a06b", "#c79a00", "#e8811a", "#e0574f", "#8f3f97", "#7e0023"]

async function airHtml({ city }) {
  const d = await getWeather(city)
  if (!d) return null
  const { air } = d
  if (!air) throw new ModuleError(`没有「${city}」的空气质量数据`)
  const color = AQI_COLORS[Math.min(Math.max(Number(air.level) || 1, 1), 6) - 1]
  const cell = (name, value) => `<div><span>${name}</span><b>${escapeHtml(value)}</b></div>`
  return `<div class="air-row"><div class="air-aqi" style="background:${color}"><b>${escapeHtml(air.aqi)}</b>${escapeHtml(air.quality)}</div>
    ${[["PM2.5", air.pm25], ["PM10", air.pm10], ["臭氧", air.o3]].filter(([, v]) => v != null).map(x => cell(...x)).join("")}${air.rank > 0 && air.cityCount > 0 ? cell("全国排名", `${air.rank}/${air.cityCount}`) : ""}</div>`
}

// 从二十来项里挑日常用得上的
const LIFE_KEYS = ["clothes", "umbrella", "cold", "sports", "carwash", "drying", "ultraviolet", "tourism"]

async function lifeHtml({ city }) {
  const d = await getWeather(city)
  if (!d) return null
  const list = LIFE_KEYS.map(k => d.indices.find(x => x.key === k)).filter(Boolean)
  if (!list.length) throw new ModuleError(`没有「${city}」的生活指数`)
  return `<div class="life-grid">${list.map(x => `<div><span>${escapeHtml(x.name)}</span><b>${escapeHtml(x.level)}</b></div>`).join("")}</div>`
}

/* ---------------- 金价 / 汇率 / 油价 ---------------- */

const row = (name, value) => `<div class="mk-row"><span>${escapeHtml(name)}</span><b>${escapeHtml(value)}</b></div>`
const note = text => (text ? `<div class="mk-note">${escapeHtml(text)}</div>` : "")

const GOLD_STORES = ["周大福", "老凤祥", "周生生"]

async function goldHtml() {
  const d = await api.getGoldPrice()
  const metal = name => {
    const m = d.metals.find(x => x.name.startsWith(name))
    return Number(m?.price) > 0 ? m : null
  }
  const cn = metal("黄金价格") || metal("今日金价")
  const intl = metal("伦敦金")
  if (!cn) return null
  const stores = GOLD_STORES.map(b => d.stores.find(s => s.brand === b)).filter(s => Number(s?.price) > 0)
  return row("国内金价", cn.price) + stores.map(s => row(`${s.brand}金饰`, s.price)).join("") +
    note(`单位：元/克${intl ? `；国际金价 ${intl.price} 美元/盎司` : ""}`)
}

async function rateHtml({ currencies }) {
  const wanted = (currencies || []).map(c => String(c).trim().toUpperCase())
  if (!wanted.length) throw new ModuleError("没有选择币种")
  const rates = await api.getExchangeRates()
  if (!rates) return null
  const list = wanted.filter(c => rates[c] > 0)
  if (!list.length) throw new ModuleError(`没有 ${wanted.join("、")} 的汇率`)
  // 接口给的是 1 人民币兑多少外币，换成习惯的「100 外币兑多少人民币」
  return list.map(c => row(CURRENCIES[c] || c, (100 / rates[c]).toFixed(c === "VND" ? 4 : 2))).join("") + note("每 100 外币兑人民币（元）")
}

/** 天气、空气质量、生活指数、油价用的城市 */
const DEFAULT_CITY = "上海"
const cityOf = city => String(city || "").trim() || DEFAULT_CITY
/** 「#天气」不写城市时用的，和日报一样 */
export const localCity = () => cityOf(cfg("local").city)
/** 某张图的模块设置；城市留空时按默认 */
export const settingsFor = app => {
  const s = blockSettings(app)
  return { ...s, city: cityOf(s.city) }
}

async function oilHtml({ city }) {
  if (!findRegion(city)) throw new ModuleError(`没有「${city}」的油价，要填省、市或县名`)
  const d = await getFuelPrice(city)
  const items = d.items.filter(it => Number(it.price) > 0)
  if (!items.length) return null
  const tip = d.trend?.description || d.note
  return items.map(it => row(it.name, Number(it.price).toFixed(2))).join("") + note(["元/升", tip].filter(Boolean).join("；"))
}

/**
 * 模块名 → { label, title(s), html(s) }，s 是这张图的模块设置，顺序就是出图顺序。label 用于面板和日志，title 是图上的标题；
 * icon 是 resources/common/icon/ 里的网站图标，没有对应网站的用 emoji 写在 title 里；
 * slot 是在日报里的位置：top 在新番前面，media 紧跟新番，market 的几个并成一排，不写就排在资讯后面。
 */
export const BLOCKS = {
  calendar: { label: "万年历", title: () => "📆 万年历", html: ({ style }) => calendarHtml(new Date(), style), slot: "top" },
  weather:  { label: "天气与预报", title: ({ city }) => `🌤️ ${city}天气`, html: weatherHtml, slot: "top" },
  air:      { label: "空气质量", title: ({ city }) => `😷 ${city}空气质量`, html: airHtml, slot: "top" },
  life:     { label: "生活指数", title: ({ city }) => `🧭 ${city}生活指数`, html: lifeHtml, slot: "top" },
  drama:    { label: "今日热剧", title: () => "📺 今日热剧更新", html: () => todayShowsHtml("drama"), slot: "media" },
  variety:  { label: "今日综艺", title: () => "🎤 今日综艺更新", html: () => todayShowsHtml("variety"), slot: "media" },
  douban:   { label: "豆瓣一周口碑榜", title: s => doubanTitle(doubanToday(s.douban)), html: s => doubanHtml(doubanToday(s.douban)), icon: "douban", slot: "media" },
  sports:   { label: "赛事赛程", title: () => "🏟️ 赛事赛程", html: sportsHtml },
  history:  { label: "历史上的今天", title: () => "📜 历史上的今天", html: historyHtml },
  epic:     { label: "Epic 免费游戏", title: () => "Epic 免费游戏", html: epicHtml, icon: "epic" },
  gold:     { label: "今日金价", title: () => "🪙 今日金价", html: goldHtml, slot: "market" },
  rate:     { label: "今日汇率", title: () => "💱 今日汇率", html: rateHtml, slot: "market" },
  oil:      { label: "今日油价", title: ({ city }) => `⛽ ${city}油价`, html: oilHtml, slot: "market" },
}
