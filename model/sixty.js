import { getBuffer, getJson } from "./http.js"
import { relay } from "./relay.js"
import { sixGet, sixInstances } from "./six.js"
import { firstOf } from "./sources.js"
import { readSaved, save } from "./store.js"
import { cstToday } from "./time.js"

/**
 * 60 秒读世界。上游偶尔会抓错文章（把几个月前的早报当成今天的），过几个小时才更正，
 * 而各个接口实例和 CDN 镜像会把错的那份缓存半天以上，所以拿到以后要核对，不对就换来源。
 */

// 60s 项目每天存下的静态数据。前两个跟着仓库走，更正后马上能拿到；jsDelivr 会缓存半天
const STATIC = [
  ["GitHub", day => `https://raw.githubusercontent.com/vikiboss/60s-static-host/main/static/60s/${day}.json`],
  ["60s 静态站", day => `https://60s-static.viki.moe/60s/${day}.json`],
  ["jsDelivr", day => `https://cdn.jsdelivr.net/gh/vikiboss/60s-static-host@main/static/60s/${day}.json`],
]
const POSTERS = [
  day => `https://60s-static.viki.moe/images/${day}.png`,
  day => `https://raw.githubusercontent.com/vikiboss/60s-static-host/main/static/images/${day}.png`,
]
const CDN_POSTER = day => `https://cdn.jsdmirror.com/gh/vikiboss/60s-static-host@main/static/images/${day}.png`
const TIMEOUT = 8000
const CHECK_WAIT = 7000 // 核对用的数据最多等这么久，等不到就不核对了
const KEEP_DAYS = 7

const fromStatic = ([, url], day) => getJson(url(day), { timeout: TIMEOUT })

/** 早报来自哪篇公众号文章；同一个公众号的文章编号只增不减。短链接里没有编号，返回 null */
function articleOf(d) {
  const link = String(d?.link || d?.url || "").replaceAll("&amp;", "&")
  const biz = /[?&]__biz=([^&#]+)/.exec(link)?.[1], mid = Number(/[?&]mid=(\d+)/.exec(link)?.[1])
  return biz && mid ? { biz, mid } : null
}

/** 今天以前几天的文章编号；本地没存的去静态数据里查，查不到就算了 */
async function earlierArticles(today) {
  const seen = (await readSaved("sixty")) || {}
  const missing = [cstToday(-1), cstToday(-2)].filter(day => !(day in seen))
  if (missing.length) {
    const job = Promise.all(missing.map(day => relay(STATIC.map(src => () => fromStatic(src, day)), 2000).then(d => { seen[day] = articleOf(d) }, () => {})))
    await Promise.race([job, new Promise(r => setTimeout(r, CHECK_WAIT))])
  }
  return { seen, earlier: Object.entries(seen).filter(([day, a]) => a && day < today).map(([, a]) => a) }
}

/** 新闻实时接口，60s 今天的数据都不对或都不通时顶上 */
async function topurl() {
  const { data } = await getJson("https://news.topurl.cn/api?count=15", { timeout: TIMEOUT })
  const news = (data?.newsList || []).map(n => n.title).filter(Boolean)
  return news.length ? { date: cstToday(), news, substitute: true } : null
}

/** @returns {{ date, news: string[], image?, substitute? }} substitute 表示用的是别家的新闻，没有早报海报 */
export async function getSixty() {
  const today = cstToday()
  const ready = earlierArticles(today)
  // 编号不比前几天的新，说明是旧文章
  const checked = fn => async () => {
    const d = await fn()
    const a = articleOf(d)
    if (d?.date === today && a && (await ready).earlier.some(b => b.biz === a.biz && a.mid <= b.mid)) throw new Error("今天的数据是旧文章")
    return d?.news?.length ? d : null
  }
  const d = await firstOf("60秒读世界", [
    ["60s", checked(() => sixGet("60s", "60s"))],
    ...STATIC.map(src => [src[0], checked(() => fromStatic(src, today))]),
    ...sixInstances().slice(1).map(([name, get]) => [name, checked(() => get("60s", "60s"))]),
    ["news.topurl.cn", topurl],
    ["昨天的静态数据", () => fromStatic(STATIC[0], cstToday(-1))],
  ])
  const a = articleOf(d)
  if (a && d.date === today) {
    const { seen } = await ready
    const since = cstToday(-KEEP_DAYS)
    if (!seen[today]) await save("sixty", Object.fromEntries(Object.entries({ ...seen, [today]: a }).filter(([day]) => day >= since)))
  }
  // v3 的新闻条目可能带链接（{ title, url }），统一成纯文本
  return { ...d, news: (d?.news || []).map(n => (typeof n === "string" ? n : n?.title)).filter(Boolean) }
}

/** 早报海报，返回图片内容；CDN 上的可能还是更正前的，先看同一 CDN 上的数据是不是同一篇。都拿不到时为 null */
export async function getSixtyPoster(d) {
  const day = d?.date || cstToday()
  for (const url of POSTERS) {
    try { return await getBuffer(url(day), { timeout: TIMEOUT }) } catch { /* 换下一个 */ }
  }
  const urls = [d?.image, CDN_POSTER(day)].filter((u, i, all) => /^https?:/.test(u || "") && all.indexOf(u) === i)
  for (const url of urls) {
    try {
      const sibling = url.replace(/\/static\/images\/([\d-]+)\.png$/, "/static/60s/$1.json")
      const mine = articleOf(d)
      if (mine && sibling !== url && articleOf(await getJson(sibling, { timeout: TIMEOUT }))?.mid !== mine.mid) continue
      return await getBuffer(url, { timeout: TIMEOUT })
    } catch { /* 换下一个 */ }
  }
  return null
}
