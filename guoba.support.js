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
import { CURRENCIES, DOUBAN_LISTS, LEAGUES, HOT_SOURCES, VARIETY_REGIONS } from "./model/constants.js"
import { MODULES, NEWS_SOURCES, QUOTE_SOURCES, SHARED_SETTINGS, normalizeModules } from "./model/modules.js"
import { MOYU_CHOICES, moyuStyleValue, normalizeMoyuStyle, resolveMoyuStyle } from "./model/moyuText.js"

const pluginRoot = path.dirname(fileURLToPath(import.meta.url))

const RELOAD_TIP = "保存后立即重排定时任务，无需重启；手动改 config.yaml 的 cron/开关则需重启生效"

/* ---------------- schema 小工具 ---------------- */

const divider = label => ({ component: "Divider", label })

/** 之后的配置项归到这一组，锅巴里显示成一个标签页 */
const group = label => ({ component: "SOFT_GROUP_BEGIN", label })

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

const modules = (app, label) => ({
  field: `${app}.modules`, label, component: "Select",
  bottomHelpMessage: "图里显示哪些模块，至少选一个；出图顺序固定。下一次出图即生效，当天已缓存的图也会按新选择重新生成",
  componentProps: {
    mode: "multiple",
    options: MODULES[app].map(([value, text]) => ({ label: text, value })),
    placeholder: "选择要显示的模块",
  },
})

/** 一个推送频道的四项设置 */
const push = (app, when, note = "") => [
  sw(`${app}.isAutoPush`, "定时推送", [note, "总开关，关掉后所有群都不推；开着时只推给下面的群。不影响手动发指令"].filter(Boolean).join("。")),
  cron(`${app}.cron`, "推送时间", when),
  num(`${app}.jitter`, "随机延迟(秒)", "到点后再随机等待 0~N 秒，0 关闭", { max: 3600 }),
  groups(`${app}.groupList`, "推送群"),
]

/** 日报和摸鱼日历都有的模块设置，各存各的；at 是各项的配置路径 */
const blockFields = (at, cityNote = "") => [
  {
    field: at.quote,
    label: "今日一言内容",
    bottomHelpMessage: "可多选，多选时每次出图随机挑一种。发病文学是网络段子，尺度偏大，群里慎用",
    component: "Select",
    componentProps: { mode: "multiple", options: QUOTE_SOURCES.map(([value, label]) => ({ label, value })) },
  },
  {
    field: at.douban,
    label: "豆瓣榜单",
    bottomHelpMessage: "「豆瓣一周口碑榜」模块显示哪些榜。榜单一周才更新一次，选多个就每天轮一个",
    component: "Select",
    componentProps: { mode: "multiple", options: Object.entries(DOUBAN_LISTS).map(([value, { name }]) => ({ label: name, value })) },
  },
  {
    field: at.leagues,
    label: "赛事",
    bottomHelpMessage: "「赛事赛程」模块显示哪些赛事今明两天的比赛，每个赛事最多 5 场",
    component: "Select",
    componentProps: { mode: "multiple", options: Object.entries(LEAGUES).map(([value, { name }]) => ({ label: name, value })) },
  },
  {
    field: at.city,
    label: "城市",
    bottomHelpMessage: ["天气与预报、空气质量、生活指数、油价模块显示哪个城市，填城市或区县名", cityNote].filter(Boolean).join("；"),
    component: "Input",
    componentProps: { placeholder: "上海" },
  },
  {
    field: at.currencies,
    label: "汇率币种",
    bottomHelpMessage: "「今日汇率」模块显示的币种，按选择的顺序排列，建议不超过 5 个",
    component: "Select",
    componentProps: { mode: "multiple", options: Object.entries(CURRENCIES).map(([value, label]) => ({ label: `${label} ${value}`, value })) },
  },
]

/* ---------------- 配置项 ---------------- */

