/**
 * 薄封装 config/config.js：提供"群订阅增删 + 各模块配置查询"的稳定 API。
 * 命令层和定时任务层都走这里，不直接动 YAML；写盘走 Config.update（保留 config.yaml 注释）。
 */
import Config from "../config/config.js"

const CHANNEL_KEYS = ["report", "moyu", "bangumi", "drama", "variety", "movie"]

/** 读取某模块配置（已经与 default.yaml 深合并） */
export function get(app) {
  return Config.get(app)
}

/** 把当前群号加入某个推送频道 */
export function subscribe(channel, groupId) {
  if (!CHANNEL_KEYS.includes(channel)) throw new Error(`未知推送频道: ${channel}`)
  const user = Config.raw()
  user[channel] = user[channel] || {}
  user[channel].groupList = user[channel].groupList || []
  const gid = String(groupId)
  if (user[channel].groupList.map(String).includes(gid)) return false
  Config.update([[[channel, "groupList"], [...user[channel].groupList.map(String), gid]]])
  return true
}

/** 移除某群对某频道的订阅 */
export function unsubscribe(channel, groupId) {
  if (!CHANNEL_KEYS.includes(channel)) throw new Error(`未知推送频道: ${channel}`)
  const user = Config.raw()
  const list = user?.[channel]?.groupList || []
  const gid = String(groupId)
  const next = list.map(String).filter(g => g !== gid)
  if (next.length === list.length) return false
  Config.update([[[channel, "groupList"], next]])
  return true
}

/** 一次性订阅/退订全部频道 */
export function subscribeAll(groupId) {
  const out = {}
  for (const c of CHANNEL_KEYS) out[c] = subscribe(c, groupId)
  return out
}
export function unsubscribeAll(groupId) {
  const out = {}
  for (const c of CHANNEL_KEYS) out[c] = unsubscribe(c, groupId)
  return out
}

/** 查询一个群在哪些频道开了推送 */
export function statusOf(groupId) {
  const gid = String(groupId)
  const out = {}
  for (const c of CHANNEL_KEYS) {
    const cfg = Config.get(c)
    out[c] = (cfg.groupList || []).map(String).includes(gid)
  }
  return out
}

/** 切换摸鱼日历的默认配图画风（只写 config.yaml） */
export function setMoyuStyle(style) {
  Config.update([[["moyu", "style"], style]])
}

export { CHANNEL_KEYS }
