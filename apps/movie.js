import { replyImage } from "../model/lastImage.js"
import { getWeekMovieImage } from "../model/dataSource.js"

export class HuitianMovie extends plugin {
  constructor() {
    super({
      name: "回天日报-电影",
      priority: 500,
      rule: [{ reg: "^#?(本周|每周|一周)电影$", fnc: "week" }],
    })
  }

  week(e) {
    return replyImage(e, { key: "本周电影", keep: 3 * 24, make: getWeekMovieImage, fail: "获取本周电影失败 QAQ" })
  }
}