const SCHEMAS = [
  group("日报"),
  ...push("report", "默认每天 08:40"),
  divider("模块"),
  modules("report", "显示哪些模块"),
  {
    field: "hot.source",
    label: "热搜来源",
    bottomHelpMessage: "日报「热搜」模块用哪个平台；不可用时自动退回 B 站",
    component: "Select",
    componentProps: { options: Object.entries(HOT_SOURCES).map(([value, { name }]) => ({ label: name, value })) },
  },
  {
    field: "news.sources",
    label: "资讯来源",
    bottomHelpMessage: "日报「资讯」模块用哪些来源，可多选，每个来源一块；某个来源不可用时用 IT 之家顶上",
    component: "Select",
    componentProps: { mode: "multiple", options: NEWS_SOURCES.map(([value, label]) => ({ label, value })) },
  },
  {
    field: "news.rss_url",
    label: "自定义 RSS 地址",
    bottomHelpMessage: "资讯来源里选了「自定义 RSS」时填写，RSS 和 Atom 都支持",
    component: "Input",
    componentProps: { placeholder: "https://example.com/feed.xml" },
  },
  ...blockFields({ quote: "quote.sources", douban: "douban.lists", leagues: "sports.leagues", city: "local.city", currencies: "market.currencies" }, "「#天气」不写城市时也用这个"),
  divider("指令"),
  sw("command.require_at_bot_in_group", "群内需 @Bot", "开启后群里发「回天日报」必须 @机器人 才响应"),
  divider("出错重试"),
  num("report.fetch_retry", "单模块重试次数", "热搜/60s/IT/动漫/摸鱼 任一模块拉取失败或为空时额外重试的次数，0 关闭", { max: 10 }),
  num("report.fetch_retry_delay_ms", "单模块重试间隔(毫秒)", "每次单模块重试前等待的毫秒数", { step: 500 }),
  num("report.push_retry", "整体重生成轮数", "定时推送时日报仍缺模块，等待后整张重生成的最多轮数，0 = 缺模块也直接发", { max: 10 }),
  num("report.push_retry_delay_ms", "整体重生成间隔(毫秒)", "每轮重生成前等待的毫秒数，给上游恢复时间", { step: 1000 }),

  group("摸鱼日历"),
  ...push("moyu", "默认每天 10:00"),
  divider("配图"),
  {
    field: "moyu.style",
    label: "配图画风",
    bottomHelpMessage: "摸鱼日历用哪些配图，可以多选，选中的轮着出；全选就是全员轮换。每位角色每月有一天彩蛋，只出选中的。原版手绘包含水豚等动物、原版节日图和联网的摸鱼图；四位角色都选上时，节日出四人合照。下一次出图即生效",
    component: "Select",
    componentProps: { mode: "multiple", options: MOYU_CHOICES.map(s => ({ label: s.label, value: s.key })) },
  },
  divider("模块"),
  modules("moyu", "显示哪些模块"),
  ...blockFields({ quote: "moyu.content.quote", douban: "moyu.content.douban", leagues: "moyu.content.leagues", city: "moyu.content.city", currencies: "moyu.content.currencies" }),

  group("番剧"),
  ...push("bangumi", "默认每天 00:05"),
  num("bangumi.min_watching", "最低在看人数", "番组计划上「在看」达到这么多人的才列出，日番、国漫一样；开播两周内的新番不受限制。填 0 全部列出", { max: 100000 }),

  group("热剧和综艺"),
  divider("热剧"),
  ...push("drama", "默认每天 18:00", "只推今天更新的，没有就不推"),
  divider("综艺"),
  ...push("variety", "默认每天 18:05", "只推今天更新的，没有就不推"),
  {
    field: "variety.regions",
    label: "综艺地区",
    bottomHelpMessage: "综艺更新表、今日综艺和推送显示哪些地区。海外的不填 TMDB Key 时只有原名，日本的基本查不到",
    component: "Select",
    componentProps: { mode: "multiple", options: Object.entries(VARIETY_REGIONS).map(([value, label]) => ({ label, value })) },
  },

  group("电影"),
  ...push("movie", "每周一次，默认每周五 12:00"),

  group("出图和清理"),
  num("render.scale", "清晰度倍数", "1~3，可填小数；越大越清晰、文件也越大（日报 1 倍约 350KB，2 倍约 1MB）。下一次出图即生效，当天已缓存的图也会按新倍数重新生成", { min: 1, max: 3, step: 0.5 }),
  {
    field: "render.cover_width",
    label: "封面清晰度",
    bottomHelpMessage: "番剧、热剧、综艺、电影、豆瓣榜、Epic 的封面都按它取最接近的大小；大图拉取失败会自动退回。下一次出图即生效",
    component: "Select",
    componentProps: {
      options: [
        { label: "小（最省流量）", value: 150 },
        { label: "中", value: 200 },
        { label: "大（高清，推荐）", value: 400 },
      ],
    },
  },
  divider("定期清理旧图"),
  sw("cleanup.enable", "启用定期清理", "删掉今天以前生成的图，当天的保留；关掉后旧图会一直占空间"),
  cron("cleanup.cron", "清理时间", "默认每周日 03:00"),

  group("接口和 Key"),
  divider("可选的 Key，不填也能正常使用"),
  {
    field: "api.tmdb_key",
    label: "TMDB Key",
    bottomHelpMessage: "可选，在 themoviedb.org 免费注册后，到「设置 → API」申请，API Key 或 API 读取令牌都行。填了之后综艺更新表更全、写明第几集，海外综艺有中文名；留空不影响查国内综艺",
    component: "InputPassword",
    componentProps: { placeholder: "可留空" },
  },
  {
    field: "api.juhe_oil_key",
    label: "聚合数据·油价 Key",
    bottomHelpMessage: "可选，在聚合数据（juhe.cn）申请「国内油价」接口后填写。60s 和汽油价格网都查不到时才用，比默认的东方财富多 98# 汽油；留空不影响查油价",
    component: "InputPassword",
    componentProps: { placeholder: "可留空" },
  },
  {
    field: "api.juhe_weather_key",
    label: "聚合数据·天气 Key",
    bottomHelpMessage: "可选，在聚合数据申请「天气预报」接口后填写（和油价的 key 不通用）。60s 和腾讯天气都不通时才用；留空不影响查天气",
    component: "InputPassword",
    componentProps: { placeholder: "可留空" },
  },
  {
    field: "api.juhe_football_key",
    label: "聚合数据·足球 Key",
    bottomHelpMessage: "可选，在聚合数据申请「足球联赛」接口后填写。苏超只有它能查到；其它足球联赛在别的来源都不通时才用。留空不影响查其它赛事",
    component: "InputPassword",
    componentProps: { placeholder: "可留空" },
  },
  {
    field: "api.alapi_token",
    label: "ALAPI Token",
    bottomHelpMessage: "预留字段，目前未使用",
    component: "InputPassword",
    componentProps: { placeholder: "可留空" },
  },
  divider("60s 接口"),
  {
    field: "api.six_base",
    label: "60s 接口地址",
    bottomHelpMessage: "60s API 实例根地址（60s/历史上的今天/Epic/油价 都走它），v3、v2 实例都支持。当天已生成的图会命中缓存，改完次日或清缓存后可见",
    component: "Input",
    required: true,
    componentProps: { placeholder: "https://60s.b23.run" },
  },
  {
    field: "api.six_backup",
    label: "60s 备用实例",
    bottomHelpMessage: "主实例不通时从前往后依次尝试；都不通再直接读官方接口。输入地址后回车添加，清空则不用备用实例",
    component: "Select",
    componentProps: { mode: "tags", open: false, placeholder: "https://…" },
  },
  divider("超时"),
  num("api.timeout_ms", "请求超时(毫秒)", "单个接口请求的超时时间", { min: 1000, step: 1000 }),
  num("api.image_timeout_ms", "外链图超时(毫秒)", "渲染前预抓外链图（封面/图标）的单张超时，超时则丢弃该图", { min: 1000, step: 1000 }),
]

