import fs from "node:fs"
import fetch from "node-fetch"
import { api, hitokotoText } from "./api.js"
import { render, cachePath, coverWidth } from "./render.js"
import { get as cfg } from "./config.js"
import { upcomingFestivals } from "./festival.js"
import { getDayPlan, getMoyuCalendar } from "./holiday.js"
import { moyuCopy, currentMoyuStyle, normalizeMoyuStyle, MOYU_STYLES } from "./moyuText.js"
import { getFuelPrice } from "./fuel.js"
import { calendarHtml } from "./calendar.js"
import { createLoader } from "./loader.js"
import { selectAnime } from "./anime.js"
import { getShowWeek } from "./shows.js"
import { getWeekMovies } from "./movies.js"
import { cstToday } from "./time.js"
import { NEWS_SOURCES, enabledModules, contentTag } from "./modules.js"
import {
  BLOCKS, coverUrls, doubanHtml, doubanTitle, getHistoryData, leagueMatchesHtml, leagueTableHtml, localCity, posterGrid, settingsFor, SHOW_MAX,
} from "./blocks.js"
import {
  WeekDay, MoyuData, getZodiac, numToCn,
  MAIN_CHINA_CITIES, DOUBAN_LISTS, LEAGUES,
} from "./constants.js"

const FAIL = {
  hitokoto: "如果不能忠于自己的心，胜负又有什么价值呢？ ---【塔希里亚故事集】",
  fest:     [["获取节日信息失败 QAQ", 0]],
  hot:      [["获取热搜失败 QAQ", null]],
  six:      ["获取60秒读世界失败 QAQ"],
  news:     ["获取资讯失败 QAQ"],
}

const FAIL_QUOTE = { title: "今日一言", text: `"${FAIL.hitokoto}"` }

function fmtDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function safe(promise) {
  return promise.then(v => ({ ok: true, v })).catch(e => ({ ok: false, e }))
}

/**
 * 把 tuple 列表里某一列的外链图并行预抓成 data URI（失败→空串），
 * 让模板只加载本地资源，规避 Chromium 冷启动穿代理实时拉图导致的 networkidle 超时。
 * @param list  形如 [[name, url], ...]；非数组原样返回
 * @param idx   url 所在下标
 */
async function inlineTupleImages(list, idx) {
  if (!Array.isArray(list)) return list
  return Promise.all(list.map(async t => {
    if (!Array.isArray(t)) return t
    const copy = [...t]
    copy[idx] = await api.fetchImageDataURI(copy[idx])
    return copy
  }))
}

/** 并发拉取已开启的共用模块（见 blocks.js），返回 [{ title, html, error, slot }]；html 为 null 时 error 是占位文案 */
async function loadBlocks(mods, load, settings) {
  const list = await Promise.all(Object.entries(BLOCKS).filter(([k]) => mods.has(k)).map(async ([, b]) => {
    const { value, reason, hidden } = await load(b.label, () => b.html(settings), undefined, settings)
    return { ...b, title: b.title(settings), html: value, error: reason || "获取失败 QAQ", hidden }
  }))
  return list.filter(b => !b.hidden)
}

/** 「资讯」模块：每个来源一块，来源选得多时每块少放几条；某个来源不可用时用 IT 之家顶上 */
async function loadNews(load) {
  const chosen = NEWS_SOURCES.map(([k]) => k).filter(k => (cfg("news").sources || []).includes(k))
  const list = chosen.length ? chosen : ["ithome"]
  const fallback = list.includes("ithome") ? undefined : () => api.getItNews()
  const max = [11, 8, 6][Math.min(list.length, 3) - 1]
  const news = await Promise.all(list.map(async k => {
    const { value } = await load(`资讯 ${k}`, () => api.getNews(k), fallback)
    return value ? { ...value, items: value.items.slice(0, max) } : { title: "资讯", items: FAIL.news }
  }))
  return news.filter((n, i) => n.title === "资讯" || news.findIndex(x => x.title === n.title) === i) // 几个来源都用 IT 之家顶上时只留一块
}

