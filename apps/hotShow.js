import { replyImage } from "../model/lastImage.js"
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

  send(e, when, getImage) {
    const [kind, name] = e.msg.includes("热剧") ? ["drama", "热剧"] : ["variety", "综艺"]
    return replyImage(e, {
      key: `${when}${name}`, keep: when === "今日" ? 6 : 3 * 24, make: () => getImage(kind),
      fail: `获取${when}${name}失败 QAQ`, empty: `没查到今天更新的${name}，发「本周${name}」看一周更新表`,
    })
  }
}
