import { getMoyuImage, getMoyuMenuImage } from "../model/dataSource.js"
import { setMoyuStyle } from "../model/config.js"
import { MOYU_STYLES, resolveMoyuStyle, currentMoyuStyle } from "../model/moyuText.js"

const STYLE_RULE = "(?:[A-Za-z]{1,12}|[1-4]|全部|全员|全员轮换|混合|克劳德|小克|深度求索|小鲸|鲸鱼|原版|原版手绘|经典)"

export class HuitianMoyu extends plugin {
  constructor() {
    super({
      name: "回天日报-摸鱼日历",
      priority: 500,
      rule: [
        { reg: "^#?摸鱼日历\\s*(?:菜单|[Mm]enu)$", fnc: "menu" },
        { reg: "^#?摸鱼日历\\s*(?:换|切换|设置|设为|使用)\\s*(\\S+)$", fnc: "setStyle" },
        { reg: `^#?摸鱼日历\\s*(?!(?:菜单|[Mm]enu)$)(${STYLE_RULE})$`, fnc: "preview" },
        { reg: "^#?摸鱼日历$", fnc: "moyu" },
      ],
    })
  }

  async send(e, opts) {
    try {
      const img = await getMoyuImage(opts)
      if (img === false) throw new Error("渲染失败")
      await e.reply(img)
    } catch (err) {
      logger.error(`[Huitian-daily] moyu: ${err.stack || err.message}`)
      await e.reply("摸鱼日历生成失败 QAQ")
    }
    return true
  }

  async moyu(e) {
    return this.send(e)
  }

  async preview(e) {
    const token = e.msg.trim().replace(/^#?摸鱼日历\s*/, "")
    const style = resolveMoyuStyle(token)
    if (!style) return false
    return this.send(e, { style })
  }

  async menu(e) {
    try {
      const img = await getMoyuMenuImage()
      if (img === false) throw new Error("渲染失败")
      await e.reply(img)
    } catch (err) {
      logger.warn(`[Huitian-daily] moyu菜单渲染失败，回退文字: ${err.message}`)
      const current = currentMoyuStyle()
      const lines = MOYU_STYLES.map((s, i) => `${i + 1}. ${s.label}${s.key === current ? "（当前）" : ""} - ${s.desc}`)
      await e.reply([
        "📋 摸鱼日历配图菜单",
        ...lines,
        "",
        "发「#摸鱼日历 名字或编号」临时用该画风出一张",
        "发「#摸鱼日历 换 名字或编号」（主人）切换默认画风",
        "也可以在锅巴面板 → 摸鱼日历 → 配图画风里改",
      ].join("\n"))
    }
    return true
  }

  async setStyle(e) {
    const token = e.msg.trim().replace(/^#?摸鱼日历\s*(?:换|切换|设置|设为|使用)\s*/, "")
    const style = resolveMoyuStyle(token)
    if (!style) {
      await e.reply(`不认识的画风：${token}\n可选：${MOYU_STYLES.map((s, i) => `${i + 1} ${s.label}`).join(" / ")}`)
      return true
    }
    if (!e.isMaster) {
      await e.reply(`只有主人可以切换默认画风；想临时看看可以发「#摸鱼日历 ${style}」`)
      return true
    }
    try {
      setMoyuStyle(style)
    } catch (err) {
      logger.error(`[Huitian-daily] 保存画风失败: ${err.stack || err.message}`)
      await e.reply(`保存失败：${err.message}`)
      return true
    }
    const label = MOYU_STYLES.find(s => s.key === style)?.label || style
    await e.reply(`摸鱼日历默认画风已切换为「${label}」，下一次出图和推送即生效`)
    return true
  }
}