/** 「今日一言」模块：选的内容拿不到时用一言，再不行用内置的一句 */
const loadQuote = (load, sources) => load("今日一言", () => api.getQuote(sources), () => api.getHitokotoQuote(), sources).then(r => r.value || FAIL_QUOTE)

/* ---------------- 单功能图 ---------------- */

export async function getHitokotoText() {
  try {
    const j = await api.getHitokoto()
    return hitokotoText(j) || FAIL.hitokoto
  } catch (e) {
    logger.warn(`[Huitian-daily] getHitokoto: ${e.message}`)
    return FAIL.hitokoto
  }
}

/** 60s-static-host 按日期命名的静态图镜像，不依赖 API（API 被 CF 拦截时兜底） */
function static60sUrls(date) {
  const f = `static/images/${date}.png`
  return [
    `https://raw.githubusercontent.com/vikiboss/60s-static-host/main/${f}`,
    `https://60s-static.viki.moe/images/${date}.png`,
    `https://cdn.jsdmirror.com/gh/vikiboss/60s-static-host@main/${f}`,
    `https://cdn.jsdelivr.net/gh/vikiboss/60s-static-host@main/${f}`,
  ]
}

async function firstAliveUrl(urls, timeout = 5000) {
  for (const u of urls) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeout)
    try {
      const res = await fetch(u, { method: "HEAD", signal: ctl.signal })
      if (res.ok) return u
      logger.warn(`[Huitian-daily] 60s 静态图镜像不可用 (${res.status}): ${u}`)
    } catch (e) {
      logger.warn(`[Huitian-daily] 60s 静态图镜像失败: ${u} - ${e.message}`)
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

export async function get60sImage() {
  let date = ""
  try {
    const j = await api.get60s()
    if (j.image) return segment.image(j.image)
    date = j.date || ""
  } catch (e) {
    logger.warn(`[Huitian-daily] 60s API 失败，改用静态图镜像: ${e.message}`)
  }
  if (!date) date = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) // CST 今天
  const url = await firstAliveUrl(static60sUrls(date))
  if (!url) throw new Error(`60s API 与静态图镜像均不可用 (${date})`)
  return segment.image(url)
}

const MOYU_BUDGET = 20_000

/** 提醒旁边的配图：轮到联网的摸鱼图而又取不到时，用自带的顶上 */
const moyuSideImg = async copy => (copy.imgOnline && (await api.fetchImageDataURI(MoyuData.randomFishImg()))) || copy.img

export async function getMoyuImage({ style: wanted } = {}) {
  const now = new Date()
  const style = normalizeMoyuStyle(wanted ?? currentMoyuStyle())
  const mods = enabledModules("moyu")
  const settings = settingsFor("moyu")
  const file = cachePath("moyu", now, `_${style}${contentTag(mods, settings)}`)
  if (fs.existsSync(file)) return segment.image(fs.readFileSync(file))

  // 这里没拉到就少一块照常出图，不值得让人久等：最多重试一次，单块最多等 MOYU_BUDGET
  const { fetch_retry: retry = 2, fetch_retry_delay_ms: delay = 3000 } = cfg("report")
  const loader = createLoader({ retry: Math.min(retry, 1), delay, budget: MOYU_BUDGET })
  const fishIndex = Math.floor(Math.random() * 100) + 1
  const copy = moyuCopy(await getDayPlan(now), now, style)
  // 外链图预抓内联，规避 Chromium 冷启动穿代理拉图导致的 networkidle 超时
  const [topGifUrl, fishImgUrl, blocks, quote] = await Promise.all([
    api.fetchImageDataURI(MoyuData.topGifUrl),
    mods.has("tip") ? moyuSideImg(copy) : "",
    loadBlocks(mods, loader.load, settings),
    mods.has("quote") ? loadQuote(loader.load, settings.quote) : null,
  ])
  const ready = blocks.filter(b => b.html)
  const ctx = {
    top_gif_url: topGifUrl,
    year_month_text: `${now.getFullYear()}年${now.getMonth() + 1}月`,
    week_text: `星期${WeekDay.nameCn(jsWeekday(now))}`,
    day_num: now.getDate(),
    copy,
    greeting_text: `${MoyuData.greeting(now.getHours())}，摸鱼人！${copy.greeting}`,
    fish_index: fishIndex,
    fish_level_text: MoyuData.moyuLevel(fishIndex),
    zodiac: getZodiac(now.getMonth() + 1, now.getDate()),
    fish_img_url: fishImgUrl,
    salary_lines: MoyuData.salaryLines(now),
    festivals: mods.has("festival") ? upcomingFestivals(now) : [],
    show: Object.fromEntries([...mods].map(k => [k, true])),
    blocks: ready.filter(b => b.slot !== "market"),
    market: ready.filter(b => b.slot === "market"),
    quote,
  }
  return render("moyu", ctx, {
    cacheFile: loader.complete() ? file : undefined, // 不完整就不缓存，下次再试
    pageGotoParams: { waitUntil: "networkidle2", timeout: 30000 },
  })
}