const FIELDS = SCHEMAS.filter(s => s.field).map(s => s.field)
const CRON_FIELDS = new Set(SCHEMAS.filter(s => s.component === "EasyCron").map(s => s.field))
const NUMBER_FIELDS = new Set([...SCHEMAS.filter(s => s.component === "InputNumber").map(s => s.field), "render.cover_width"])
/** 摸鱼日历单独的模块设置 → 日报对应的那一项 */
const MOYU_FIELDS = new Map(Object.entries(SHARED_SETTINGS).map(([k, path]) => [`moyu.content.${k}`, path]))
const LIST_FIELDS = new Set([...MOYU_FIELDS].flat().filter(f => !/city$/.test(f)))
const GROUP_FIELDS = new Set(SCHEMAS.filter(s => s.component === "GTags").map(s => s.field))
const MODULE_FIELDS = new Set(["report.modules", "moyu.modules"])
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
  if (MODULE_FIELDS.has(field)) return normalizeModules(field.split(".")[0], value)
  if (LIST_FIELDS.has(field) || field === "variety.regions" || field === "news.sources" || field === "api.six_backup") return Array.isArray(value) ? value.map(String) : []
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
    if (MOYU_FIELDS.has(f) && _.isEmpty(v)) v = _.get(merged, MOYU_FIELDS.get(f)) // 没单独设过的显示日报的
    if (CRON_FIELDS.has(f)) v = quartzToGuoba(v)
    if (f === "moyu.style") v = normalizeMoyuStyle(v)
    if (GROUP_FIELDS.has(f)) v = (v || []).map(String)
    if (MODULE_FIELDS.has(f)) v = normalizeModules(f.split(".")[0], v)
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

    if (f === "moyu.style") {
      const style = resolveMoyuStyle(raw)
      if (!style) { errors.push(raw?.length ? `配图画风不支持：${raw}` : "配图画风至少要选一个"); continue }
      value = moyuStyleValue(style)
    }

    if (CRON_FIELDS.has(f)) {
      const current = _.get(merged, f)
      if (value === quartzToGuoba(current)) value = current // 没改：保留原写法（含 ?）
      else if (value && !cronValid(value)) { errors.push(`${f} 不是有效的 cron：${value}`); continue }
    }
    if (f === "api.six_base" && !/^https?:\/\/\S+$/i.test(value)) {
      errors.push(`api.six_base 必须是 http(s) 地址：${value}`); continue
    }

    if (MODULE_FIELDS.has(f) && !value.length) {
      errors.push(`${f} 至少要选一个模块`); continue
    }

    if ((f === "quote.sources" || MOYU_FIELDS.get(f) === "quote.sources") && !value.length) {
      errors.push(`${MOYU_FIELDS.has(f) ? "摸鱼日历：" : ""}今日一言内容至少要选一个`); continue
    }
    if ((f === "douban.lists" || MOYU_FIELDS.get(f) === "douban.lists") && !value.length) {
      errors.push(`${MOYU_FIELDS.has(f) ? "摸鱼日历：" : ""}豆瓣榜单至少要选一个；不想显示就在模块里去掉`); continue
    }
    if ((f === "sports.leagues" || MOYU_FIELDS.get(f) === "sports.leagues") && !value.length) {
      errors.push(`${MOYU_FIELDS.has(f) ? "摸鱼日历：" : ""}赛事至少要选一个；不想显示就在模块里去掉`); continue
    }
    if ((f === "market.currencies" || MOYU_FIELDS.get(f) === "market.currencies") && !value.length) {
      errors.push(`${MOYU_FIELDS.has(f) ? "摸鱼日历：" : ""}汇率币种至少要选一个；不想显示汇率就在模块里去掉`); continue
    }
    if (f === "hot.source" && !HOT_SOURCES[value]) {
      errors.push(`hot.source 不支持：${value}`); continue
    }
    if (f === "news.sources" && !value.length) {
      errors.push("资讯来源至少要选一个；不想显示就在模块里去掉"); continue
    }
    if (f === "news.rss_url") {
      const src = submitted(data, "news.sources")
      if (value ? !/^https?:\/\/\S+$/i.test(value) : [].concat((src.has ? src.value : merged.news?.sources) || []).includes("rss")) {
        errors.push("资讯来源选了自定义 RSS 时，要填 http(s) 开头的订阅地址"); continue
      }
    }

    if (f === "api.six_backup" && value.some(u => !/^https?:\/\/\S+$/i.test(u))) {
      errors.push("60s 备用实例要填 http(s) 开头的地址"); continue
    }

    if (f === "render.scale" && !(value >= 1 && value <= 3)) {
      errors.push(`render.scale 清晰度倍数只能填 1~3：${value}`); continue
    }

    if (f === "render.cover_width" && ![150, 200, 400].includes(value)) {
      errors.push(`render.cover_width 封面清晰度只能选 150 / 200 / 400：${value}`); continue
    }

    // 模块列表只看选了哪些，写法和顺序不同不算改动
    const same = saved => _.isEqual(MODULE_FIELDS.has(f) ? normalizeModules(f.split(".")[0], saved) : saved, value)
    const inUser = _.has(user, f)
    if (inUser && same(_.get(user, f))) continue
    if (!inUser && MOYU_FIELDS.has(f)) {
      // 没单独设过、又和日报（含这次改动）一样的不写，继续跟着日报；日报这次改了而这边没改的，要写下来才不会跟着变
      const path = MOYU_FIELDS.get(f)
      const changed = entries.find(([k]) => k.join(".") === path)
      if (same(changed ? changed[1] : _.get(merged, path))) continue
      entries.push([f.split("."), value])
      continue
    }
    if (!inUser && same(_.get(def, f))) continue // 等于默认值且原本没覆盖：不写，继续跟随默认
    entries.push([f.split("."), value])
  }

  // 开着定时推送却把 cron 清空，会导致任务静默失效，直接拦下
  for (const app of ["report", "moyu", "bangumi", "drama", "variety", "movie", "cleanup"]) {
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
