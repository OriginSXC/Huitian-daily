import { DOUBAN_LISTS, HOT_SHOWS, HOT_SOURCES, OtherApi } from "./constants.js"
import { get as cfg } from "./config.js"
import { ModuleError } from "./errors.js"
import { fetchImageDataURI, getJson, getText, UA } from "./http.js"
import { sixGet } from "./six.js"
import { aiNews, doubanCollection, epicOfficial, firstOf, goldSina, goldSite, hackerNews, historyBaike, hotDirect, quoteFile, sinaSports, sixtyStatic, zhibo8 } from "./sources.js"
import { VERSION } from "./version.js"

// bgm.tv 要求非浏览器客户端用「应用名/版本 (项目主页)」标识 UA，并会封禁浏览器/请求库默认 UA。
// https://github.com/bangumi/api 见 README 的 User-Agent 约定。
const BGM_UA = `OriginSXC/Huitian-daily/${VERSION} (https://github.com/OriginSXC/Huitian-daily)`

const NEWS_MAX = 11
const HOT_MAX = 10
const QUOTE_MAX = 160
// 60s 的趣味文案；v3 统一是 text，后面的字段是 v2 的
const QUOTES = {
  duanzi: { title: "今日段子", path: "duanzi", pick: d => d?.text ?? d?.duanzi },
  luck:   { title: "今日运势", path: "luck", pick: d => d?.text ?? (d?.luck_desc && `${d.luck_desc}: ${d.luck_tip}`) },
  kfc:    { title: "疯狂星期四", path: "kfc", pick: d => d?.text ?? d?.kfc },
  answer: { title: "答案之书", path: "answer", pick: d => d?.answer },
  fabing: { title: "发病文学", path: "fabing", pick: d => d?.text ?? d?.saying },
}

