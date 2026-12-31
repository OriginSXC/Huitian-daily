import { getDoubanImage } from "../model/dataSource.js"

export class HuitianDouban extends plugin {
  constructor() {
    super({
      name: "回天日报-豆瓣榜",
      priority: 500,
      rule: [{ reg: "^#?豆瓣(一周)?(口碑)?榜单?$", fnc: "douban" }],
    })
  }

  async douban(e) {
    try {
      await e.reply(await getDoubanImage())
    } catch (err) {
      logger.error(`[Huitian-daily] douban: ${err.stack || err.message}`)
      await e.reply("获取豆瓣榜失败 QAQ")
    }
    return true
  }
}
