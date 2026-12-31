import { getReportImage, getMoyuImage, getTodayBangumi, getTodayShows } from "../model/dataSource.js"
import { get as cfg } from "../model/config.js"
import { clearCache } from "../model/render.js"

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

async function broadcast(payload, groups, tag) {
  if (!payload || !groups?.length) return
  for (const gid of groups) {
    try {
      await Bot.pickGroup(Number(gid) || gid).sendMsg(payload)
      logger.info(`[Huitian-daily] ${tag} -> ${gid} OK`)
      await sleep(800)
    } catch (err) {
      logger.error(`[Huitian-daily] ${tag} -> ${gid} 失败: ${err.message}`)
    }
  }
}

/**
 * 定时任务定义。task 对象整个进程只建一次并交给 loader 登记，
 * 这样锅巴面板改了 cron / 开关后，reloadSchedule() 能就地改写同一批对象并重排 job。
 */
const TASK_DEFS = [
  { app: "report",  sw: "isAutoPush", name: "回天日报-日报推送",     method: "dailyReport" },
  { app: "moyu",    sw: "isAutoPush", name: "回天日报-摸鱼日历推送", method: "dailyMoyu" },
  { app: "bangumi", sw: "isAutoPush", name: "回天日报-今日番剧推送", method: "dailyBangumi" },
  { app: "drama",   sw: "isAutoPush", name: "回天日报-热剧更新推送", method: "dailyDrama" },
  { app: "variety", sw: "isAutoPush", name: "回天日报-综艺更新推送", method: "dailyVariety" },
  { app: "cleanup", sw: "enable",     name: "回天日报-定期清缓存",   method: "scheduledClean" },
]
// 挂在 globalThis 上：锅巴是另行 import 本文件的，即便模块实例不同也能拿到 loader 登记的那批对象
const REG = Symbol.for("Huitian-daily.pushTasks")

function taskState(def) {
  const c = cfg(def.app)
  const cron = String(c.cron || "").trim()
  return { cron, enabled: c[def.sw] !== false && !!cron }
}

/** 关掉的任务也登记（保证之后能在面板里重新打开），但运行时直接跳过、日志降到 debug */
function makeTasks(self) {
  return TASK_DEFS.map(def => {
    const { cron, enabled } = taskState(def)
    return {
      cron: cron || "0 0 0 1 1 *",        // cron 留空时给个占位，实际被开关拦下
      name: def.name,
      log: enabled ? undefined : false,
      fnc: async () => {
        if (!taskState(def).enabled) return
        return self[def.method]()
      },
      _def: def,
    }
  })
}

/**
 * 按当前配置重排本插件的定时任务（锅巴保存后调用），无需重启。
 * @returns {string[]|null} 每个任务的结果描述；任务尚未登记时返回 null（需重启生效）
 */
export async function reloadSchedule() {
  const TASKS = globalThis[REG]
  if (!TASKS) return null
  const { default: schedule } = await import("node-schedule")
  let loader = null
  try { ({ default: loader } = await import("../../../lib/plugins/loader.js")) } catch {}
  const out = []
  for (const i of TASKS) {
    const { cron, enabled } = taskState(i._def)
    i.job?.cancel?.()
    i.job = null
    i.log = enabled ? undefined : false
    if (!enabled) { out.push(`${i.name}: 已关闭`); continue }
    i.cron = cron
    const spec = cron.split(/\s+/).slice(0, 6).join(" ")
    const label = `${logger.blue(`[${i.name}(${i.cron})]`)}`
    const run = loader?.startTask ? loader.startTask.bind(loader, label, i) : () => i.fnc()
    i.job = schedule.scheduleJob(spec, run)
    out.push(i.job ? `${i.name}: ${cron}` : `${i.name}: cron 无效，未排程`)
  }
  logger.mark(`[Huitian-daily] 定时任务已按新配置重排：${out.join("；")}`)
  return out
}

export class HuitianPush extends plugin {
  constructor() {
    super({
      name: "回天日报-定时推送",
      priority: 500,
      rule: [],
    })
    // loader 每条消息都会 new 一次插件；task 只在首次构造时生成，之后复用同一批对象
    globalThis[REG] ??= makeTasks(this)
    this.task = globalThis[REG]
  }

  async dailyReport() {
    try {
      const c = cfg("report")
      if (c.jitter > 0) await sleep(Math.random() * c.jitter * 1000)

      // 检测兜底：拉到缺模块（B站热点等）就等待后整体重生成，实在不行才发当前结果
      const maxRetry = c.push_retry ?? 3
      const retryDelay = c.push_retry_delay_ms ?? 60_000
      let img, status
      for (let i = 0; i <= maxRetry; i++) {
        status = {}
        img = await getReportImage({ status })
        if (!status.missing?.length) break
        if (i < maxRetry) {
          logger.warn(`[Huitian-daily] 日报缺失模块[${status.missing.join("、")}]，${retryDelay / 1000}s 后第 ${i + 1} 次重试`)
          await sleep(retryDelay)
        } else {
          logger.error(`[Huitian-daily] 日报重试 ${maxRetry} 次后仍缺失[${status.missing.join("、")}]，推送当前结果`)
        }
      }
      await broadcast(img, c.groupList || [], "回天日报")
    } catch (err) { logger.error(`[Huitian-daily] dailyReport: ${err.message}`) }
  }

  async dailyMoyu() {
    try {
      const c = cfg("moyu")
      if (c.jitter > 0) await sleep(Math.random() * c.jitter * 1000)
      const img = await getMoyuImage()
      await broadcast(img, c.groupList || [], "摸鱼日历")
    } catch (err) { logger.error(`[Huitian-daily] dailyMoyu: ${err.message}`) }
  }

  async dailyBangumi() {
    try {
      const c = cfg("bangumi")
      if (c.jitter > 0) await sleep(Math.random() * c.jitter * 1000)
      const img = await getTodayBangumi()
      await broadcast(img, c.groupList || [], "今日番剧")
    } catch (err) { logger.error(`[Huitian-daily] dailyBangumi: ${err.message}`) }
  }

  dailyDrama() { return this.dailyShow("drama", "热剧更新") }
  dailyVariety() { return this.dailyShow("variety", "综艺更新") }

  async dailyShow(kind, name) {
    try {
      const c = cfg(kind)
      if (!c.groupList?.length) return
      if (c.jitter > 0) await sleep(Math.random() * c.jitter * 1000)
      const img = await getTodayShows(kind)
      if (img === null) return logger.info(`[Huitian-daily] 今天没有${name}，不推送`)
      await broadcast(img, c.groupList, name)
    } catch (err) { logger.error(`[Huitian-daily] ${name}推送: ${err.message}`) }
  }

  async scheduledClean() {
    const c = cfg("cleanup")
    const targets = c.targets || ["bangumi", "epic"]
    const stats = {}
    for (const t of targets) stats[t] = clearCache(t)
    logger.info(`[Huitian-daily] 清缓存: ${JSON.stringify(stats)}`)
  }
}
