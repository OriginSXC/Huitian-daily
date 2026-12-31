import { replyImage } from "../model/lastImage.js"
import { getOilImage } from "../model/dataSource.js"

export class HuitianOil extends plugin {
  constructor() {
    super({
      name: "回天日报-油价",
      priority: 500,
      rule: [{ reg: "^#?(.*)今日油价$", fnc: "oil" }],
    })
  }

  oil(e) {
    const region = e.msg?.match(/^#?(.*)今日油价$/)?.[1]?.trim() || undefined
    // 油价十个工作日左右才调一次
    return replyImage(e, { key: `油价 ${region || ""}`, keep: 7 * 24, make: () => getOilImage(region), fail: "获取油价信息失败 QAQ" })
  }
}
