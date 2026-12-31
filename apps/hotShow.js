import { getTodayShows, getWeekShows } from "../model/dataSource.js"

export class HuitianHotShow extends plugin {
  constructor() {
    super({
      name: "回天日报-热剧综艺",
      priority: 500,
      rule: [
        { reg: "^#?今日(热剧|综艺)$", fnc: "today" },
        { reg: "^#?(每日|本周|每周)(热剧|综艺)$", fnc: "week" },
      ],
    })
  }

  today(e) { return this.send(e, "今日", getTodayShows) }

  week(e) { return this.send(e, "一周", getWeekShows) }

  async send(e, when, getImage) {
    const [kind, name] = e.msg.includes("热剧") ? ["drama", "热剧"] : ["variety", "综艺"]
    try {
      const img = await getImage(kind)
      if (img === false) throw new Error("渲染失败")
      await e.reply(img ?? `今天没有${name}更新，发「本周${name}」看一周更新表`)
    } catch (err) {
      logger.error(`[Huitian-daily] ${when}${name}: ${err.stack || err.message}`)
      await e.reply(`获取${when}${name}失败 QAQ`)
    }
    return true
  }
}