/** 摸鱼日历配图菜单：列出各画风、示例图和切换方式 */
export async function getMoyuMenuImage() {
  const current = currentMoyuStyle()
  const styles = MOYU_STYLES.map((s, i) => ({
    ...s,
    no: i + 1,
    active: s.key === current,
    samples: s.samples.map(p => `../moyu/${p}.svg`),
  }))
  return render("moyu-menu", {
    styles,
    current_label: styles.find(s => s.active)?.label || "",
  })
}

/** 万年历：date 所在月份的月历，并高亮这一天、给出当天宜忌 */
export async function getCalendarImage(date = new Date()) {
  return render("cards", { cards: [{ title: BLOCKS.calendar.title(), html: await calendarHtml(date) }] })
}

/** 豆瓣一周口碑榜：五个榜合成一张图；拉不到的榜略过，全拉不到时抛错 */
export async function getDoubanImage() {
  const file = cachePath("douban", new Date(), `_c${coverWidth()}`)
  if (fs.existsSync(file)) return segment.image(fs.readFileSync(file))
  const results = await Promise.all(Object.keys(DOUBAN_LISTS).map(async k => {
    const r = await safe(doubanHtml(k))
    return { ...r, icon: BLOCKS.douban.icon, title: doubanTitle(k), html: r.v }
  }))
  const cards = results.filter(r => r.html)
  if (!cards.length) throw results[0].e || new Error("豆瓣接口返回空")
  return render("cards", { cards }, { cacheFile: cards.length === results.length ? file : undefined })
}

