import { MIN_YEAR, MAX_YEAR, parseCalendarDate } from "../model/calendar.js"
import { getCalendarImage } from "../model/dataSource.js"

export class HuitianCalendar extends plugin {
  constructor() {
    super({
      name: "回天日报-万年历",
      priority: 500,
      rule: [{ reg: "^#?万年历(\\s*[\\d上下本这今].*)?$", fnc: "calendar" }],
    })
  }

  async calendar(e) {
    const date = parseCalendarDate(e.msg.replace(/^#?万年历/, ""))
    if (!date) {
      await e.reply("没看懂这个日期，可以这样发：#万年历、#万年历 下月、#万年历 2027年2月、#万年历 2027-2-6")
      return true
    }
    if (date.getFullYear() < MIN_YEAR || date.getFullYear() > MAX_YEAR) {
      await e.reply(`万年历只支持 ${MIN_YEAR}～${MAX_YEAR} 年`)
      return true
    }
    try {
      await e.reply(await getCalendarImage(date))
    } catch (err) {
      logger.error(`[Huitian-daily] calendar: ${err.stack || err.message}`)
      await e.reply("万年历生成失败 QAQ")
    }
    return true
  }
}
