/**
 * 锅巴面板（Guoba-Plugin）支持
 * https://github.com/guoba-yunzai/guoba-plugin
 *
 * 配置分层与插件本体一致：config/default.yaml（随仓库、只读）+ config/config.yaml（用户覆盖）。
 * 面板读取的是两者合并后的结果；保存时只写 config.yaml，且只写入
 * 「config.yaml 里已有的字段」或「与默认值不同的字段」，其余字段继续跟随 default.yaml。
 */
import path from "node:path"
import { fileURLToPath } from "node:url"
import _ from "lodash"
import schedule from "node-schedule"
import Config from "./config/config.js"
import { reloadSchedule } from "./apps/push.js"

const pluginRoot = path.dirname(fileURLToPath(import.meta.url))

const CACHE_OPTIONS = [
  { label: "番剧 (bangumi)", value: "bangumi" },
  { label: "Epic 免费游戏 (epic)", value: "epic" },
  { label: "历史上的今天 (history)", value: "history" },
  { label: "回天日报 (huitian_daily)", value: "huitian_daily" },
  { label: "摸鱼日历 (moyu)", value: "moyu" },
]

const RELOAD_TIP = "保存后立即重排定时任务，无需重启；手动改 config.yaml 的 cron/开关则需重启生效"

/* ---------------- schema 小工具 ---------------- */

const divider = label => ({ component: "Divider", label })

const sw = (field, label, bottomHelpMessage = "") => ({
  field, label, bottomHelpMessage, component: "Switch",
})

const cron = (field, label, bottomHelpMessage = "") => ({
  field, label, component: "EasyCron",
  bottomHelpMessage: [bottomHelpMessage, RELOAD_TIP].filter(Boolean).join("。"),
  componentProps: { placeholder: "秒 分 时 日 月 周，如 0 40 8 * * *" },
})

const num = (field, label, bottomHelpMessage = "", props = {}) => ({
  field, label, bottomHelpMessage, component: "InputNumber",
  componentProps: { min: 0, ...props },
})

const groups = (field, label) => ({
  field, label, component: "GTags",
  bottomHelpMessage: "推送目标群号，回车添加。群内发「日报推送开启/关闭」也会改这里；即时生效",
  componentProps: {
    placeholder: "请输入群号",
    allowAdd: true,
    allowDel: true,
    showPrompt: true,
    promptProps: { content: "添加推送群号", okText: "添加", rules: [{ required: true, message: "群号不能为空" }] },
  },
})

/* ---------------- 配置项 ---------------- */