/** 从 from 起的 7 天里，星期 idx（周一 = 0）是几月几日 */
function dateOf(idx, from) {
  const start = new Date(`${from}T00:00:00Z`)
  const d = new Date(start.getTime() + ((idx - ((start.getUTCDay() + 6) % 7) + 7) % 7) * 86400e3)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`
}

/** 一周热剧 / 综艺更新表，版式和番剧周表相同；kind 为 drama / variety */
export async function getWeekShows(kind) {
  return renderShows(kind, "week")
}

/** 今天更新的热剧 / 综艺；今天没有更新时返回 null */
export async function getTodayShows(kind) {
  return renderShows(kind, "today")
}

async function renderShows(kind, mode) {
  const { week, note, from } = await getShowWeek(kind)
  const todayIdx = jsWeekday(new Date())
  const idxs = mode === "today" ? [todayIdx] : week.map((_, i) => i)
  if (idxs.every(i => !week[i].length)) return null
  const days = await finishDays(idxs.map(i => ({
    ...emptyDay(i, todayIdx),
    date: kind === "drama" || from === cstToday() ? dateOf(i, from) : "", // 旧的综艺周表只看周几，不写日期
    items: week[i].map(x => ({ name: x.name, image: x.covers.flatMap(coverUrls), score: x.score, unrated: x.unrated, platforms: x.platforms?.join(" / "), when: x.when })),
  })))
  const name = kind === "drama" ? "热剧" : "综艺"
  return render("bangumi", {
    mode,
    title: mode === "today" ? `今日${name}更新` : `一周${name}更新表`,
    emptyText: "（这天没有更新）",
    saying: await getHitokotoText(),
    today: fmtDate(),
    days,
    note,
  })
}

/** 本周电影：本周上映、下周上映、正在热映，版式同番剧周表 */
export async function getWeekMovieImage() {
  const { now, next, hot, monday, source, stale } = await getWeekMovies()
  const md = ymd => `${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8))}日`
  const span = n => [n, n + 6].map(i => md(new Date(new Date(`${monday}T00:00:00Z`).getTime() + i * 86400e3).toISOString().slice(0, 10))).join(" ~ ")
  const today = cstToday()
  const shape = list => list.map(x => ({
    name: x.title, image: [x.cover].flatMap(coverUrls), genre: x.genre, wish: x.date >= monday && x.wish >= 100 ? `${x.wish >= 1e4 ? `${(x.wish / 1e4).toFixed(1)}万` : x.wish}人想看` : "",
    score: x.rating > 0 ? Number(x.rating).toFixed(1) : null, unrated: !!x.id && x.date <= today, // 猫眼的没有编号，也不知道有没有评分
    when: x.date ? `${md(x.date)} 周${WeekDay.nameCn((new Date(`${x.date}T00:00:00Z`).getUTCDay() + 6) % 7)}` : "",
  }))
  const cards = [
    { label: "本周上映", date: span(0), color: WeekDay.color(5), isToday: false, items: shape(now) },
    { label: "下周上映", date: span(7), color: WeekDay.color(1), isToday: false, items: shape(next) },
    { label: "正在热映", date: "", color: WeekDay.color(0), isToday: false, items: shape(hot) },
  ].filter(c => c.items.length)
  if (!cards.length) throw new Error("这两周没有电影")
  return render("bangumi", {
    mode: "week", title: "本周电影", emptyText: "", saying: await getHitokotoText(), today: fmtDate(),
    days: await finishDays(cards), note: [`数据：${source}`, stale].filter(Boolean).join(" · "),
  })
}

/** 赛事图；parts 为 matches 赛程 / table 排名。拉不到的一块略过，都拉不到时抛错 */
export async function getLeagueImage(league, parts) {
  const { name, icon = "⚽", table } = LEAGUES[league]
  const make = { matches: ["近期赛程", leagueMatchesHtml], table: [table ? "排名" : "积分榜", leagueTableHtml] }
  const results = await Promise.all(parts.map(async p => {
    const r = await safe(make[p][1](league))
    return { ...r, title: `${icon} ${name}${make[p][0]}`, html: r.v }
  }))
  const cards = results.filter(r => r.html)
  if (!cards.length) throw results[0].e || new Error("没有数据")
  return render("cards", { cards })
}

/** 城市天气：天气与预报、空气质量、生活指数合成一张图；查不到的项目略过，一项都没有时抛错 */
export async function getWeatherImage(city = localCity()) {
  const results = await Promise.all(["weather", "air", "life"].map(async k => {
    const r = await safe(BLOCKS[k].html({ city }))
    return { ...r, title: BLOCKS[k].title({ city }), html: r.v }
  }))
  const cards = results.filter(r => r.html)
  if (!cards.length) throw results[0].e || new Error("天气接口返回空")
  return render("cards", { cards })
}

export async function getHistoryImage() {
  const today = new Date()
  const file = cachePath("history", today)
  const data = await getHistoryData()
  const ctx = {
    month: String(data.month).padStart(2, "0"),
    day: String(data.day).padStart(2, "0"),
    weekday_cn: WeekDay.nameCn(jsWeekday(today)),
    items: data.items,
  }
  return render("history", ctx, { cacheFile: file })
}

export async function getEpicImage() {
  const today = new Date()
  const file = cachePath("epic", today, `_c${coverWidth()}`)
  const games = await api.getEpicFree()
  if (!games.length) throw new Error("epic API 返回空")
  const covers = await Promise.all(games.map(g => api.fetchImageDataURI(coverUrls(g.cover))))
  const ctx = {
    games: games.map((g, i) => ({
      ...g,
      cover: covers[i],
      _desc_lines: (g.description || "").split(/\r?\n/).slice(0, 6),
    })),
    today: fmtDate(today),
  }
  return render("epic", ctx, { cacheFile: file })
}

export async function getOilImage(region) {
  const list = region ? [region] : MAIN_CHINA_CITIES
  const results = await Promise.all(list.map(c => safe(getFuelPrice(c))))
  // 东方财富只有省级价格，深圳会和广东重复，按地区去重
  const seen = new Set()
  const ok = results.filter(r => r.ok && r.v).map(r => r.v)
    .filter(d => !seen.has(d.region) && seen.add(d.region))
  if (!ok.length) {
    logger.warn(`[Huitian-daily] 油价全部获取失败: ${results[0]?.e?.message}`)
    return "获取油价信息失败 QAQ"
  }

  const main = ok.find(d => d.trend) || ok[0]
  const { trend } = main
  let tip = main.note || "暂无趋势数据"
  if (trend) {
    tip = trend.description
    tip += trend.direction === "上调"
      ? "，大家相互转告油价又涨了。"
      : "，大家赶紧加满油。"
  }

  const columnsSet = new Set()
  const rows = ok.map(d => {
    const row = { 地区: d.region }
    for (const item of d.items || []) {
      row[item.name] = Number(item.price) > 0 ? Number(item.price).toFixed(2) : ""
      columnsSet.add(item.name)
    }
    return row
  })
  const columns = ["地区", ...Array.from(columnsSet)]
  return render("oil", { columns, rows, tip, updated: main.updated || "" })
}

/* ---------------- 番剧 ---------------- */

function jsWeekday(d) { /* Mon=0 .. Sun=6, 对齐 Python */
  const w = d.getDay()
  return w === 0 ? 6 : w - 1
}

/**
 * 番剧封面的候选地址，按优先级排列；抓图时依次尝试，高清档失败就退回小图。
 * bgm 的 large 是原图（可达数千像素、数 MB），所以走它的缩放接口 /r/<宽度>/ 取合适的一档。
 */
function chooseAnimeImage(it) {
  const im = it.images
  if (!im) return ""
  const width = coverWidth()
  const small = im.common || im.medium || im.small || im.grid || ""
  if (width <= 150 || !im.large) return small || im.large || ""
  const isBgm = /^https?:\/\/lain\.bgm\.tv\/pic\//.test(im.large)
  const big = isBgm ? im.large.replace(/^https?:\/\/lain\.bgm\.tv\/pic\//, `https://lain.bgm.tv/r/${width}/pic/`) : im.large
  return [...new Set([big, small])].filter(Boolean)
}

