import { cstToday, cstTime } from "./time.js"
import { ModuleError } from "./errors.js"
import { getBuffer, getJson, getText, UA } from "./http.js"

/** 各模块的第二来源：60s 全部实例都不可用时，直接读官方或上游接口 */

/**
 * 依次尝试多个来源，返回第一个有内容的结果
 * @param sources  [[来源名, async fn], ...]；返回 null / 空数组视为没有内容
 */
export async function firstOf(name, sources) {
  let err
  for (const [i, [label, fn]] of sources.entries()) {
    const next = sources[i + 1]?.[0]
    try {
      const v = await fn()
      if (v != null && !(Array.isArray(v) && !v.length)) return v
      logger.warn(`[Huitian-daily] ${name}: ${label}返回空${next ? `，改用${next}` : ""}`)
    } catch (e) {
      if (e instanceof ModuleError && !e.hidden) throw e // 查的东西不存在，换来源也一样
      err = e
      logger.warn(`[Huitian-daily] ${name}: ${label}不可用(${e.message})${next ? `，改用${next}` : ""}`)
    }
  }
  if (err) throw err
  return null
}

/** 60 秒读世界：60s 项目每天存到 GitHub 的静态数据 */
export async function sixtyStatic() {
  let err
  for (const day of [cstToday(), cstToday(-1)]) { // 当天的凌晨才生成
    for (const base of ["https://raw.githubusercontent.com/vikiboss/60s-static-host/main", "https://cdn.jsdelivr.net/gh/vikiboss/60s-static-host@main"]) {
      try {
        return await getJson(`${base}/static/60s/${day}.json`, { timeout: 8000 })
      } catch (e) { err = e }
    }
  }
  throw err
}

/** Epic 官方接口 */
export async function epicOfficial() {
  const j = await getJson("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=zh-CN&country=CN&allowCountries=CN")
  const list = []
  for (const g of j?.data?.Catalog?.searchStore?.elements || []) {
    const offer = [...(g.promotions?.promotionalOffers || []), ...(g.promotions?.upcomingPromotionalOffers || [])]
      .flatMap(p => p.promotionalOffers || [])
      .find(o => o.discountSetting?.discountPercentage === 0)
    if (!offer) continue
    const image = type => g.keyImages?.find(k => k.type === type)?.url
    list.push({
      title: g.title,
      cover: image("OfferImageWide") || image("DieselStoreFrontWide") || image("Thumbnail") || g.keyImages?.[0]?.url,
      seller: g.seller?.name,
      description: g.description,
      originalPriceText: g.price?.totalPrice?.fmtPrice?.originalPrice,
      freeStart: cstTime(offer.startDate),
      freeEnd: cstTime(offer.endDate),
      freeStartAt: Date.parse(offer.startDate),
      freeEndAt: Date.parse(offer.endDate),
    })
  }
  return list.sort((a, b) => a.freeStartAt - b.freeStartAt)
}