const SCHEMAS = [
  divider("回天日报推送（聚合日报）"),
  sw("report.isAutoPush", "定时推送", "关闭后不再定时推送日报（手动「回天日报」不受影响）"),
  cron("report.cron", "推送时间", "默认每天 08:40"),
  num("report.jitter", "随机延迟(秒)", "到点后再随机等待 0~N 秒再生成，0 关闭", { max: 3600 }),
  groups("report.groupList", "推送群"),
  num("report.fetch_retry", "单模块重试次数", "B站热点/60s/IT/动漫/摸鱼 任一模块拉取失败或为空时额外重试的次数，0 关闭", { max: 10 }),
  num("report.fetch_retry_delay_ms", "单模块重试间隔(毫秒)", "每次单模块重试前等待的毫秒数", { step: 500 }),
  num("report.push_retry", "整体重生成轮数", "定时推送时日报仍缺模块，等待后整张重生成的最多轮数，0 = 缺模块也直接发", { max: 10 }),
  num("report.push_retry_delay_ms", "整体重生成间隔(毫秒)", "每轮重生成前等待的毫秒数，给上游恢复时间", { step: 1000 }),

  divider("摸鱼日历推送"),
  sw("moyu.isAutoPush", "定时推送"),
  cron("moyu.cron", "推送时间", "默认每天 10:00"),
  num("moyu.jitter", "随机延迟(秒)", "到点后再随机等待 0~N 秒，0 关闭", { max: 3600 }),
  groups("moyu.groupList", "推送群"),

  divider("今日番剧推送"),
  sw("bangumi.isAutoPush", "定时推送"),
  cron("bangumi.cron", "推送时间", "默认每天 00:05"),
  num("bangumi.jitter", "随机延迟(秒)", "到点后再随机等待 0~N 秒，0 关闭", { max: 3600 }),
  groups("bangumi.groupList", "推送群"),

  divider("定期清理缓存"),
  sw("cleanup.enable", "启用定期清理"),
  cron("cleanup.cron", "清理时间", "默认每周日 03:00"),
  {
    field: "cleanup.targets",
    label: "清理范围",
    bottomHelpMessage: "要清空的图片缓存目录；未勾选的按天缓存保留",
    component: "Select",
    componentProps: { mode: "multiple", options: CACHE_OPTIONS, placeholder: "选择要清理的缓存" },
  },

  divider("出图清晰度"),
  num("render.scale", "清晰度倍数", "1~3，可填小数；越大越清晰、文件也越大（日报 1 倍约 350KB，2 倍约 1MB）。下一次出图即生效，当天已缓存的图也会按新倍数重新生成", { min: 1, max: 3, step: 0.5 }),

  {
    field: "render.cover_width",
    label: "番剧封面清晰度",
    bottomHelpMessage: "日报「今日新番」和番剧图里封面的原图宽度；高清档拉取失败会自动退回小图。下一次出图即生效",
    component: "Select",
    componentProps: {
      options: [
        { label: "150px（小图，最省流量）", value: 150 },
        { label: "200px", value: 200 },
        { label: "400px（高清，推荐）", value: 400 },
      ],
    },
  },

  divider("外部接口"),
  {
    field: "api.six_base",
    label: "60s 接口地址",
    bottomHelpMessage: "60s API 实例根地址（60s/摸鱼/油价/Epic/历史上的今天/B站热点 都走它）。当天已生成的图会命中缓存，改完次日或清缓存后可见",
    component: "Input",
    required: true,
    componentProps: { placeholder: "https://60s.crystelf.top" },
  },
  {
    field: "api.alapi_token",
    label: "ALAPI Token",
    bottomHelpMessage: "预留字段，目前未使用",
    component: "InputPassword",
    componentProps: { placeholder: "可留空" },
  },
  num("api.timeout_ms", "请求超时(毫秒)", "单个接口请求的超时时间", { min: 1000, step: 1000 }),
  num("api.image_timeout_ms", "外链图超时(毫秒)", "渲染前预抓外链图（封面/图标）的单张超时，超时则丢弃该图", { min: 1000, step: 1000 }),

  divider("指令行为"),
  sw("command.require_at_bot_in_group", "群内需 @Bot", "开启后群里发「回天日报」必须 @机器人 才响应"),
]

const FIELDS = SCHEMAS.filter(s => s.field).map(s => s.field)
const CRON_FIELDS = new Set(SCHEMAS.filter(s => s.component === "EasyCron").map(s => s.field))
const NUMBER_FIELDS = new Set([...SCHEMAS.filter(s => s.component === "InputNumber").map(s => s.field), "render.cover_width"])
const GROUP_FIELDS = new Set(SCHEMAS.filter(s => s.component === "GTags").map(s => s.field))
const BOOL_FIELDS = new Set(SCHEMAS.filter(s => s.component === "Switch").map(s => s.field))

/* ---------------- 读写转换 ---------------- */

/** node-schedule 认 `?`，但锅巴的 EasyCron 不认，展示时换成等价的 `*` */
const quartzToGuoba = v => String(v ?? "").trim().split(/\s+/).filter(Boolean)
  .map(p => (p === "?" ? "*" : p)).join(" ")

const cronValid = expr => {
  const spec = expr.split(/\s+/).slice(0, 6).join(" ")
  try {
    const job = schedule.scheduleJob(spec, () => {})
    if (!job) return false
    job.cancel()
    return true
  } catch { return false }
}

/** 锅巴提交的是 { 'report.cron': '...' } 这种扁平键，也兼容嵌套对象 */
function submitted(data, field) {
  if (Object.prototype.hasOwnProperty.call(data, field)) return { has: true, value: data[field] }
  const value = _.get(data, field)
  return { has: value !== undefined, value }
}

function normalize(field, value) {
  if (GROUP_FIELDS.has(field)) {
    const list = Array.isArray(value) ? value : String(value ?? "").split(/[,，\s]+/)
    return [...new Set(list.map(v => String(v).trim()).filter(Boolean))]
  }
  if (field === "cleanup.targets") return Array.isArray(value) ? value.map(String) : []
  if (NUMBER_FIELDS.has(field)) {
    const n = Number(value)
    return Number.isFinite(n) && value !== "" && value !== null ? n : undefined
  }
  if (BOOL_FIELDS.has(field)) return value === true || value === "true"
  if (CRON_FIELDS.has(field)) return String(value ?? "").trim()
  return value == null ? "" : String(value).trim()
}

