import { replyImage } from "../model/lastImage.js"
import { getDoubanImage } from "../model/dataSource.js"

export class HuitianDouban extends plugin {
  constructor() {
    super({
      name: "回天日报-豆瓣榜",
      priority: 500,
      rule: [{ reg: "^#?豆瓣(一周)?(口碑)?榜单?$", fnc: "douban" }],
    })
  }

  douban(e) {
    return replyImage(e, { key: "豆瓣榜", keep: 8 * 24, make: getDoubanImage, fail: "获取豆瓣榜失败 QAQ" })
  }
}
