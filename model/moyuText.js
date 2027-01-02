import { get as cfg } from "./config.js"
import { foreignFestival, toLunar } from "./festival.js"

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
const REST_BASE = ["rest/capybara", "rest/cat", "rest/frog", "rest/bun", "rest/girl", "rest/fish"]
// 角色配图：每位一个目录，场景的文件名都相同
const PACKS = ["claude", "deepseek", "gemini", "chatgpt"]
const REST_SCENES = ["fishing", "charge", "read", "eat", "offline"]
const WORK_SCENES = ["think", "almost", "hide", "full", "water"]
// 每位角色每月一天的彩蛋，日子取自生日；只出选中的角色，节日、调休、节前除外。nick 和 icon 用在万年历上
const EGGS = {
  claude: { name: "Claude 娘", nick: "小克", icon: "🦀", birthday: [3, 14], off: "claude/spiky-charge", work: "claude/spiky-full" },
  deepseek: { name: "DeepSeek 娘", nick: "小鲸", icon: "🐳", birthday: [7, 17], off: "deepseek/easter-off", work: "deepseek/easter-work" }, // 公司成立日
  gemini: { name: "Gemini 娘", nick: "哈基米", icon: "🌟", birthday: [12, 6], off: "gemini/easter-off", work: "gemini/easter-work" },
  chatgpt: { name: "ChatGPT 娘", nick: "小白龙", icon: "🐲", birthday: [11, 30], off: "chatgpt/easter-off", work: "chatgpt/easter-work" }, // 发布日
}
// 节日图有两套：festival/ 是四位角色的合照，rest/ 是原版手绘，文件名相同。数字是合照有几张，第二张起叫「名字-2」
const FESTIVALS = [[/元旦/, "yuandan", 1], [/春节/, "chunjie", 5], [/清明/, "qingming", 1], [/劳动/, "laodong", 3], [/端午/, "duanwu", 1], [/中秋/, "zhongqiu", 1], [/国庆/, "guoqing", 4]]

const at = (arr, n) => arr[((n % arr.length) + arr.length) % arr.length]

// 画风在程序里一律用数组表示选了哪几项，如 ["claude", "classic"]；classic 是原版手绘和联网的摸鱼图
const packsOf = style => PACKS.filter(k => style.includes(k))

const festivalsIn = name => FESTIVALS.filter(([re]) => re.test(name || "")) // 连放时名字形如"中秋节、国庆节"

/** 能用的节日图：选全四位角色时用合照，选了原版手绘时用原版，都选就两种换着出；都不满足时没有 */
function festivalImgs(name, style) {
  const all = packsOf(style).length === PACKS.length, classic = style.includes("classic")
  return festivalsIn(name).flatMap(([, n, count]) => {
    const group = all ? Array.from({ length: count }, (_, i) => `festival/${n}${i ? `-${i + 1}` : ""}`) : []
    if (!classic) return group
    return group.length ? group.flatMap(g => [g, `rest/${n}`]) : [`rest/${n}`]
  })
}

/** 假期里该出第几张（从 0 起）：春节从除夕数起，第一张是除夕、第二张是初一，不管假期从哪天开始 */
function festivalTurn(p, now) {
  if (!/春节/.test(p.name)) return p.day - 1
  const lunar = n => toLunar(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n))
  if (lunar(0).getMonth() === 1) return lunar(0).getDay()
  let toEve = 0
  while (toEve < 10 && lunar(toEve + 1).getMonth() !== 1) toEve++
  return -toEve
}

/** 不放假的节日当天用的合照（元宵、七夕和国外的节日），要选全四位角色；放假和节前让位，调休时文案已经说了要上班，图仍用节日的 */
function funDayImg(p, now, style) {
  if (["holiday", "eve"].includes(p.kind) || packsOf(style).length !== PACKS.length) return undefined
  const lunar = toLunar(now)
  const key = { "1-15": "yuanxiao", "7-7": "qixi" }[`${lunar.getMonth()}-${lunar.getDay()}`] || foreignFestival(now)?.key
  return key && `festival/${key}`
}

/** 这天出谁的彩蛋：只看选中的角色，放假、调休、节前和不放假的节日让位；没有则返回 undefined */
export function eggOf(p, now, style = currentMoyuStyle()) {
  if (p.kind === "makeup" || p.kind === "eve" || (p.kind === "holiday" && festivalsIn(p.name).length) || funDayImg(p, now, style)) return undefined
  return packsOf(style).map(k => EGGS[k]).find(egg => egg.birthday[1] === now.getDate())
}

/** 这天是选中的哪位角色的生日 */
export const birthdayOf = (now, style = currentMoyuStyle()) =>
  packsOf(style).map(k => EGGS[k]).find(({ birthday: [m, d] }) => m === now.getMonth() + 1 && d === now.getDate())