export function getConfigData() {
  const merged = Config.get()
  const out = {}
  for (const f of FIELDS) {
    let v = _.get(merged, f)
    if (CRON_FIELDS.has(f)) v = quartzToGuoba(v)
    if (GROUP_FIELDS.has(f)) v = (v || []).map(String)
    _.set(out, f, v)
  }
  return out
}

/** 把面板提交的数据算成要写进 config.yaml 的条目；有错误时返回 errors，不写盘 */
export function planUpdate(data = {}) {
  const def = Config.defaults()
  const user = Config.raw()
  const merged = Config.get()
  const entries = []
  const errors = []

  for (const f of FIELDS) {
    const { has, value: raw } = submitted(data, f)
    if (!has) continue
    let value = normalize(f, raw)
    if (value === undefined) continue

    if (CRON_FIELDS.has(f)) {
      const current = _.get(merged, f)
      if (value === quartzToGuoba(current)) value = current // 没改：保留原写法（含 ?）
      else if (value && !cronValid(value)) { errors.push(`${f} 不是有效的 cron：${value}`); continue }
    }
    if (f === "api.six_base" && !/^https?:\/\/\S+$/i.test(value)) {
      errors.push(`api.six_base 必须是 http(s) 地址：${value}`); continue
    }

    if (f === "render.scale" && !(value >= 1 && value <= 3)) {
      errors.push(`render.scale 清晰度倍数只能填 1~3：${value}`); continue
    }

    if (f === "render.cover_width" && ![150, 200, 400].includes(value)) {
      errors.push(`render.cover_width 番剧封面清晰度只能选 150 / 200 / 400：${value}`); continue
    }

    const inUser = _.has(user, f)
    if (inUser && _.isEqual(_.get(user, f), value)) continue
    if (!inUser && _.isEqual(_.get(def, f), value)) continue // 等于默认值且原本没覆盖：不写，继续跟随默认
    entries.push([f.split("."), value])
  }

  // 开着定时推送却把 cron 清空，会导致任务静默失效，直接拦下
  for (const app of ["report", "moyu", "bangumi", "cleanup"]) {
    const swKey = app === "cleanup" ? "enable" : "isAutoPush"
    const next = _.cloneDeep(merged)
    for (const [k, v] of entries) _.set(next, k, v)
    if (next[app]?.[swKey] !== false && !String(next[app]?.cron ?? "").trim()) {
      errors.push(`${app}.cron 为空，但该任务处于开启状态`)
    }
  }
  return { entries, errors }
}

export function supportGuoba() {
  return {
    pluginInfo: {
      name: "Huitian-daily",
      title: "回天日报",
      author: "@OriginSXC",
      authorLink: "https://github.com/OriginSXC",
      link: "https://github.com/OriginSXC/Huitian-daily",
      isV3: true,
      isV2: false,
      showInMenu: "auto",
      description: "60s 读世界 / Bangumi 番剧 / 摸鱼日历 / 历史上的今天 / Epic 免费游戏 / 油价，支持定时推送",
      icon: "mdi:newspaper-variant-outline",
      iconColor: "#5b6ec9",
      iconPath: path.join(pluginRoot, "resources/huitian_daily/res/image/paimon.jpg"),
    },
    configInfo: {
      schemas: SCHEMAS,
      getConfigData,
      async setConfigData(data, { Result }) {
        try {
          const { entries, errors } = planUpdate(data)
          if (errors.length) return Result.error(`保存失败：${errors.join("；")}`)
          if (!entries.length) return Result.ok({}, "配置无变化")
          Config.update(entries)
          const touchedSchedule = entries.some(([k]) => k[1] === "cron" || ["isAutoPush", "enable"].includes(k[1]))
          if (!touchedSchedule) return Result.ok({}, "保存成功")
          const res = await reloadSchedule()
          return Result.ok({}, res ? "保存成功，定时任务已按新时间重排" : "保存成功，定时任务需重启后生效")
        } catch (err) {
          logger.error(`[Huitian-daily] 锅巴保存配置失败: ${err.stack || err.message}`)
          return Result.error(`保存失败：${err.message}`)
        }
      },
    },
  }
}