const animeName = it => (it.name_cn || it.name || "").replaceAll("&amp;", "&") // 番组计划给的是转义过的

/** @param platformOf  取平台文字的函数，见 selectAnime */
function shapeAnimeItem(it, platformOf) {
  return {
    name: animeName(it),
    image: chooseAnimeImage(it),
    score: it.rating?.score ? Number(it.rating.score).toFixed(1) : null,
    total: it.rating?.total ?? null,
    doing: it.collection?.doing ?? null,
    airDate: it.when ? "" : it.air_date || "",
    when: it.when || "",
    platforms: platformOf(it),
  }
}

function shapeWeekday(items, idx, todayIdx, platformOf) {
  return {
    weekdayCn: WeekDay.nameCn(idx),
    color: WeekDay.color(idx),
    isToday: idx === todayIdx,
    items: items.map(it => shapeAnimeItem(it, platformOf)),
  }
}

// 同一天里别的卡片有、这张没有的项，写上占位
const BLANK = { genre: "暂无类型", platforms: "平台未知" }

/** 让同一天的卡片每一项都落在同一高度 */
function alignRows(items) {
  const has = k => items.some(x => x[k])
  const blank = Object.entries(BLANK).filter(([k]) => has(k))
  const rated = has("score") || has("unrated"), timed = has("when") || has("airDate")
  return items.map(x => ({
    ...x,
    ...Object.fromEntries(blank.map(([k, text]) => [k, x[k] || text])),
    unrated: rated && !x.score,
    when: x.when || (timed && !x.airDate ? "集数未知" : ""),
  }))
}

