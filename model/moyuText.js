import { toLunar } from "./festival.js"

/** 摸鱼日历里跟着日子变的文案；plan 是 holiday.js 的 dayPlan() 给出的今天的安排 */

const pick = arr => arr[Math.floor(Math.random() * arr.length)]

// 清明不适合说「快乐」
const blessing = name => (/清明/.test(name) ? "清明时节，愿你和家人安好" : /端午/.test(name) ? "端午安康" : `${name}快乐`)

const GREETING = {
  holiday: p => p.total < 2 ? `${blessing(p.name)}！今天放假，不用上班。闹钟关掉、工作群静音，好好陪陪家人，也好好陪陪自己。`
    : p.last ? `${p.name}假期最后一天，抓紧享受！想吃的赶紧吃，想睡的赶紧睡，今晚早点休息，别让明天来得太突然。`
    : `${blessing(p.name)}！今天是假期第 ${p.day} 天，一共 ${p.total} 天。闹钟关掉、工作群静音，吃好喝好睡好，上班的事上班再说。`,
  weekend: p => p.makeupNext ? "今天休息，可是明天要调休上班，这个周末只有一天！想吃的赶紧吃，想睡的赶紧睡，今晚早点休息。"
    : p.last ? "周末最后一天，抓紧享受！想吃的赶紧吃，想睡的赶紧睡，今晚早点休息，别让明天来得太突然。"
    : "今天周末，不用上班！闹钟关掉、工作群静音，想睡就睡，想吃就吃，把这周欠自己的都补回来。",
  makeup: p => `今天要调休上班，${p.name}假期就是这么换来的。工作量力而行，多喝水少生气，心里默念：都是为了放假。`,
  eve: p => `明天开始放${p.name}假期啦${p.total > 1 ? `，连休 ${p.total} 天` : ""}！手头的活能交的交，能放的放，行李先收拾起来，人在工位，心已经在路上了。`,
  friday: () => "今天上完班就放周末啦！该收尾的收尾，该放下的放下，再坚持一下，下班铃一响就自由了。",
  normal: () => "工作再忙一定不要忘记休息哦！起身去茶水间，去厕所走走，钱是老板的但命是自己的，祝愿摸鱼人愉快的渡过每一天...",
}

const WORK_FORTUNES = ["今日宜摸鱼，忌认真工作", "摸鱼时记得屏蔽老板，财运+1", "适合带薪拉屎，摸鱼指数拉满", "小心领导突击检查，建议低调摸鱼", "摸鱼虽好，可不要贪杯哦"]
const OFF_FORTUNES = ["今日宜躺平，忌看工作群", "诸事皆宜，唯独不宜加班", "适合睡到自然醒，回笼觉效果加倍", "今日宜吃顿好的，忌打开电脑", "宜出门走走，忌回复「收到」"]
const WORK_ZODIAC = ["灵感爆棚，先摸再说", "摸鱼需谨慎，老板在附近", "适合摸鱼，不宜内卷", "摸鱼效率MAX", "小心摸鱼被抓"]
const OFF_ZODIAC = ["适合躺平，不宜早起", "快乐加倍，烦恼减半", "灵感爆棚，先玩再说", "谁喊加班都别理", "宅家运势MAX"]

const OFF_TIMES = ["10:00 自然醒", "11:30 早午饭一起吃", "14:00 躺着刷手机", "16:00 出门透透气", "19:00 吃顿好的"]
const TIMELINE = {
  off: [...OFF_TIMES, "23:30 假装要早睡"],
  lastOff: [...OFF_TIMES, "22:00 开始舍不得睡"],
  makeup: ["09:00 怀疑今天星期几", "10:30 确认真的要上班", "11:30 上午摸鱼", "14:00 午后犯困", "16:00 默念快放假了", "17:30 准备跑路"],
  eve: p => ["09:00 人到心没到", `10:30 研究${p.kind === "eve" ? "假期" : "周末"}去哪玩`, "11:30 上午摸鱼", "14:00 收拾桌面", "16:00 数着秒等下班", "17:30 准时开溜"],
  normal: ["09:00 伪装上班", "10:30 假装思考", "11:30 上午摸鱼", "14:00 午后犯困", "16:00 深度摸鱼", "17:30 准备跑路"],
}