// AniList 兜底用：airingAt 是绝对秒级时间戳，统一按 CST(UTC+8) 折算“放送在星期几/哪天”
const CST_OFFSET = 8 * 3600
function cstParts(sec) {
  const d = new Date((sec + CST_OFFSET) * 1000)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay() }
}
function weekdayMon0(sec) { const w = cstParts(sec).w; return w === 0 ? 6 : w - 1 } // 周一=0..周日=6
function ymdFromSec(sec) { const p = cstParts(sec); return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}` }

const newsTitles = list => (Array.isArray(list) ? list : []).map(n => n?.title?.trim()).filter(Boolean)

/** 一言接口的返回 → 「句子 ---作者【出处】」 */
export function hitokotoText(j) {
  if (!j?.hitokoto) return null
  const from = `${j.from_who || ""}${j.from ? `【${j.from}】` : ""}`
  return from ? `${j.hitokoto} ---${from}` : j.hitokoto
}

export const api = {
  fetchImageDataURI,
  /** 60s 读世界：{ date, image, news: string[] } */
  async get60s() {
    const d = await firstOf("60秒读世界", [["60s", () => sixGet("60s", "60s")], ["静态镜像", sixtyStatic]])
    // v3 的新闻条目可能带链接（{ title, url }），统一成纯文本
    return { ...d, news: (d?.news || []).map(n => (typeof n === "string" ? n : n?.title)).filter(Boolean) }
  },
  /** Epic 免费游戏 */
  async getEpicFree() {
    const list = await firstOf("Epic", [["60s", () => sixGet("epic", "epic")], ["Epic 官方接口", epicOfficial]])
    const now = Date.now()
    return (Array.isArray(list) ? list : []).map(g => {
      const startAt = g.freeStartAt ?? g.free_start_at
      const endAt = g.freeEndAt ?? g.free_end_at
      return {
        title: g.title,
        cover: g.cover,
        seller: g.seller,
        description: g.description,
        originalPriceText: g.originalPriceText ?? g.original_price_desc,
        freeStart: g.freeStart ?? g.free_start,
        freeEnd: g.freeEnd ?? g.free_end,
        // 旧实例的 is_free_now 判断有误，有时间戳就自己算
        isFreeNow: startAt ? now >= startAt && (!endAt || now < endAt) : !!(g.isFreeNow ?? g.is_free_now),
      }
    })
  },
  /** 历史上的今天 */
  async getTodayInHistory() {
    const d = await firstOf("历史上的今天", [
      ["60s", async () => { const r = await sixGet("history", "today-in-history"); return r?.items?.length ? r : null }],
      ["百度百科", historyBaike],
    ])
    return d && { ...d, items: d.items?.map(it => ({ ...it, type: it.type ?? it.event_type })) }
  },
  /** 一言 */
  async getHitokoto() {
    return firstOf("一言", [
      ["hitokoto.cn", async () => { const j = await getJson(OtherApi.hitokoto, { timeout: 8000 }); return j?.hitokoto ? j : null }],
      ["60s", async () => { const j = await sixGet("hitokoto", "hitokoto"); const t = j?.text ?? j?.hitokoto; return t ? { hitokoto: t } : null }],
    ])
  },
  /** B 站热搜（直连官方接口，需 UA/Referer/Origin） */
  async getBili() {
    return getJson(OtherApi.biliHot, {
      headers: {
        "User-Agent": UA,
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9",
        Referer: "https://www.bilibili.com/",
        Origin: "https://www.bilibili.com",
      },
    })
  },
  /** 解析 RSS / Atom，返回 { title: 频道名, items: 标题[] } */
  async getFeed(url) {
    const { load } = await import("cheerio")
    const $ = load(await getText(url, { headers: { "User-Agent": BGM_UA } }), { xmlMode: true })
    const items = $("item > title, entry > title").map((_, el) => $(el).text().trim()).get().filter(Boolean)
    return { title: $("channel > title, feed > title").first().text().trim(), items }
  },
  /** IT 之家：先读它的 RSS，读不到用 60s 的 it-news（内容相同） */
  async getItNews() {
    const items = await firstOf("IT 之家", [
      ["RSS", async () => (await this.getFeed(OtherApi.it)).items],
      ["60s", async () => newsTitles(await sixGet("it-news", "it-news"))],
    ])
    return items && { title: "IT资讯", icon: "ithome", items: items.slice(0, NEWS_MAX) }
  },
  /**
   * 日报「资讯」模块
   * @param source  见 modules.js 的 NEWS_SOURCES，认不出的按 IT 之家
   * @returns {{title: string, icon?: string, emoji?: string, items: string[]}|null}
   */
  async getNews(source) {
    const rssUrl = cfg("news").rss_url
    let news
    if (source === "ai") {
      // 不加 all 只给昨天的，周末和节假日常常是空的
      const list = await firstOf("AI资讯", [["60s", async () => (await sixGet("ai-news?all=true", "ai-news?all=1"))?.news], ["AI 工具集", aiNews]])
      news = { title: "AI资讯", items: newsTitles(list) }
    } else if (source === "hackernews") {
      const path = `hacker-news/top?limit=${NEWS_MAX}`
      const list = await firstOf("Hacker News", [["60s", () => sixGet(path, path)], ["官方接口", () => hackerNews(NEWS_MAX)]])
      news = { title: "Hacker News", icon: "hackernews", items: newsTitles(list) }
    } else if (source === "sports") {
      const list = await firstOf("体育新闻", [["直播吧", () => zhibo8()], ["中新网", async () => (await this.getFeed("https://www.chinanews.com.cn/rss/sports.xml")).items.map(title => ({ title }))]])
      news = { title: "体育新闻", emoji: "🏅", items: newsTitles(list) }
    } else if (source === "football") {
      const list = await firstOf("足球新闻", [["直播吧", () => zhibo8("zuqiu")], ["新浪体育", () => sinaSports(572)]])
      news = { title: "足球新闻", emoji: "⚽", items: newsTitles(list) }
    } else if (source === "basketball") {
      const list = await firstOf("篮球新闻", [["直播吧", () => zhibo8("nba")], ["新浪体育", () => sinaSports(571)]])
      news = { title: "篮球新闻", emoji: "🏀", items: newsTitles(list) }
    } else if (source === "rss") {
      if (!/^https?:\/\//i.test(rssUrl || "")) throw new ModuleError("没有填写 news.rss_url")
      const d = await this.getFeed(rssUrl)
      news = { title: d.title.slice(0, 16) || "RSS资讯", items: d.items }
    } else {
      return this.getItNews()
    }
    return news.items.length ? { ...news, items: news.items.slice(0, NEWS_MAX) } : null
  },
  /**
   * 「今日一言」模块：从 quote.sources 里随机挑一种（都认不出时按一言）
   * @returns {{title: string, text: string}|null}
   */
  async getQuote() {
    const list = (cfg("quote").sources || []).filter(k => k === "hitokoto" || QUOTES[k])
    const type = list[Math.floor(Math.random() * list.length)]
    const { title, path, pick } = QUOTES[type] || {}
    if (!title) return this.getHitokotoQuote()
    // KFC、发病文学偶尔有几百字的，多抽几次挑短的，免得把图撑得太长
    let text = ""
    for (let i = 0; i < 4 && (!text || text.length > QUOTE_MAX); i++) {
      const d = await firstOf(title, [["60s", () => sixGet(path, path)], ["数据文件", () => quoteFile(type)]])
      text = String(pick(d) || "").replace(/\n\s*\n+/g, "\n").trim()
    }
    return text ? { title, text: text.length > QUOTE_MAX ? `${text.slice(0, QUOTE_MAX)}…` : text } : null
  },
  async getHitokotoQuote() {
    const text = hitokotoText(await this.getHitokoto())
    return text && { title: "今日一言", text: `"${text}"` }
  },
  /**
   * 日报「热搜」模块
   * @param source  见 HOT_SOURCES，默认按配置 hot.source（认不出的按 B 站）
   * @returns {{source: string, title: string, items: [string, string?][]}|null}  items 为 [标题, 角标图]，只有 B 站有角标
   */
  async getHot(source = cfg("hot").source) {
    if (!HOT_SOURCES[source]) source = "bili"
    const { name, v3, v2 } = HOT_SOURCES[source]
    const six = ["60s", async () => newsTitles(await sixGet(v3, v2)).map(t => [t])]
    const own = source === "bili"
      ? ["官方接口", async () => ((await this.getBili())?.list || []).map(x => [x.show_name, x.icon])]
      : ["官方接口", async () => (await hotDirect(source)).map(t => [t])]
    // B 站官方接口带「热」「新」角标，优先用；其它平台两边内容一样，先走 60s
    const items = (await firstOf(name, source === "bili" ? [own, six] : [six, own])) || []
    return items.length ? { source, title: name, items: items.slice(0, HOT_MAX) } : null
  },
  /**
   * 今日热剧 / 今日综艺
   * @param kind  drama / variety
   * @returns {{source: string, items: {title, rating, cover}[]}|null}
   */
  async getHotShows(kind) {
    return firstOf(kind === "drama" ? "今日热剧" : "今日综艺", HOT_SHOWS[kind].map(({ source, collection, v3, v2 }) => [source, async () => {
      const list = collection ? await doubanCollection(collection) : await sixGet(v3, v2)
      const items = (Array.isArray(list) ? list : []).filter(x => x?.title)
      return items.length ? { source, items } : null
    }]))
  },
  /** 豆瓣一周口碑榜，已按名次排好；list 见 DOUBAN_LISTS */
  async getDoubanWeekly(list) {
    const { v3, v2, collection } = DOUBAN_LISTS[list]
    return (await firstOf("豆瓣一周口碑榜", [["60s", () => sixGet(v3, v2)], ["豆瓣", () => doubanCollection(collection)]])) || []
  },
  /** 金价，字段统一成 { metals: [{ name, price }], stores: [{ brand, price }] } */
  async getGoldPrice() {
    return firstOf("金价", [["60s", async () => {
      const d = await sixGet("gold-price", "gold-price")
      const metals = (d?.metals || []).map(m => ({ name: m.name, price: m.todayPrice ?? m.today_price }))
      const price = name => Number(metals.find(m => m.name.startsWith(name))?.price)
      // 旧版实例的金价字段是错位的；用国际金价反推美元汇率，离谱就换来源（1 盎司 = 31.1035 克）
      const [cn, intl] = [price("黄金价格"), price("伦敦金")]
      const usd = (cn * 31.1035) / intl
      if (usd < 5 || usd > 10) throw new Error(`数据异常，国内 ${cn}，国际 ${intl}`)
      return { metals, stores: (d.stores || []).map(m => ({ brand: m.brand, price: m.price ?? parseFloat(m.formatted) })) }
    }], ["金价查询网", goldSite], ["新浪行情", goldSina]])
  },
  /** 1 人民币兑各币种，如 { USD: 0.1498 }；60s 不可用时直接查它的来源 */
  async getExchangeRates() {
    return firstOf("汇率", [
      ["60s", async () => {
        const d = await sixGet("exchange-rate?base=CNY", "exchange-rate?currency=CNY")
        const rates = Object.fromEntries((d?.rates || []).map(r => [r.currency, r.rate]))
        return rates.USD > 0 ? rates : null
      }],
      ["open.er-api.com", async () => (await getJson(OtherApi.rate))?.rates],
    ])
  },
  /** Bangumi 番剧日程（bgm.tv 用合规应用 UA，浏览器 UA 会被禁；今日 502 是其源站故障非 UA 问题） */
  async getAnime() {
    return getJson(OtherApi.anime, { headers: { "User-Agent": BGM_UA } })
  },

  /**
   * AniList 番剧兜底：拉本周放送，整形成与 bgm calendar 同构的 7 元素数组（周一=0..周日=6），
   * 每个元素 { items: [{ name_cn, name, images, rating, collection, air_date }] }，
   * 让下游 shapeAnimeItem / 日报动漫模块无需改动即可复用。
   * bgm 不同的是：AniList 无“在看人数”，评分为 0-100（这里折算 0-10），中文名仅国产番有（日番为日文原名）。
   */
  async getAnimeAniList() {
    const query = `query ($page:Int,$start:Int,$end:Int){
      Page(page:$page, perPage:50){
        pageInfo{ hasNextPage }
        airingSchedules(airingAt_greater:$start, airingAt_lesser:$end, sort:TIME){
          airingAt
          media{ title{ native romaji english } coverImage{ extraLarge large medium } averageScore format }
        }
      }
    }`
    const nowSec = Math.floor(Date.now() / 1000)
    // 以 CST 今天 00:00 为起点，覆盖未来 7 天（含今天）
    const start = Math.floor((nowSec + CST_OFFSET) / 86400) * 86400 - CST_OFFSET
    const end = start + 7 * 86400
    const week = Array.from({ length: 7 }, () => ({ items: [] }))
    const seen = new Set()
    for (let page = 1; page <= 6; page++) {
      const j = await getJson(OtherApi.anilist, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": BGM_UA },
        body: JSON.stringify({ query, variables: { page, start, end } }),
      })
      const arr = j?.data?.Page?.airingSchedules || []
      for (const a of arr) {
        const m = a.media || {}
        if (m.format === "MUSIC") continue
        const name = m.title?.native || m.title?.romaji || m.title?.english || ""
        if (!name) continue
        const wd = weekdayMon0(a.airingAt)
        const key = `${wd}|${name}`
        if (seen.has(key)) continue // 同一番同一天去重（补番/多集）
        seen.add(key)
        week[wd].items.push({
          name_cn: null,
          name,
          images: {
            common: m.coverImage?.large || m.coverImage?.medium || "",
            large: m.coverImage?.extraLarge || "",
          },
          rating: { score: m.averageScore ? m.averageScore / 10 : null, total: null },
          collection: { doing: null },
          air_date: ymdFromSec(a.airingAt),
        })
      }
      if (!j?.data?.Page?.pageInfo?.hasNextPage) break
    }
    return week
  },

  /**
   * 番剧日程（带兜底）：bgm 官方 → AniList → null。
   * @returns { schedule: 7元素数组|null, source: "bgm"|"anilist"|null }
   */
  async getAnimeSchedule() {
    try {
      const v = await this.getAnime()
      if (Array.isArray(v) && v.length) return { schedule: v, source: "bgm" }
      logger.warn("[Huitian-daily] bgm 番剧返回空，转 AniList 兜底")
    } catch (e) {
      logger.warn(`[Huitian-daily] bgm 番剧失败(${e.message})，转 AniList 兜底`)
    }
    try {
      const v = await this.getAnimeAniList()
      if (Array.isArray(v) && v.some(d => d.items.length)) return { schedule: v, source: "anilist" }
      logger.warn("[Huitian-daily] AniList 兜底返回空")
    } catch (e) {
      logger.warn(`[Huitian-daily] AniList 兜底也失败: ${e.message}`)
    }
    return { schedule: null, source: null }
  },
}