/** 补齐每张卡片的各项，并把封面外链图并行预抓内联（失败→空串） */
async function finishDays(days) {
  for (const d of days) d.items = alignRows(d.items)
  await Promise.all(
    days.flatMap(d => d.items).map(async it => {
      it.image = await api.fetchImageDataURI(it.image)
    })
  )
  return days
}

/** 造一个没有条目的占位日卡，让番剧源全挂时推送仍能出图（对齐日报“降级不判死”） */
function emptyDay(idx, todayIdx) {
  return { weekdayCn: WeekDay.nameCn(idx), color: WeekDay.color(idx), isToday: idx === todayIdx, items: [] }
}

/** 图上注明的来源；走 AniList 时另外说明 */
function sourceNote(source) {
  if (source === "anilist") return "数据来自 AniList 兜底（bgm.tv 暂不可用，日番为日文原名、无在看人数）"
  return source === "bgm" ? "资料：番组计划 · 国漫排期：TVmaze · 平台：bangumi-data" : ""
}

export async function getTodayBangumi() {
  const todayIdx = jsWeekday(new Date())
  const { schedule, source } = await api.getAnimeSchedule()
  const dataFail = !schedule?.[todayIdx]
  const [saying, picked] = await Promise.all([getHitokotoText(), dataFail ? null : selectAnime(schedule, source)])
  const days = dataFail
    ? [emptyDay(todayIdx, todayIdx)]
    : await finishDays([shapeWeekday(picked.week[todayIdx], todayIdx, todayIdx, picked.platformOf)])
  return render("bangumi", {
    mode: "today",
    saying,
    today: fmtDate(),
    days,
    dataFail,
    note: sourceNote(source),
  })
}

export async function getWeekBangumi() {
  const todayIdx = jsWeekday(new Date())
  const { schedule, source } = await api.getAnimeSchedule()
  const dataFail = !schedule
  const picked = dataFail ? null : await selectAnime(schedule, source)
  const days = dataFail
    ? Array.from({ length: 7 }, (_, i) => emptyDay(i, todayIdx))
    : await finishDays(picked.week.map((items, i) => shapeWeekday(items, i, todayIdx, picked.platformOf)))
  const saying = await getHitokotoText()
  return render("bangumi", {
    mode: "week",
    saying,
    today: fmtDate(),
    days,
    dataFail,
    note: sourceNote(source),
  })
}

/* ---------------- 主日报 ---------------- */

