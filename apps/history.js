import { replyImage } from "../model/lastImage.js"
import { cstToday } from "../model/time.js"
import { getHistoryImage } from "../model/dataSource.js"

export class HuitianHistory extends plugin {
  constructor() {
    super({
      name: "回天日报-历史上的今天",
      priority: 500,
      rule: [{ reg: "^#?历史上的今天$", fnc: "history" }],
    })
  }

  history(e) {
    // 只有当天的有用，出过的图当天本来就有缓存
    return replyImage(e, { key: `历史 ${cstToday()}`, keep: 24, make: getHistoryImage, fail: "历史上的今天获取失败 QAQ" })
  }
}
