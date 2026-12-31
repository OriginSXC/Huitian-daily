import { replyImage } from "../model/lastImage.js"
import { getWeatherImage } from "../model/dataSource.js"
import { localCity } from "../model/blocks.js"

export class HuitianWeather extends plugin {
  constructor() {
    super({
      name: "回天日报-天气",
      priority: 500,
      // 必须带 #：「今天天气」「什么天气」这类闲聊太常见
      rule: [{ reg: "^#\\s*\\S{0,12}?\\s*天气(预报)?$", fnc: "weather" }],
    })
  }

  weather(e) {
    const word = e.msg.replace(/^#\s*/, "").replace(/天气(预报)?$/, "").trim()
    // 「#天气」「#今日天气」用配置里的城市
    const city = /^(今天|今日)?$/.test(word) ? localCity() : word.replace(/(今天|今日)$/, "")
    return replyImage(e, { key: `天气 ${city}`, keep: 6, make: () => getWeatherImage(city), fail: "获取天气失败 QAQ" })
  }
}
