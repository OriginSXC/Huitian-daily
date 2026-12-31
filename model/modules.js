import { createHash } from "node:crypto"
import Config from "../config/config.js"
import { BLOCKS } from "./blocks.js"

/**
 * 日报 / 摸鱼日历里可选的模块，对应配置 report.modules / moyu.modules；默认开哪些写在 config/default.yaml。
 * 两边都能放的在 blocks.js 里定义，加一个只需在那里登记；只属于一张图的在下面列出并写进对应模板。
 */
const SHARED = Object.entries(BLOCKS).map(([k, b]) => [k, b.label])
export const MODULES = {
  report: [
    ["holiday", "摸鱼日历"], ["hot", "热搜"], ["anime", "今日新番"], ["six", "60S读世界"], ["news", "资讯"],
    ...SHARED, ["quote", "今日一言"],
  ],
  moyu: [
    ["tip", "摸鱼提醒"], ...SHARED, ["timeline", "摸鱼时间轴"],
    ["salary", "发工资倒计时"], ["festival", "节日倒计时"], ["quote", "今日一言"],
  ],
}

/** 日报「资讯」模块可选的来源，对应配置 news.sources，可多选 */
export const NEWS_SOURCES = [
  ["ithome", "IT资讯（IT之家）"], ["ai", "AI资讯"], ["sports", "体育新闻"], ["football", "足球新闻"], ["basketball", "篮球新闻"],
  ["hackernews", "Hacker News（英文）"], ["rss", "自定义 RSS"],
]

/** 「今日一言」模块可选的内容，对应配置 quote.sources；多选时每次出图随机挑一种 */
export const QUOTE_SOURCES = [
  ["hitokoto", "一言"], ["duanzi", "段子"], ["luck", "运势"], ["kfc", "KFC 疯狂星期四"], ["answer", "答案之书"], ["fabing", "发病文学"],
]

/** 整理成固定顺序的模块名列表；英文名和中文名都认，认不出的忽略 */
export function normalizeModules(app, list) {
  const wanted = new Set((Array.isArray(list) ? list : []).map(v => String(v).trim()))
  return MODULES[app].filter(([k, label]) => wanted.has(k) || wanted.has(label)).map(([k]) => k)
}

const warned = new Set()

/** 当前开启的模块；一个都没选（或全写错）时用默认的，不出空图 */
export function enabledModules(app) {
  const raw = Config.get(app).modules
  const list = normalizeModules(app, raw)
  const known = new Set(MODULES[app].flat())
  for (const name of Array.isArray(raw) ? raw : []) {
    const id = `${app}.modules: ${name}`
    if (known.has(String(name).trim()) || warned.has(id)) continue
    warned.add(id)
    logger.warn(`[Huitian-daily] 不认识的模块，已忽略 ${id}`)
  }
  return new Set(list.length ? list : normalizeModules(app, Config.defaults()[app]?.modules))
}

/** 写进缓存文件名的标记：模块组合和内容来源变了就不命中旧图，当天就能看到新的 */
/** 摸鱼日历单独的模块设置（moyu.content 的键）→ 日报用的那一份。没单独设过的跟日报一样 */
export const SHARED_SETTINGS = { quote: "quote.sources", douban: "douban.lists", leagues: "sports.leagues", city: "local.city", currencies: "market.currencies" }

/** 某张图的模块设置：{ quote, douban, leagues, city, currencies }；app 为 report / moyu */
export function blockSettings(app = "report") {
  const own = app === "moyu" ? Config.get("moyu").content || {} : {}
  return Object.fromEntries(Object.entries(SHARED_SETTINGS).map(([k, path]) => {
    const [section, field] = path.split(".")
    const v = own[k]
    return [k, v == null || v === "" || (Array.isArray(v) && !v.length) ? Config.get(section)[field] : v]
  }))
}

export function contentTag(mods, s = blockSettings()) {
  const parts = [
    [...mods],
    mods.has("news") && Config.get("news"),
    mods.has("hot") && Config.get("hot"),
    mods.has("quote") && s.quote,
    ["weather", "air", "life", "oil"].some(k => mods.has(k)) && s.city,
    mods.has("rate") && s.currencies,
    mods.has("douban") && s.douban,
    mods.has("sports") && s.leagues,
    mods.has("variety") && Config.get("variety").regions,
    ["drama", "variety", "douban", "epic"].some(k => mods.has(k)) && Config.get("render").cover_width,
  ]
  return `_${createHash("md5").update(JSON.stringify(parts)).digest("hex").slice(0, 8)}`
}
