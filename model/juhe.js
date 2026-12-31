import { get as cfg } from "./config.js"
import { getJson } from "./http.js"

/**
 * 聚合数据（juhe.cn）：可选来源，填了 key 才用。每个接口的 key 是分开申请的，免费额度按次计，
 * 所以只在不要 key 的来源都不可用时才查，结果也多缓存一会儿。
 */

const APIS = {
  oil:     { label: "聚合数据·国内油价", base: "https://apis.juhe.cn/gnyj/" },
  football: { label: "聚合数据·足球联赛", base: "https://apis.juhe.cn/fapig/football/" },
  weather: { label: "聚合数据·天气预报", base: "https://apis.juhe.cn/simpleWeather/" },
}
const CACHE_TTL = 2 * 3600e3
const DOWN_TTL = 30 * 60e3 // key 错误、额度用完、连不上时歇多久

export const juheKey = api => String(cfg("api")[`juhe_${api}_key`] || "").trim()

const cache = new Map() // 请求 → { at, result }
const down = new Map() // api → { key, until }，换了 key 就立即重试

/** 给用户看的失败原因；100xx 是账号级的错误码 */
function reasonOf(code) {
  if (/^1001[123]$/.test(code)) return "聚合数据的调用次数用完了"
  if (/^1000\d$/.test(code)) return "聚合数据的 key 不可用，要主人检查一下"
  return "聚合数据暂时查不了"
}
const fail = (message, reason) => Object.assign(new Error(message), { reason })

/** @returns 接口的 result 字段；报错信息里不会带 key，reason 是可以直接发给用户的原因 */
export async function juheGet(api, path, params = {}) {
  const { label, base } = APIS[api]
  const key = juheKey(api)
  if (!key) throw new Error(`没有填写${label}的 key`)

  const id = `${api} ${path} ${JSON.stringify(params)} ${key}`
  const hit = cache.get(id)
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.result
  const d = down.get(api)
  if (d?.key === key && d.until > Date.now()) throw fail(`${label}刚失败过，暂不重试`, d.reason)

  const rest = reason => down.set(api, { key, until: Date.now() + DOWN_TTL, reason })
  const q = new URLSearchParams({ ...params, key })
  let j
  try {
    j = await getJson(`${base}${path}?${q}`, { timeout: 8000 })
  } catch (e) {
    rest(reasonOf())
    // 请求库的报错里带完整地址，只留原因
    throw fail(`${label}请求失败: ${e.status ? `HTTP ${e.status}` : e.code || e.name}`, reasonOf())
  }
  // key 错误、额度用完也是 HTTP 200，要看 error_code；100xx 是账号级的，其它如城市名不对只影响这一次
  const code = String(j?.error_code)
  if (code !== "0") {
    if (/^100\d\d$/.test(code)) rest(reasonOf(code))
    throw fail(`${label}: ${j?.reason || "返回异常"} (${code})`, reasonOf(code))
  }
  for (const [k, v] of cache) if (Date.now() - v.at >= CACHE_TTL) cache.delete(k)
  cache.set(id, { at: Date.now(), result: j.result })
  return j.result
}
