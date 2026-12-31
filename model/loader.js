import { get as cfg } from "./config.js"
import { ModuleError } from "./errors.js"

/**
 * 日报 / 摸鱼日历共用的模块加载器：重试、备用内容、短期记忆。
 * - 拉到的结果记 1 小时，两张图共用；推送重试时只补缺的模块，不重拉已有的
 * - 刚失败的 30 秒内不再试，免得连发指令时每次都等到超时
 */

const OK_TTL = 3600e3
const FAIL_TTL = 30e3 // 要小于 report.push_retry_delay_ms，否则推送重试时会被跳过
const memo = new Map() // key → { value, until }，value 为 null 表示刚失败过

// 日期和会影响内容的配置都进 key：跨天、改配置后不会拿到旧结果
const memoKey = (label, settings) => JSON.stringify([
  new Date().toDateString(), label, settings, cfg("api").six_base, cfg("news"), cfg("hot"), cfg("render").cover_width,
])

function remember(key, value, ttl) {
  const now = Date.now()
  for (const [k, m] of memo) if (m.until <= now) memo.delete(k)
  memo.set(key, { value, until: now + ttl })
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

/**
 * @param retry   每个模块的额外重试次数
 * @param delay   重试间隔毫秒
 * @param budget  单个模块最多等多少毫秒，0 不限
 */
export function createLoader({ retry = 0, delay = 0, budget = 0 } = {}) {
  /** 没拉到、值得稍后再试的模块名 */
  const missing = []
  let degraded = false

  async function attempt(label, fn) {
    for (let i = 0; i <= retry; i++) {
      const again = i < retry ? "，稍后重试" : ""
      try {
        const value = await fn()
        if (value != null) return { value }
        logger.warn(`[Huitian-daily] ${label} 返回空数据${again}`)
      } catch (e) {
        if (e instanceof ModuleError) {
          logger.warn(`[Huitian-daily] ${label}: ${e.message}`)
          return { value: null, reason: e.message, hidden: e.hidden }
        }
        logger.warn(`[Huitian-daily] ${label} 拉取失败: ${e.message}${again}`)
      }
      if (i < retry) await sleep(delay)
    }
    return { value: null }
  }

  /**
   * @param fn        返回可用值；null 或抛错视为失败
   * @param fallback  fn 重试后仍失败时的备用内容；用了备用内容的图不缓存
   * @param settings  会影响内容的模块设置；日报和摸鱼日历设得一样才共用结果
   * @returns {{ value: any, reason?: string, hidden?: boolean }}
   *   value 为 null 即没拉到；reason 是重试也没用的原因（配置有误等）；hidden 表示应整块不显示
   */
  async function load(label, fn, fallback, settings) {
    const key = memoKey(label, settings)
    const hit = memo.get(key)
    let r = hit && hit.until > Date.now() ? { value: hit.value } : null
    if (!r) {
      let timer
      const run = attempt(label, fn)
      r = await (budget
        ? Promise.race([run, new Promise(done => { timer = setTimeout(done, budget, { value: null }) })])
        : run)
      clearTimeout(timer)
      if (!r.reason) remember(key, r.value, r.value == null ? FAIL_TTL : OK_TTL)
    }
    if (r.value != null) return r
    if (fallback) {
      const value = await Promise.resolve().then(fallback).catch(e => {
        logger.warn(`[Huitian-daily] ${label} 备用内容也失败: ${e.message}`)
        return null
      })
      if (value != null) {
        degraded = true
        return { value }
      }
    }
    if (!r.reason) missing.push(label)
    return r
  }

  return { load, missing, complete: () => !missing.length && !degraded }
}
