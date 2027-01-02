import path from "node:path"
import { render } from "../model/render.js"
import { scheduleItems } from "../model/scheduleText.js"
import { VERSION } from "../model/version.js"

const PLUGIN_ROOT = path.resolve("./plugins/Huitian-daily")
const PAIMON_URL = `file://${path.join(PLUGIN_ROOT, "resources/huitian_daily/res/image/paimon.jpg")}`

const SECTIONS = [
  {
    title: "📷 图文生成",
    color: "#5b6ec9",
    items: [
      { cmd: "回天日报",        desc: "今日完整日报：摸鱼/热搜/新番/60s/资讯/Epic/金价/汇率/一言（模块可选；首次较慢，缓存到当日）" },
      { cmd: "60s早报",         desc: "直接转发官方早报海报" },
      { cmd: "今日番剧",        desc: "今天更新的日番和国漫，按在看人数排，带评分和播出平台" },
      { cmd: "每日番剧 / 本周番剧 / 每周番剧", desc: "一周番剧总览（4×7 网格）" },
      { cmd: "摸鱼日历",        desc: "今日摸鱼指数海报，含万年历和历史上的今天（模块可选；配图画风可切换）" },
      { cmd: "摸鱼日历菜单",    desc: "查看摸鱼日历配图画风：Claude / DeepSeek / Gemini / ChatGPT 娘和原版手绘，带示例图" },
      { cmd: "摸鱼日历 [画风]", desc: "按指定画风临时出一张，如「摸鱼日历 deepseek」；主人加「换」可改默认，如「摸鱼日历 换 deepseek」" },
      { cmd: "万年历 [日期]",    desc: "月历 + 农历/节气/放假调休/宜忌；如「万年历 下月」「万年历 2027-2-6」" },
      { cmd: "历史上的今天",    desc: "时间线 + 卡片：出生/事件/逝世" },
      { cmd: "epic免费游戏",    desc: "Epic 当前及即将到来的免费游戏" },
      { cmd: "<地区>今日油价",  desc: "如「上海今日油价」；不带地区给主要省市" },
      { cmd: "今日热剧 / 今日综艺", desc: "今天更新的剧（第几集）和综艺，带封面、评分和播出平台" },
      { cmd: "每日 / 本周 / 每周 + 热剧 / 综艺", desc: "一周更新表：每天更新哪些剧、哪几集（综艺没有集数）" },
      { cmd: "本周电影",        desc: "本周上映、下周上映和正在热映的电影，带封面、评分、想看人数和上映日期" },
      { cmd: "豆瓣榜",          desc: "豆瓣一周口碑：电影/剧集/综艺各前 5 名，带封面" },
      { cmd: "#英超 / #NBA赛程 / #CBA排名", desc: "近期赛程和排名；支持五大联赛、中超、中甲、苏超、NBA、CBA、棒球、冰球、橄榄球；须带 #" },
      { cmd: "#<城市>天气",     desc: "如「#上海天气」：天气预报、空气质量、生活指数；须带 #，不写城市用配置里的" },
    ],
  },
  {
    title: "💬 文本指令",
    color: "#10b981",
    items: [
      { cmd: "每日一言",        desc: "随机一条 hitokoto" },
      { cmd: "日报帮助",        desc: "查看本帮助" },
    ],
  },
  {
    title: "🔔 推送订阅（群主/管理员/主人）",
    color: "#f59e0b",
    items: [
      { cmd: "日报推送开启",          desc: "本群订阅全部自动推送" },
      { cmd: "日报推送开启 日报/摸鱼/番剧/热剧/综艺/电影", desc: "只订阅指定单项" },
      { cmd: "日报推送关闭 [日报|摸鱼|番剧|热剧|综艺|电影]", desc: "退订；不带参数 = 退订全部" },
      { cmd: "日报推送状态",          desc: "查看本群各项订阅状态" },
    ],
  },
]

// 定时任务那一栏每次按当前配置现算（锅巴面板 / config.yaml 改了时间，这里同步变）
function scheduleSection() {
  return { title: "⏰ 定时推送（按当前配置）", color: "#8b5cf6", items: scheduleItems() }
}

export class HuitianHelp extends plugin {
  constructor() {
    super({
      name: "回天日报-帮助",
      priority: 500,
      rule: [{ reg: "^#?日报帮助$", fnc: "help" }],
    })
  }

  async help(e) {
    const sections = [...SECTIONS, scheduleSection()]
    try {
      const img = await render("help", {
        version: VERSION,
        author: "回天一梦",
        paimon_src: PAIMON_URL,
        sections,
        schedule_lines: sections.at(-1).items.filter(i => i.cmd !== "—"), // 底注「定时任务：N 项」只数开着的
      })
      if (img) { await e.reply(img); return true }
    } catch (err) {
      logger.warn(`[Huitian-daily] help 图片渲染失败，回退文字: ${err.message}`)
    }
    // fallback：纯文本
    const lines = ["🗞️ 回天日报 指令清单（# 前缀可选）"]
    for (const s of sections) {
      lines.push("", s.title)
      for (const it of s.items) lines.push(`· ${it.cmd}  —  ${it.desc}`)
    }
    await e.reply(lines.join("\n"))
    return true
  }
}