/** 摸鱼日历可选的配图画风；key 写进配置 moyu.style，也用于指令参数。除 all 以外可以多选 */
export const MOYU_STYLES = [
  { key: "all", label: "全员轮换", desc: "四位娘和原版手绘一起轮换，每位的彩蛋都会出现", samples: ["claude/read", "chatgpt/eat"] },
  { key: "claude", label: "Claude 娘", desc: "橙色长卷发、大花和黑蝴蝶结、黑橙白长裙，带着小螃蟹 Clawd", samples: ["claude/think", "claude/fishing"] },
  { key: "deepseek", label: "DeepSeek 娘", desc: "蓝色渐变长卷发、鲸鱼鳍耳和尾巴的女仆，抱着小鲸鱼", samples: ["deepseek/think", "deepseek/fishing"] },
  { key: "gemini", label: "Gemini 娘", desc: "蓝紫渐变长卷发、异色瞳的哈基米猫娘，带着小星星", samples: ["gemini/think", "gemini/eat"] },
  { key: "chatgpt", label: "ChatGPT 娘", desc: "白发龙角、稳稳接住你的小白龙，带着小龙崽", samples: ["chatgpt/think", "chatgpt/leave"] },
  { key: "classic", label: "原版手绘", desc: "水豚、猫、青蛙、白团子、女孩和小鱼，上班日是联网的摸鱼图", samples: ["rest/capybara", "rest/fish"] },
]
const STYLE_ALIAS = new Map(Object.entries({
  all: "all", mix: "all", random: "all", 全部: "all", 全员: "all", 全员轮换: "all", 混合: "all", 1: "all",
  claude: "claude", 克劳德: "claude", 小克: "claude", 2: "claude",
  deepseek: "deepseek", ds: "deepseek", 深度求索: "deepseek", 小鲸: "deepseek", 鲸鱼: "deepseek", 3: "deepseek",
  gemini: "gemini", 双子: "gemini", 哈基米: "gemini", 谷歌: "gemini", 4: "gemini",
  chatgpt: "chatgpt", gpt: "chatgpt", openai: "chatgpt", 小白龙: "chatgpt", 白龙: "chatgpt", 5: "chatgpt",
  classic: "classic", 原版: "classic", 原版手绘: "classic", 经典: "classic", 6: "classic",
}))

/** 能单独勾选的几项，all 就是全选 */
export const MOYU_CHOICES = MOYU_STYLES.filter(s => s.key !== "all")
const EVERY = MOYU_CHOICES.map(s => s.key)

/** 名字、编号或它们的列表（空格、逗号、加号隔开，也可以是数组）→ 选中的 key；有一个认不出就返回 null */
export function resolveMoyuStyle(value) {
  const names = [value ?? ""].flat().flatMap(v => String(v).split(/[\s,，、+＋]+/)).filter(Boolean)
  const keys = names.map(n => STYLE_ALIAS.get(n) || STYLE_ALIAS.get(n.toLowerCase()))
  if (!keys.length || keys.some(k => !k)) return null
  return keys.includes("all") ? EVERY : EVERY.filter(k => keys.includes(k))
}

/** 配置里的值认不出时退回默认的全员轮换 */
export const normalizeMoyuStyle = value => resolveMoyuStyle(value) || EVERY

export const currentMoyuStyle = () => normalizeMoyuStyle(cfg("moyu").style)

/** 写进配置的样子：全选写 all（以后加了新角色也会跟着轮换），只选一项写字符串 */
export const moyuStyleValue = style => (style.length === EVERY.length ? "all" : style.length === 1 ? style[0] : style)

export const moyuStyleLabel = style => (style.length === EVERY.length ? "全员轮换" : MOYU_CHOICES.filter(s => style.includes(s.key)).map(s => s.label).join(" + "))

/** 每天往后数一张，每过一周再多数一张，这样相邻两天、相邻两周的同一天都不重复 */
function turnOf(now) {
  const day = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400e3)
  const week = Math.floor((day + 3) / 7) // 1970-01-01 是周四，+3 让一周从周一算起
  return { week, turn: day + week }
}

/** 休息日的轮换表：每轮给选中的各放一张，相邻两天场景不同 */
function restList(style) {
  const packs = packsOf(style)
  const rounds = style.includes("classic") ? REST_BASE : REST_SCENES
  return rounds.flatMap((img, i) => [
    ...(style.includes("classic") ? [img] : []),
    ...(i < REST_SCENES.length ? packs.map((k, j) => `${k}/${at(REST_SCENES, i + j)}`) : []),
  ])
}

/** 假期里每天都出节日图，一天换一张；没有能用的节日图时和周末一样轮换 */
function offImg(p, now, style) {
  const imgs = festivalImgs(p.name, style)
  if (imgs.length) return at(imgs, festivalTurn(p, now))
  return funDayImg(p, now, style) || eggOf(p, now, style)?.off || at(restList(style), turnOf(now).turn)
}

/** 上班日的自带图；online 表示今天轮到联网的摸鱼图，自带图只在取不到时顶上 */
function workImg(p, now, style) {
  const { week, turn } = turnOf(now)
  const packs = packsOf(style)
  if (!packs.length) return { img: at(REST_BASE, turn >> 1), online: true }
  const fun = funDayImg(p, now, style)
  if (fun) return { img: fun }
  if (p.kind === "makeup") return { img: `${at(packs, week)}/makeup` }
  const egg = eggOf(p, now, style)
  if (egg) return { img: egg.work }
  if (p.kind === "eve") return { img: `${at(packs, week)}/leave` }
  if (p.kind === "friday" && week % 2 === 0) return { img: `${at(packs, week >> 1)}/leave` }
  // 选中的角色轮着来，选了原版手绘时再加上联网的摸鱼图；全选时正好一周五个上班日各出一种
  const list = style.includes("classic") ? ["online", ...packs] : packs
  const k = Math.floor(turn / list.length), who = list[turn % list.length]
  const scene = at(WORK_SCENES, k + turn % list.length)
  return who === "online" ? { img: `${at(packs, k)}/${scene}`, online: true } : { img: `${who}/${scene}` }
}

/** @returns {{ img, imgOnline, greeting, fortune, zodiacQuote, fishLabel, timelineTitle, timeline: string[], countLabel, countNum }} */
export function moyuCopy(p, now = new Date(), style = currentMoyuStyle()) {
  style = normalizeMoyuStyle(style)
  const off = p.kind === "holiday" || p.kind === "weekend"
  const own = off ? { img: offImg(p, now, style) } : workImg(p, now, style)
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
