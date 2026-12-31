import { get as cfg } from "./config.js"
import { ModuleError } from "./errors.js"
import { getJson } from "./http.js"

/**
 * 60s 接口：主实例 api.six_base，不通时依次试 api.six_backup。
 * 每个实例优先用 v3（直接返回业务数据），还没升级的退回 v2（{ code, message, data } 包装）。
 * v2 官方 2027-07-01 停服，仅为兼容旧实例；两版字段名不同，由调用方归一成 v3 的写法。
 */

const SIX_DEFAULT = "https://60s.b23.run"
const LEGACY_TTL = 6 * 3600e3
const BACKUP_TIMEOUT = 8_000 // 后面还有别的来源可用时，单个实例最多等这么久
const legacyUntil = new Map() // 只支持 v2 的旧实例 → 到期时间，期内不再先试 v3

const clean = url => String(url || "").trim().replace(/\/+$/, "")
export const sixBase = () => clean(cfg("api").six_base) || SIX_DEFAULT
const instances = () => [...new Set([sixBase(), ...(cfg("api").six_backup || []).map(clean)])].filter(u => /^https?:\/\//i.test(u))

async function getFrom(base, v3Path, v2Path, opts) {
  if (!(legacyUntil.get(base) > Date.now())) {
    try {
      return await getJson(`${base}/v3/${v3Path}`, opts)
    } catch (e) {
      if (e.status !== 404) throw e
    }
  }
  const j = await getJson(`${base}/v2/${v2Path}`, opts).catch(e => {
    if (e.status === 404) throw new ModuleError(`当前 60s 实例不支持 ${v2Path.split("?")[0]}`, { hidden: true })
    throw e
  })
  // v2 出错时也可能是 HTTP 200，要看 code
  if (j?.code === 404) throw new ModuleError(`查不到 ${decodeURIComponent(v2Path)}`)
  if (j?.code !== 200) throw new Error(`${j?.message || "返回异常"} ${base}/v2/${v2Path}`)
  legacyUntil.set(base, Date.now() + LEGACY_TTL)
  return j.data
}

/** @param backup  false 时只用主实例（如油价，所有实例都抓同一个网站，换实例没用） */
export async function sixGet(v3Path, v2Path, { backup = true } = {}) {
  const list = backup ? instances() : [sixBase()]
  let err
  for (const base of list) {
    try {
      return await getFrom(base, v3Path, v2Path, list.length > 1 ? { timeout: Math.min(cfg("api").timeout_ms ?? 15_000, BACKUP_TIMEOUT) } : {})
    } catch (e) {
      if (e instanceof ModuleError && !e.hidden) throw e // 查的东西不存在，换实例也一样
      err = e
    }
  }
  throw err
}
