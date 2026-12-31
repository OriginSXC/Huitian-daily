import { cstToday, cstTime } from "./time.js"
import { ModuleError } from "./errors.js"
import { relay } from "./relay.js"
import { getBuffer, getJson, getText, UA } from "./http.js"

/** 各模块的第二来源：60s 全部实例都不可用时，直接读官方或上游接口 */

/**
 * 依次尝试多个来源，返回第一个有内容的结果
 * @param sources  [[来源名, async fn], ...]；返回 null / 空数组视为没有内容
 */
export function firstOf(name, sources) {
  return relay(sources.map(([label, fn], i) => async () => {
    const next = sources[i + 1]?.[0]
    const tail = next ? `，改用${next}` : ""
    try {
      const v = await fn()
      if (v == null || (Array.isArray(v) && !v.length)) logger.warn(`[Huitian-daily] ${name}: ${label}返回空${tail}`)
      return v
    } catch (e) {
      if (!(e instanceof ModuleError) || e.hidden) logger.warn(`[Huitian-daily] ${name}: ${label}不可用(${e.message})${tail}`)
      throw e
    }
  }))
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

/** 豆瓣标的在线观看平台，按图标文件名认；咪咕多是跟播，放最后。豆瓣不收录芒果 TV，缺的由百度百科补 */
const VENDORS = { tencent: "腾讯视频", iqiyi: "爱奇艺", youku: "优酷", bilibili: "B站", migu_video: "咪咕视频" }
const vendorNames = icons => Object.keys(VENDORS).filter(k => (icons || []).some(u => u?.split("/").pop().startsWith(`${k}.`))).map(k => VENDORS[k])

/** 豆瓣榜单（60s 的来源）；collection 如 tv_hot、movie_weekly_best */
export async function doubanCollection(collection, count = 10) {
  const j = await getJson(`https://m.douban.com/rexxar/api/v2/subject_collection/${collection}/items?start=0&count=${count}&items_only=1&for_mobile=1`, {
    headers: { "User-Agent": UA, Referer: "https://m.douban.com/" }, timeout: 10_000, fragile: true,
  })
  return (j?.subject_collection_items || []).filter(x => x?.title).map(x => ({
    title: x.title, rating: x.rating?.value || 0, cover: x.pic?.normal || x.cover_url, platforms: vendorNames(x.vendor_icons),
  }))
}

const M_DOUBAN = { headers: { "User-Agent": UA, Referer: "https://m.douban.com/" }, timeout: 10_000, fragile: true }
const posterOf = url => {
  const photo = url?.match(/\/public\/(p\d+)\./)?.[1]
  return photo ? `https://img3.doubanio.com/view/photo/s_ratio_poster/public/${photo}.jpg` : ""
}
let searchLimited = 0 // 搜得太多会要求登录（403），到这个时间之前不再搜

/** 按名字搜豆瓣影视，返回 [{ id, title, year, cover }]；被限制搜索、没法确定有没有时抛错 */
export async function doubanSearch(name) {
  const q = encodeURIComponent(name)
  if (searchLimited < Date.now()) {
    try {
      const j = await getJson(`https://m.douban.com/rexxar/api/v2/search/subjects?q=${q}&count=5`, M_DOUBAN)
      return (j?.subjects?.items || []).map(x => x.target).filter(x => x?.title)
        .map(x => ({ id: x.id, title: x.title, year: Number(x.year), cover: posterOf(x.cover_url) }))
    } catch (e) {
      if (e.status === 403) searchLimited = Date.now() + 3600e3
    }
  }
  const list = await getJson(`https://movie.douban.com/j/subject_suggest?q=${q}`, {
    headers: { "User-Agent": UA, Referer: "https://movie.douban.com/" }, timeout: 8000, fragile: true,
  })
  if (!list?.length) throw new Error("豆瓣限制了搜索") // 限制时这个接口只给空列表，不报错
  return list.filter(x => x?.title).map(x => ({ id: x.id, title: x.title, year: Number(x.year), cover: posterOf(x.img) }))
}

/** 豆瓣某部剧 / 综艺的评分和在线观看平台 */
export async function doubanDetail(id) {
  const j = await getJson(`https://m.douban.com/rexxar/api/v2/tv/${id}`, M_DOUBAN)
  return { rating: j?.rating?.value || 0, platforms: vendorNames(j?.vendors?.map(v => v.icon)) }
}

/** 豆瓣的电影榜单，collection 为 movie_showing 正在上映 / movie_soon 即将上映；date 形如 12.31 */
export async function doubanMovies(collection) {
  const j = await getJson(`https://m.douban.com/rexxar/api/v2/subject_collection/${collection}/items?start=0&count=50&items_only=1&for_mobile=1`, M_DOUBAN)
  return (j?.subject_collection_items || []).filter(x => x?.title).map(x => ({
    id: x.id, title: x.title, date: x.release_date, rating: x.rating?.value || 0, cover: x.cover?.url || "",
    genre: (x.info || "").split(" / ")[1]?.split(" ").slice(0, 3).join(" / ") || "",
  }))
}

/**
 * 猫眼手机版的正在上映和即将上映；date 是完整日期，wish 是想看人数，shows 是今天的放映场次
 * （场次只是北京一地的，用来比较热度）
 */
export async function maoyanMovies() {
  // token 留空就行，但不带会返回空
  const get = path => getJson(`https://m.maoyan.com/ajax/${path}&token=`, { headers: { "User-Agent": UA, Referer: "https://m.maoyan.com/" }, timeout: 8000 })
  const [on, soon] = await Promise.all([get("movieOnInfoList?ci=1"), get("comingList?ci=1&limit=20").catch(() => null)])
  const first = [...(on?.movieList || []), ...(soon?.coming || [])]
  const have = new Set(first.map(x => x.id))
  // 列表只带前十来部的内容，其余的给了编号，每次能查 12 部
  const rest = [...new Set([...(on?.movieIds || []).slice(0, 48), ...(soon?.movieIds || []).slice(0, 48)])].filter(id => !have.has(id))
  const pages = Array.from({ length: Math.ceil(rest.length / 12) }, (_, i) => rest.slice(i * 12, i * 12 + 12))
  const more = await Promise.all(pages.map(ids => get(`moreComingList?ci=1&limit=12&movieIds=${ids.join(",")}`).then(d => d?.coming || [], () => [])))
  return [...first, ...more.flat()].filter(x => x?.nm && /^\d{4}-\d\d-\d\d$/.test(x.rt)).map(x => ({
    title: x.nm, date: x.rt, wish: x.wish || 0, shows: Number(x.showInfo?.match(/放映(\d+)场/)?.[1]) || 0,
    rating: 0, genre: "", cover: (x.img || "").replace(/\?.*$/, "") && `${x.img.replace(/\?.*$/, "")}?imageMogr2/thumbnail/400x/quality/80`,
  }))
}

const PLATFORM_RE = /腾讯视频|爱奇艺|优酷|芒果\s?TV|哔哩哔哩|bilibili|搜狐视频|咪咕视频|ai荔枝/gi

/** 百度百科词条卡片里的播放平台；没写网络平台时用首播电视台。查不到返回空数组 */
export async function baikePlatforms(name) {
  const q = new URLSearchParams({ scope: 103, format: "json", appid: 379020, bk_length: 60, bk_key: name })
  const get = () => getJson(`https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?${q}`, { headers: { "User-Agent": UA }, timeout: 8000 })
  const j = await get().catch(get) // 偶尔连不上，再试一次
  const field = re => (j?.card || []).filter(c => re.test(c.name)).flatMap(c => c.value || []).join("、").replace(/<[^>]*>/g, "")
  const web = (field(/网络播放|播放平台|播出平台/).match(PLATFORM_RE) || []).map(x => (/哔哩|bilibili/i.test(x) ? "B站" : x.replace(/\s/g, "").replace(/tv$/i, "TV")))
  return web.length ? [...new Set(web)] : field(/首播电视台|播出频道/).split(/[、,，/]/).map(x => x.trim()).filter(x => x && x.length <= 10)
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
