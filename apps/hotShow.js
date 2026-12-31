import { getHotShowImage } from "../model/dataSource.js"

export class HuitianHotShow extends plugin {
  constructor() {
    super({
      name: "回天日报-热剧综艺",
      priority: 500,
      rule: [{ reg: "^#?今日(热剧|综艺)$", fnc: "hotShow" }],
    })
  }

  async hotShow(e) {
    const isDrama = e.msg.includes("热剧")
    try {
      await e.reply(await getHotShowImage(isDrama ? "drama" : "variety"))
    } catch (err) {
      logger.error(`[Huitian-daily] hotShow: ${err.stack || err.message}`)
      await e.reply(`获取今日${isDrama ? "热剧" : "综艺"}失败 QAQ`)
    }
    return true
  }
}