/** 历史上的今天：百度百科（60s 的来源） */
export async function historyBaike() {
  const [, month, day] = cstToday().split("-")
  const j = await getJson(`https://baike.baidu.com/cms/home/eventsOnHistory/${month}.json`)
  const strip = s => String(s || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim()
  const items = (j?.[month]?.[month + day] || []).map(x => ({ year: x.year, title: strip(x.title), description: strip(x.desc), type: x.type }))
  return items.length ? { month: Number(month), day: Number(day), items } : null
}

/** Hacker News 官方接口，返回 [{ title }] */
export async function hackerNews(limit) {
  const base = "https://hacker-news.firebaseio.com/v0"
  const ids = (await getJson(`${base}/topstories.json`)).slice(0, limit)
  return Promise.all(ids.map(id => getJson(`${base}/item/${id}.json`)))
}

/** 金价查询网（60s 的来源），有品牌金店价 */
export async function goldSite() {
  const { load } = await import("cheerio")
  const $ = load(await getText("http://www.huangjinjiage.cn/jinrijinjia.html", { headers: { "User-Agent": UA }, timeout: 10_000 }))
  const metals = []
  const stores = []
  $("tr").each((_, tr) => {
    const td = $(tr).find("td").map((_, el) => $(el).text().replace(/\s+/g, " ").trim()).get()
    const num = s => /^\d+(\.\d+)?/.exec(s || "")?.[0]
    if (/^伦敦金/.test(td[0]) && num(td[1])) metals.push({ name: "伦敦金", price: num(td[1]) })
    else if (/^黄金\s?9999/.test(td[0]) && num(td[1])) metals.push({ name: "黄金价格", price: num(td[1]) })
    else if (/^黄金/.test(td[1]) && num(td[2])) stores.push({ brand: td[0], price: num(td[2]) }) // 品牌 | 黄金价格 | 1062元/克
  })
  return metals.some(m => m.name === "黄金价格") ? { metals, stores } : null
}

/** 新浪行情：国内金价和国际金价（没有品牌金店价） */
export async function goldSina() {
  const buf = await getBuffer("https://hq.sinajs.cn/list=gds_AU9999,hf_XAU", { headers: { "User-Agent": UA, Referer: "https://finance.sina.com.cn" } })
  const price = code => buf.toString("latin1").match(new RegExp(`${code}="([\\d.]+)`))?.[1]
  const [cn, intl] = [price("gds_AU9999"), price("hf_XAU")]
  return cn ? { metals: [{ name: "黄金价格", price: cn }, ...(intl ? [{ name: "伦敦金", price: intl }] : [])], stores: [] } : null
}

/** AI 资讯：AI 工具集（60s 的来源），返回 [{ title }]，新的在前 */
export async function aiNews() {
  const { load } = await import("cheerio")
  const $ = load(await getText("https://ai-bot.cn/daily-ai-news/", { headers: { "User-Agent": UA } }))
  return $(".news-item h2").map((_, el) => ({ title: $(el).text().trim() })).get().filter(x => x.title)
}

/** 直播吧 24 小时热门，返回 [{ title }]；type 为 zuqiu / nba 等，不传则全部 */
export async function zhibo8(type) {
  const j = await getJson("https://m.zhibo8.com/json/hot/24hours.htm", { headers: { "User-Agent": UA }, timeout: 10_000 })
  return (j?.news || []).filter(x => x.title && (!type || x.type === type)).map(x => ({ title: x.title }))
}

/** 新浪体育滚动新闻，返回 [{ title }]；lid 572 足球、571 篮球。混着的彩票推广去掉 */
export async function sinaSports(lid) {
  const j = await getJson(`https://feed.mix.sina.com.cn/api/roll/get?pageid=13&lid=${lid}&num=30&page=1`, { headers: { "User-Agent": UA } })
  return (j?.result?.data || []).filter(x => x.title && !/彩|红单|连红|专家|预测/.test(x.title)).map(x => ({ title: x.title }))
}

const quoteData = new Map() // 类型 → { at, list }，一天取一次
const FILES = "vikiboss/60s@main/src/v3/data"
const QUOTE_FILES = {
  duanzi: `${FILES}/duanzi.json`, luck: `${FILES}/luck.json`, answer: `${FILES}/answer.json`, fabing: `${FILES}/fabing.json`,
  kfc: "vikiboss/v50@main/static/v50.json",
}

/** 段子、运势等文案：直接读 60s 项目在 GitHub 上的数据文件，不经过 60s 服务；随机返回一条，字段同 60s v3 */
export async function quoteFile(type) {
  let data = quoteData.get(type)
  if (!data || Date.now() - data.at > 86400e3) {
    const file = QUOTE_FILES[type]
    const list = await getJson(`https://cdn.jsdelivr.net/gh/${file}`, { timeout: 8000 })
      .catch(() => getJson(`https://raw.githubusercontent.com/${file.replace("@", "/")}`, { timeout: 8000 }))
    if (!Array.isArray(list) || !list.length) return null
    quoteData.set(type, data = { at: Date.now(), list })
  }
  const pick = arr => arr[Math.floor(Math.random() * arr.length)]
  const x = pick(data.list)
  if (type === "answer") return x
  if (type === "luck") return { text: `${x["good-luck"]}: ${pick(x.content)}` }
  return { text: type === "fabing" ? x.replaceAll("[name]", "主人") : x }
}

/** 豆瓣榜单（60s 的来源）；collection 如 tv_hot、movie_weekly_best */
export async function doubanCollection(collection, count = 10) {
  const j = await getJson(`https://m.douban.com/rexxar/api/v2/subject_collection/${collection}/items?start=0&count=${count}&items_only=1&for_mobile=1`, {
    headers: { "User-Agent": UA, Referer: "https://m.douban.com/" }, timeout: 10_000, fragile: true,
  })
  return (j?.subject_collection_items || []).filter(x => x?.title).map(x => ({
    title: x.title, rating: x.rating?.value, cover: x.pic?.normal || x.cover_url,
  }))
}

/** 按名字搜豆瓣影视，返回 [{ title, year, rating, cover }] */
export async function doubanSearch(name) {
  const j = await getJson(`https://m.douban.com/rexxar/api/v2/search/subjects?q=${encodeURIComponent(name)}&count=5`, {
    headers: { "User-Agent": UA, Referer: "https://m.douban.com/" }, timeout: 10_000, fragile: true,
  })
  return (j?.subjects?.items || []).map(x => x.target).filter(x => x?.title).map(x => {
    const photo = x.cover_url?.match(/\/public\/(p\d+)\./)?.[1]
    return { title: x.title, year: Number(x.year), rating: x.rating?.value, cover: photo ? `https://img3.doubanio.com/view/photo/s_ratio_poster/public/${photo}.jpg` : "" }
  })
}

/** 各平台自己的热搜接口，返回标题数组；B 站的在 api.getBili */
const HOT_DIRECT = {
  weibo: async h => (await getJson("https://weibo.com/ajax/side/hotSearch", h("https://weibo.com/")))?.data?.realtime
    ?.filter(x => !x.is_ad).map(x => x.word),
  zhihu: async h => (await getJson("https://api.zhihu.com/topstory/hot-lists/total?limit=30", h()))?.data?.map(x => x.target?.title),
  baidu: async h => (await getJson("https://top.baidu.com/api/board?platform=wise&tab=realtime", { ...h(), fragile: true }))
    ?.data?.cards?.[0]?.content?.flatMap(x => x.content || x).filter(x => !x.isTop).map(x => x.word),
  douyin: async h => (await getJson("https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/", h()))?.word_list?.map(x => x.word),
  toutiao: async h => (await getJson("https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc", h()))?.data?.map(x => x.Title),
  tieba: async h => (await getJson("https://tieba.baidu.com/hottopic/browse/topicList", h()))?.data?.bang_topic?.topic_list?.map(x => x.topic_name),
  quark: async h => (await getJson("https://iflow.quark.cn/iflow/api/v1/article/aggregation?aggregation_id=16665090098771297825&count=50&bottom_pos=0", h()))
    ?.data?.articles?.map(x => x.title),
  ithome: async h => {
    const { load } = await import("cheerio")
    const $ = load(await getText("https://m.ithome.com/rankm/", h()))
    return $(".plc-title").map((_, el) => $(el).text()).get() // 日榜排在最前面
  },
}

export async function hotDirect(source) {
  const headers = Referer => ({ headers: { "User-Agent": UA, ...(Referer && { Referer }) }, timeout: 10_000 })
  const list = await HOT_DIRECT[source]?.(headers)
  return (list || []).map(t => String(t || "").trim()).filter(Boolean)
}