// 插件自带的配图，都在 resources/moyu 下；上班日另有联网取的摸鱼图（constants.js）
const REST_IMGS = ["rest/capybara", "claude/fishing", "rest/cat", "claude/charge", "rest/frog", "claude/read", "rest/bun", "claude/eat", "rest/girl", "claude/offline", "rest/fish"]
const WORK_IMGS = ["claude/think", "claude/almost", "claude/hide", "claude/full", "claude/water"]
// 彩蛋：每月 14 号换成初版炸毛形象（节日、调休、节前除外）
const EGG_DAY = 14
const EGG_IMGS = { off: "claude/spiky-charge", work: "claude/spiky-full" }
const FESTIVAL_IMGS = [[/元旦/, "rest/yuandan"], [/春节/, "rest/chunjie"], [/清明/, "rest/qingming"], [/劳动/, "rest/laodong"], [/端午/, "rest/duanwu"], [/中秋/, "rest/zhongqiu"], [/国庆/, "rest/guoqing"]]

const at = (arr, n) => arr[n % arr.length]

/** 每天往后数一张，每过一周再多数一张，这样相邻两天、相邻两周的同一天都不重复 */
function turnOf(now) {
  const day = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400e3)
  const week = Math.floor((day + 3) / 7) // 1970-01-01 是周四，+3 让一周从周一算起
  return { week, turn: day + week }
}

/** 假期里节日图和普通休息图隔天换着来（春节按农历数，保证除夕和初一都是节日图） */
function offImg(p, now) {
  const fest = FESTIVAL_IMGS.filter(([re]) => re.test(p.name || "")).map(x => x[1]) // 连放时名字形如"中秋节、国庆节"
  const lunar = fest.includes("rest/chunjie") ? toLunar(now) : null
  const nth = !lunar ? p.day : lunar.getMonth() === 1 ? lunar.getDay() : 1
  if (fest.length && nth % 2 === 1) return at(fest, (nth - 1) / 2)
  return now.getDate() === EGG_DAY && !fest.length ? EGG_IMGS.off : at(REST_IMGS, turnOf(now).turn)
}

/** 上班日的自带图；online 表示今天轮到联网的摸鱼图，自带图只在取不到时顶上 */
function workImg(p, now) {
  const { week, turn } = turnOf(now)
  if (p.kind === "makeup") return { img: "claude/makeup" }
  if (now.getDate() === EGG_DAY && p.kind !== "eve") return { img: EGG_IMGS.work }
  if (p.kind === "eve" || (p.kind === "friday" && week % 2 === 0)) return { img: "claude/leave" }
  return { img: at(WORK_IMGS, turn >> 1), online: turn % 2 === 1 }
}

/** @returns {{ img, imgOnline, greeting, fortune, zodiacQuote, fishLabel, timelineTitle, timeline: string[], countLabel, countNum }} */
export function moyuCopy(p, now = new Date()) {
  const off = p.kind === "holiday" || p.kind === "weekend"
  const own = off ? { img: offImg(p, now) } : workImg(p, now)
  return {
    img: `${own.img}.svg`,
    imgOnline: !!own.online,
    greeting: GREETING[p.kind](p),
    fortune: pick(off ? OFF_FORTUNES : WORK_FORTUNES),
    zodiacQuote: pick(off ? OFF_ZODIAC : WORK_ZODIAC),
    fishLabel: off ? "🛋️ 躺平指数" : "🐟 摸鱼指数",
    timelineTitle: off ? "🔔 今日躺平时间轴" : "🔔 今日摸鱼时间轴",
    timeline: off ? (p.last ? TIMELINE.lastOff : TIMELINE.off) : p.kind === "makeup" ? TIMELINE.makeup : p.kind === "normal" ? TIMELINE.normal : TIMELINE.eve(p),
    countLabel: off ? "距离上班" : p.offName ? `距离${p.offName}` : "距离周末",
    countNum: off ? p.untilWork : p.untilOff,
  }
}
