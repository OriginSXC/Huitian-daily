import { get as cfg } from "./config.js"
import { getJson } from "./http.js"
import { cstToday } from "./time.js"

/**
 * TMDB（themoviedb.org）：综艺更新表和国漫播出平台的可选来源，填了 key 才用。比不要 key 的来源多了集数、
 * 播出平台和海外综艺的中文名。v3 的 API Key 和 v4 的读取令牌（eyJ 开头）都能用。
 */

const KEY_DOWN = 30 * 60e3 // key 不对时歇多久
const NET_DOWN = 60e3 // 连不上时歇多久
const VARIETY = "10764|10767" // 真人秀、脱口秀

export const tmdbKey = () => String(cfg("api").tmdb_key || "").trim()

let down = { key: "", until: 0 }

/** 报错信息里不会带 key */
async function tmdb(path, params = {}) {
  const key = tmdbKey()
  if (!key) throw new Error("没有填写 TMDB 的 key")
  if (down.key === key && down.until > Date.now()) throw new Error("TMDB 刚失败过，暂不重试")
  const v4 = key.startsWith("eyJ")
  const q = new URLSearchParams({ language: "zh-CN", ...params, ...(v4 ? {} : { api_key: key }) })
  const url = `https://api.themoviedb.org/3/${path}?${q}`
  const opts = { timeout: 10_000, headers: { accept: "application/json", ...(v4 ? { Authorization: `Bearer ${key}` } : {}) } }
  try {
    return await getJson(url, opts).catch(e => {
      if (e.status && e.status !== 429) throw e
      return new Promise(r => setTimeout(r, 1500)).then(() => getJson(url, opts)) // 偶尔连不上，再试一次
    })
  } catch (e) {
    if (e.status === 401) down = { key, until: Date.now() + KEY_DOWN }
    else if (!e.status) down = { key, until: Date.now() + NET_DOWN }
    // 请求库的报错里带完整地址，只留原因
    throw new Error(`TMDB 请求失败: ${e.status === 401 ? "key 不正确" : e.status ? `HTTP ${e.status}` : e.code || e.name}`)
  }
}

export const tmdbPoster = path => (path ? `https://image.tmdb.org/t/p/w342${path}` : "")

/** 国内近 7 天有更新的电视剧的编号，不含动画、综艺、纪录片和新闻 */
export const discoverDrama = () => discoverTv({ with_origin_country: "CN", without_genres: "16,10764,10767,99,10763,10762" }, 2)
/** 某地区近 7 天有更新的综艺的编号，按热度排 */
export const discoverVariety = (region, pages) => discoverTv({ with_origin_country: region, with_genres: VARIETY }, pages)

async function discoverTv(filter, pages = 1) {
  const list = []
  for (let page = 1; page <= pages; page++) {
    const d = await tmdb("discover/tv", {
      ...filter, sort_by: "popularity.desc",
      "air_date.gte": cstToday(-1), "air_date.lte": cstToday(6), page,
    })
    list.push(...(d?.results || []))
    if (page >= (d?.total_pages || 1)) break
  }
  return list.map(x => x.id)
}

/** 某部综艺的资料和各集播出日期 */
export async function tmdbShow(id) {
  const d = await tmdb(`tv/${id}`)
  // 播出中的季：下一集和上一集所在的季，换季那几天会有两个
  const seasons = [...new Set([d.last_episode_to_air?.season_number, d.next_episode_to_air?.season_number])].filter(n => n != null)
  const eps = await Promise.all(seasons.map(n => tmdb(`tv/${id}/season/${n}`).then(s => s?.episodes || [], () => [])))
  // 季的详情拿不到时，至少还有上一集和下一集
  const byKey = new Map([d.last_episode_to_air, d.next_episode_to_air, ...eps.flat()].filter(e => e?.air_date).map(e => [`${e.season_number}-${e.episode_number}`, e]))
  return {
    id, name: d.name || d.original_name, original: d.original_name, cover: tmdbPoster(d.poster_path),
    networks: (d.networks || []).map(n => n.name), origin: d.origin_country || [], popularity: d.popularity || 0,
    episodes: [...byKey.values()].map(e => ({ date: e.air_date, number: e.episode_number, name: e.name || "" })),
  }
}

/** 按名字找，返回最多 3 个候选 [{ id, name }] */
export async function searchTmdb(name) {
  return ((await tmdb("search/tv", { query: name }))?.results || []).slice(0, 3).map(x => ({ id: x.id, name: x.name || "" }))
}

/** 某部剧的名字、播出平台和产地 */
export async function tmdbNetworks(id) {
  const d = await tmdb(`tv/${id}`)
  return { name: d.name || "", networks: (d.networks || []).map(n => n.name), origin: d.origin_country || [] }
}

/** 国内在这段时间上映的电影，按热度排 */
export async function tmdbMovies(from, to) {
  const list = []
  for (let page = 1; page <= 3; page++) {
    const d = await tmdb("discover/movie", { region: "CN", with_release_type: "2|3", sort_by: "popularity.desc", "release_date.gte": from, "release_date.lte": to, page })
    list.push(...(d?.results || []))
    if (page >= (d?.total_pages || 1)) break
  }
  return list.map(x => ({ id: x.id, title: x.title, date: x.release_date, rating: x.vote_count >= 20 ? x.vote_average : 0, genre: "", cover: tmdbPoster(x.poster_path) }))
}

/** 用 IMDb / TVDB 编号换成 TMDB 条目，取中文名和海报；没有收录时返回 null */
export async function findOnTmdb({ imdb, thetvdb }) {
  for (const [id, source] of [[imdb, "imdb_id"], [thetvdb, "tvdb_id"]]) {
    if (!id) continue
    const hit = (await tmdb(`find/${id}`, { external_source: source }))?.tv_results?.[0]
    if (hit) return { id: hit.id, name: hit.name, cover: tmdbPoster(hit.poster_path) }
  }
  return null
}
