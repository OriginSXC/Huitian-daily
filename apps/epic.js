import { replyImage } from "../model/lastImage.js"
import { getEpicImage } from "../model/dataSource.js"

export class HuitianEpic extends plugin {
  constructor() {
    super({
      name: "回天日报-Epic",
      priority: 500,
      rule: [{ reg: "^#?epic免费游戏$", fnc: "epic" }],
    })
  }

  epic(e) {
    return replyImage(e, { key: "Epic", keep: 3 * 24, make: getEpicImage, fail: "Epic 免费游戏获取失败 QAQ" })
  }
}
