import { getMoyuImage, getMoyuMenuImage } from "../model/dataSource.js"
import { setMoyuStyle } from "../model/config.js"
import { MOYU_STYLES, currentMoyuStyle, moyuStyleLabel, moyuStyleValue, resolveMoyuStyle } from "../model/moyuText.js"

const STYLE_NAME = "(?:[A-Za-z]{1,12}|[1-6]|全部|全员|全员轮换|混合|克劳德|小克|深度求索|小鲸|鲸鱼|双子|哈基米|谷歌|小白龙|白龙|原版|原版手绘|经典)"
const STYLE_RULE = `${STYLE_NAME}(?:[\\s,，、+＋]+${STYLE_NAME})*`

export class HuitianMoyu extends plugin {
  constructor() {
    super({
      name: "回天日报-摸鱼日历",
      priority: 500,
      rule: [
        { reg: "^#?摸鱼日历\\s*(?:菜单|[Mm]enu)$", fnc: "menu" },
        { reg: "^#?摸鱼日历\\s*(?:换|切换|设置|设为|使用)\\s*(.+)$", fnc: "setStyle" },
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
      const lines = MOYU_STYLES.map((s, i) => `${i + 1}. ${s.label} - ${s.desc}`)
      await e.reply([
        `📋 摸鱼日历配图菜单（当前：${moyuStyleLabel(currentMoyuStyle())}）`,
        ...lines,
        "",
        "发「#摸鱼日历 名字或编号」临时用该画风出一张",
        "发「#摸鱼日历 换 名字或编号」（主人）切换默认画风",
        "可以选几位，用空格隔开，如「#摸鱼日历 换 claude gemini」",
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
      await e.reply(`只有主人可以切换默认画风；想临时看看可以发「#摸鱼日历 ${token}」`)
      return true
    }
    try {
      setMoyuStyle(moyuStyleValue(style))
    } catch (err) {
      logger.error(`[Huitian-daily] 保存画风失败: ${err.stack || err.message}`)
      await e.reply(`保存失败：${err.message}`)
      return true
    }
    await e.reply(`摸鱼日历默认画风已切换为「${moyuStyleLabel(style)}」，下一次出图和推送即生效`)
    return true
  }
}
