import { LEAGUES } from "../model/constants.js"
import { getLeagueImage } from "../model/dataSource.js"
import { ModuleError } from "../model/errors.js"
import { findLeague } from "../model/leagues.js"

// 英文名不分大小写：NBA → [Nn][Bb][Aa]
const NAMES = Object.values(LEAGUES).flatMap(l => [l.name, ...(l.alias || [])])
  .map(n => n.replace(/[a-z]/gi, c => `[${c.toUpperCase()}${c.toLowerCase()}]`)).join("|")

export class HuitianLeague extends plugin {
  constructor() {
    super({
      name: "回天日报-赛事",
      priority: 500,
      // 必须带 #，免得群里聊球时误触发
      rule: [{ reg: `^#(${NAMES})(联赛)?(赛程|比赛|积分榜?|排名|排行榜?)?$`, fnc: "league" }],
    })
  }

  async league(e) {
    const [, name, , what = ""] = e.msg.match(new RegExp(this.rule[0].reg))
    const parts = /赛程|比赛/.test(what) ? ["matches"] : what ? ["table"] : ["matches", "table"]
    try {
      await e.reply(await getLeagueImage(findLeague(name), parts))
    } catch (err) {
      if (err instanceof ModuleError) {
        await e.reply(err.message)
        return true
      }
      logger.error(`[Huitian-daily] league: ${err.stack || err.message}`)
      await e.reply(`获取${name}数据失败 QAQ`)
    }
    return true
  }
}
