import { getWeatherImage } from "../model/dataSource.js"
import { ModuleError } from "../model/errors.js"

export class HuitianWeather extends plugin {
  constructor() {
    super({
      name: "回天日报-天气",
      priority: 500,
      // 必须带 #：「今天天气」「什么天气」这类闲聊太常见
      rule: [{ reg: "^#\\s*\\S{0,12}?\\s*天气(预报)?$", fnc: "weather" }],
    })
  }

  async weather(e) {
    const city = e.msg.replace(/^#\s*/, "").replace(/天气(预报)?$/, "").trim()
    try {
      // 「#天气」「#今日天气」用配置里的城市
      await e.reply(await getWeatherImage(/^(今天|今日)?$/.test(city) ? undefined : city.replace(/(今天|今日)$/, "")))
    } catch (err) {
      if (err instanceof ModuleError) {
        await e.reply(err.message)
        return true
      }
      logger.error(`[Huitian-daily] weather: ${err.stack || err.message}`)
      await e.reply("获取天气失败 QAQ")
    }
    return true
  }
}