export async function getReportImage({ useCache = true, status } = {}) {
  const now = new Date()
  const mods = enabledModules("report")
  const settings = settingsFor("report")
  const file = cachePath("huitian_daily", now, `_c${coverWidth()}${contentTag(mods, settings)}`)

  // 命中当天完整缓存（只有全部模块成功才会写盘）直接返回，省去重复拉取
  if (useCache && fs.existsSync(file)) {
    if (status) status.missing = []
    return segment.image(fs.readFileSync(file))
  }

  // 兜底重试参数：拉不到/拉空时对单模块重试
  const rc = cfg("report")
  const loader = createLoader({ retry: rc.fetch_retry ?? 2, delay: rc.fetch_retry_delay_ms ?? 3000 })

  // 摸鱼日历本地计算（60s v3 已不提供该接口）
  let currentHoliday = ""
  let nextHoliday = []
  let dataFestival = null
  let monthCn = `${numToCn(now.getMonth() + 1)}月`
  let dayCn   = `${numToCn(now.getDate())}日`

  const { value: moyuD } = await loader.load("摸鱼日历", () => getMoyuCalendar(now))

  if (moyuD) {
    const d = moyuD
    if (d.lunar) {
      monthCn = d.lunar.monthCN
      dayCn   = d.lunar.dayCN
    }
    if (d.currentHoliday) {
      currentHoliday = `【${d.currentHoliday.name}】假期进行中`
    } else if (d.isWorkday) {
      currentHoliday = d.isWeekend
        ? "悲报: 今天周末要调休上班，但也要坚持摸鱼"
        : "工作日：低调摸鱼，注意老板"
    } else {
      currentHoliday = "太好了！今天是周末，可以愉快摸鱼！"
    }
    dataFestival = [
      ["周末", d.toWeekEnd],
      ["周五", d.toFriday],
    ]
    // 新一年放假安排未公布时 nextHoliday 为 null，此时用本地农历推算兜底，都没有就不显示
    if (d.nextHoliday) {
      dataFestival.push([d.nextHoliday.name.split("、")[0], d.nextHoliday.until]) // 连放时名字形如"中秋节、国庆节"
      nextHoliday = [
        `下个带薪摸鱼日【${d.nextHoliday.name}】`,
        `开始时间：${d.nextHoliday.date}`,
        `可摸时长：${d.nextHoliday.duration}天`,
        `是否调休：${
          d.nextHoliday.workdays.length ? `${d.nextHoliday.workdays.join("、")} 上班` : "无需调休，爽"
        }`,
      ]
    } else {
      const fest = upcomingFestivals(now)[0]
      if (fest) {
        dataFestival.push([fest.name, fest.days])
        nextHoliday = [
          `下个带薪摸鱼日【${fest.name}】`,
          `开始时间：${fmtDate(fest.date)}`,
          "放假安排：官方暂未公布",
        ]
      }
    }
  }

  // 各模块并发拉取，单模块失败/拉空自动重试（兜底核心）；没开的模块不拉
  const load = async (key, label, fn, fallback) => (mods.has(key) ? (await loader.load(label, fn, fallback)).value : null)
  const [quote, hot, sixShaped, news, animeHtml, blocks] = await Promise.all([
    mods.has("quote") ? loadQuote(loader.load, settings.quote) : null,
    load("hot", "热搜", () => api.getHot(), () => api.getHot("bili")), // 选的来源不可用时退回 B 站
    load("six", "60秒读世界", async () => {
      const { news } = await api.get60s()
      return news.length ? news.slice(0, 11) : null
    }),
    mods.has("news") ? loadNews(loader.load) : [],
    load("anime", "动漫资讯", async () => {
      const { schedule, source } = await api.getAnimeSchedule()  // bgm 官方 → AniList 兜底
      if (!Array.isArray(schedule)) return null
      const items = (await selectAnime(schedule, source)).week[jsWeekday(now)]
      if (!items?.length) return null
      return posterGrid(items.slice(0, SHOW_MAX).map(d => ({ title: animeName(d), rating: d.rating?.score, cover: chooseAnimeImage(d), when: "" })))
    }),
    loadBlocks(mods, loader.load, settings),
  ])

  // 检测缺失模块，供推送层决定是否整体重生成
  if (status) status.missing = loader.missing

  // 外链图（B站图标）预抓内联，避免渲染时穿代理实时加载拖垮页面
  const hotItems = hot && await inlineTupleImages(hot.items, 1)

  const ctx = {
    show: Object.fromEntries([...mods].map(k => [k, true])),
    top: blocks.filter(b => b.slot === "top"),
    media: blocks.filter(b => b.slot === "media"),
    blocks: blocks.filter(b => !b.slot),
    market: blocks.filter(b => b.slot === "market"),
    data: {
      current_holiday: currentHoliday,
      next_holiday: nextHoliday,
      data_festival: dataFestival || FAIL.fest,
      quote,
      hot:          hot || { source: "", title: "热搜" },
      data_hot:     hotItems || FAIL.hot,
      data_six:     sixShaped    || FAIL.six,
      anime_html:   animeHtml,
      news_list:    news,
      week: WeekDay.nameCn(jsWeekday(now)),
      date: fmtDate(now),
      zh_date: `${monthCn}${dayCn}`,
      full_show: true,
    },
  }

  return render("huitian_daily", ctx, {
    cacheFile: useCache && loader.complete() ? file : undefined,
    pageGotoParams: { waitUntil: "networkidle2", timeout: 30000 },
  })
}
