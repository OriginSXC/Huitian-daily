import { LEAGUES } from "./constants.js"
import { ModuleError } from "./errors.js"
import * as http from "./http.js"
import { juheGet, juheKey } from "./juhe.js"
import { firstOf } from "./sources.js"
import { teamName } from "./teamNames.js"
import { cstTime, cstToday } from "./time.js"

/**
 * 各项赛事的赛程和排名。每个联赛按 constants.js 里填了哪些来源编号，依次尝试对应的来源。
 *
 * 比赛：{ time 北京时间, left, leftLogo, leftScore, right, rightLogo, rightScore, status, note? }，没开始时比分为 null
 * 排名：[{ name 分组名, rows: [{ rank, team, logo, cells, zone, color }] }]，cells 对应 columns(联赛) 的各列
 */

const DQD = "https://sport-data.dongqiudi.com/soccer/biz/data"
const headers = { "User-Agent": http.UA }
const TIMEOUT = 8_000 // 多数联赛有备用来源，某家慢了就早点换，别让人干等
const getJson = (url, opts) => http.getJson(url, { timeout: TIMEOUT, ...opts })
const getBuffer = (url, opts) => http.getBuffer(url, { timeout: TIMEOUT, ...opts })
const num = v => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v))

const cache = new Map() // key → { until, promise }
function cached(key, ttl, fn) {
  const hit = cache.get(key)
  if (hit && hit.until > Date.now()) return hit.promise
  const entry = { until: Date.now() + ttl, promise: fn() }
  cache.set(key, entry)
  entry.promise.catch(() => { if (cache.get(key) === entry) cache.delete(key) })
  return entry.promise
}

/* ---------------- 列 ---------------- */

const COLUMNS = {
  soccer: ["赛", "胜", "平", "负", "进/失", "净胜", "积分"],
  record: ["胜", "负", "胜率", "胜差"],
  cba:    ["胜", "负", "胜率", "积分"],
  nfl:    ["胜", "负", "平", "胜率"],
  nhl:    ["赛", "胜", "负", "加时负", "积分"],
}
export const columns = lg => COLUMNS[lg.table || "soccer"]

const soccerCells = ({ played, win, draw, lose, gf, ga, points }) => {
  const known = gf != null && ga != null
  return [played, win, draw, lose, known ? `${gf}/${ga}` : "—", known ? `${gf > ga ? "+" : ""}${gf - ga}` : "—", points]
}
const percent = (win, lose, draw = 0) => (win + lose + draw ? `${(((win + draw / 2) / (win + lose + draw)) * 100).toFixed(1)}%` : "—")

/** 胜差：和第一名相差多少，按胜负场算 */
const behind = (first, t) => {
  const n = (first.win - t.win + t.lose - first.lose) / 2
  return n > 0 ? String(n) : "—"
}

/** 只有胜负的联赛；list 为 [{ rank, team, logo, win, lose, draw, otLose, points }]，已按名次排好 */
function recordRows(lg, list) {
  return list.map(t => ({
    rank: t.rank, team: t.team, logo: t.logo,
    cells: {
      record: () => [t.win, t.lose, percent(t.win, t.lose), behind(list[0], t)],
      cba: () => [t.win, t.lose, percent(t.win, t.lose), t.points ?? t.win * 2 + t.lose], // CBA 胜一场 2 分、负一场 1 分
      nfl: () => [t.win, t.lose, t.draw ?? 0, percent(t.win, t.lose, t.draw)],
      nhl: () => [t.win + t.lose + t.otLose, t.win, t.lose, t.otLose, t.points],
    }[lg.table](),
  }))
}

/* ---------------- 懂球帝 ---------------- */

const dqd = (path, params) => getJson(`${DQD}/${path}?${new URLSearchParams({ ...params, app: "dqd", version: 0, platform: "web", lang: "zh-cn" })}`, { headers })

/** 最近两个赛季的 id，新的在前；新赛季刚建好还没数据时要用上一个 */
const dqdSeasons = id => cached(`season ${id}`, 12 * 3600e3, async () => {
  const list = await dqd("seasons", { competition_id: id })
  if (!Array.isArray(list) || !list.length) throw new Error("没有赛季数据")
  return list.slice(0, 2).map(s => s.season_id)
})

const STATUS = { Fixture: "", Playing: "进行中", Played: "完场", Postponed: "推迟", Suspended: "中断", Cancelled: "取消" }

function dqdMatch(m) {
  const status = STATUS[m.status] ?? ""
  const played = m.status === "Playing" || m.status === "Played"
  return {
    time: cstTime(`${m.start_play.replace(" ", "T")}Z`), // 接口给的是 UTC
    left: m.team_A_name, leftLogo: m.team_A_logo, leftScore: played ? num(m.fs_A) : null,
    right: m.team_B_name, rightLogo: m.team_B_logo, rightScore: played ? num(m.fs_B) : null,
    status: m.status === "Playing" && m.minute ? `${m.minute}'` : status,
  }
}

/** 当前轮和前后各一轮 */
async function dqdMatches({ dqd: id }) {
  for (const season of await dqdSeasons(id)) {
    const now = (await dqd("schedule", { season_id: season }))?.content
    if (!now?.matches?.length) continue
    const rounds = now.rounds || []
    const at = rounds.findIndex(r => r.current)
    const near = await Promise.all([rounds[at - 1], rounds[at + 1]].filter(r => at >= 0 && r?.params)
      .map(r => dqd("schedule", r.params).then(d => d?.content?.matches || [], () => [])))
    return [...now.matches, ...near.flat()].map(dqdMatch)
  }
  return null
}

async function dqdTable({ dqd: id }) {
  for (const season of await dqdSeasons(id)) {
    const c = (await dqd("standing", { season_id: season }))?.content?.rounds?.map(r => r.content).find(x => x?.data?.some(t => t.team_name))
    if (!c) continue
    const zone = i => (c.desc || []).find(z => i >= Number(z.from) && i <= Number(z.to))
    return [{ rows: c.data.map((t, i) => ({
      rank: num(t.rank), team: t.team_name, logo: t.team_logo, zone: zone(i)?.text || "", color: zone(i)?.color || "",
      cells: soccerCells({
        played: num(t.matches_total), win: num(t.matches_won), draw: num(t.matches_draw), lose: num(t.matches_lost),
        gf: num(t.goals_pro), ga: num(t.goals_against), points: num(t.points),
      }),
    })) }]
  }
  return null
}

/* ---------------- 腾讯体育 ---------------- */

async function qqMatches({ qq: id }) {
  const j = await getJson(`https://matchweb.sports.qq.com/matchUnion/list?today=${cstToday()}&startTime=${cstToday(-4)}&endTime=${cstToday(10)}&columnId=${id}`, {
    headers: { ...headers, Referer: "https://sports.qq.com/" },
  })
  return Object.values(j?.data || {}).flat().filter(m => m?.leftName && m?.rightName).map(m => {
    const played = m.matchPeriod === "1" || m.matchPeriod === "2" // 0 未开始 1 进行中 2 结束
    return {
      time: m.startTime,
      left: m.leftName, leftLogo: m.leftBadge, leftScore: played ? num(m.leftGoal) : null,
      right: m.rightName, rightLogo: m.rightBadge, rightScore: played ? num(m.rightGoal) : null,
      status: { 1: "进行中", 2: "完场" }[m.matchPeriod] || "",
    }
  })
}

const GROUP_NAMES = { east: "东部", west: "西部", AFC: "美联 AFC", NFC: "国联 NFC" }

async function qqTable(lg) {
  const d = (await getJson(`https://matchweb.sports.qq.com/team/rank?competitionId=${lg.qq}`, { headers: { ...headers, Referer: "https://sports.qq.com/" } }))?.data || {}
  const team = t => ({ rank: num(t.serial), team: t.name || t.teamName, logo: t.badge || t.teamLogo })
  if (!lg.table) {
    if (!d.list?.length) return null
    return [{ rows: d.list.map(t => {
      const [win, draw, lose] = [num(t.winMatchCount), num(t.planishMatchCount), num(t.lostMatchCount)]
      return { ...team(t), cells: soccerCells({ played: win + draw + lose, win, draw, lose, gf: num(t.goals), ga: num(t.goalsConceded), points: num(t.score) }) }
    }) }]
  }
  const groups = Object.entries(d).filter(([, v]) => Array.isArray(v) && v[0]?.wins != null)
  return groups.map(([k, list]) => ({
    name: GROUP_NAMES[k] || "",
    rows: recordRows(lg, list.map(t => ({ ...team(t), win: num(t.wins), lose: num(t.losses), draw: num(t.ties), points: num(t.score) }))),
  }))
}

/* ---------------- ESPN ---------------- */

const espnGroup = name => ({
  "Eastern Conference": "东部", "Western Conference": "西部", "American League": "美联", "National League": "国联",
  "American Football Conference": "美联 AFC", "National Football Conference": "国联 NFC",
}[name] || "")

async function espnTable(lg, key) {
  const j = await getJson(`https://site.api.espn.com/apis/v2/sports/${lg.espn}/standings`, { headers })
  return (j?.children || []).filter(c => c.standings?.entries?.length).map(c => {
    const list = c.standings.entries.map(e => {
      const s = Object.fromEntries(e.stats.map(x => [x.name, x.value]))
      return {
        rank: s.rank ?? s.playoffSeed, team: teamName(key, e.team.displayName), logo: e.team.logos?.[0]?.href, played: s.gamesPlayed,
        win: s.wins, lose: s.losses, draw: s.ties, otLose: s.otLosses, gf: s.pointsFor, ga: s.pointsAgainst, points: s.points,
      }
    })
    if (!lg.table) return { rows: list.sort((a, b) => a.rank - b.rank).map(t => ({ rank: t.rank, team: t.team, logo: t.logo, cells: soccerCells(t) })) }
    // 种子排名会把分区第一提前，这里统一按战绩排
    const score = t => (lg.table === "nhl" ? t.points : (t.win + (t.draw || 0) / 2) / (t.win + t.lose + (t.draw || 0) || 1))
    list.sort((a, b) => score(b) - score(a) || b.win - a.win).forEach((t, i) => { t.rank = i + 1 })
    return { name: espnGroup(c.name), rows: recordRows(lg, list) }
  })
}

/** ESPN 按美国日期一天一查，取昨天到大后天 */
async function espnMatches(lg, key) {
  const days = [-2, -1, 0, 1, 2].map(n => cstToday(n).replaceAll("-", ""))
  const list = await Promise.all(days.map(d => getJson(`https://site.api.espn.com/apis/site/v2/sports/${lg.espn}/scoreboard?dates=${d}`, { headers })))
  return list.flatMap(j => j?.events || []).map(e => {
    const c = e.competitions[0]
    const side = s => c.competitors.find(x => x.homeAway === s)
    const [l, r] = lg.table ? [side("away"), side("home")] : [side("home"), side("away")] // 北美习惯客队在前
    const state = e.status?.type?.state // pre / in / post
    const score = t => (state === "pre" ? null : num(t.score))
    return {
      time: cstTime(e.date),
      left: teamName(key, l.team.displayName), leftLogo: l.team.logo, leftScore: score(l),
      right: teamName(key, r.team.displayName), rightLogo: r.team.logo, rightScore: score(r),
      status: { in: "进行中", post: e.status.type.completed ? "完场" : "延期" }[state] || "",
    }
  })
}

/* ---------------- 各联盟官方 ---------------- */

const nhlName = t => teamName("nhl", `${t.placeName.default} ${t.commonName.default}`)

async function nhlMatches() {
  const j = await getJson(`https://api-web.nhle.com/v1/schedule/${cstToday(-2)}`, { headers })
  return (j?.gameWeek || []).flatMap(d => d.games || []).map(g => {
    const done = g.gameState === "OFF" || g.gameState === "FINAL"
    const live = g.gameState === "LIVE" || g.gameState === "CRIT"
    const score = t => (done || live ? num(t.score) : null)
    return {
      time: cstTime(g.startTimeUTC),
      left: nhlName(g.awayTeam), leftLogo: g.awayTeam.logo, leftScore: score(g.awayTeam),
      right: nhlName(g.homeTeam), rightLogo: g.homeTeam.logo, rightScore: score(g.homeTeam),
      status: done ? "完场" : live ? "进行中" : "",
    }
  })
}

async function nhlTable(lg) {
  const list = (await getJson("https://api-web.nhle.com/v1/standings/now", { headers }))?.standings || []
  return ["Eastern", "Western"].map(c => ({
    name: { Eastern: "东部", Western: "西部" }[c],
    rows: recordRows(lg, list.filter(t => t.conferenceName === c).sort((a, b) => a.conferenceSequence - b.conferenceSequence).map(t => ({
      rank: t.conferenceSequence, team: teamName("nhl", t.teamName.default), logo: t.teamLogo,
      win: t.wins, lose: t.losses, otLose: t.otLosses, points: t.points,
    }))),
  })).filter(g => g.rows.length)
}

const mlbLogo = id => `https://www.mlbstatic.com/team-logos/${id}.svg`

async function mlbMatches() {
  const j = await getJson(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&hydrate=team&startDate=${cstToday(-2)}&endDate=${cstToday(4)}`, { headers })
  return (j?.dates || []).flatMap(d => d.games || []).map(g => {
    const state = g.status.abstractGameState // Preview / Live / Final
    const [l, r] = [g.teams.away, g.teams.home]
    const score = t => (state === "Preview" ? null : num(t.score))
    return {
      time: cstTime(g.gameDate),
      left: teamName("mlb", l.team.name), leftLogo: mlbLogo(l.team.id), leftScore: score(l),
      right: teamName("mlb", r.team.name), rightLogo: mlbLogo(r.team.id), rightScore: score(r),
      status: { Live: "进行中", Final: "完场" }[state] || "",
    }
  })
}

async function mlbTable(lg) {
  // 休赛期和新赛季开打前，今年还没有排名，用上一季的
  for (const season of [Number(cstToday().slice(0, 4)), Number(cstToday().slice(0, 4)) - 1]) {
    const j = await getJson(`https://statsapi.mlb.com/api/v1/standings?leagueId=103,104&hydrate=team&season=${season}`, { headers })
    const groups = [[103, "美联"], [104, "国联"]].map(([id, name]) => ({
      name,
      rows: recordRows(lg, (j?.records || []).filter(r => r.league.id === id).flatMap(r => r.teamRecords)
        .sort((a, b) => a.leagueRank - b.leagueRank).map((t, i) => ({
          rank: i + 1, team: teamName("mlb", t.team.name), logo: mlbLogo(t.team.id), win: t.wins, lose: t.losses,
        }))),
    })).filter(g => g.rows.length)
    if (groups.length) return groups
  }
  return null
}

/** 新浪 CBA 数据库的网页表格（GBK），返回每行的文字；没有队标 */
async function sinaRows(path) {
  const { load } = await import("cheerio")
  const $ = load(new TextDecoder("gbk").decode(await getBuffer(`http://cba.sports.sina.com.cn/cba/${path}/`, { headers })))
  return $("tr").toArray().map(tr => $(tr).find("td").toArray().map(td => $(td).text().replace(/\s+/g, " ").trim()))
}

async function sinaCbaMatches() {
  return (await sinaRows("schedule/all")).filter(td => /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(td[0]) && td[1] && td[3]).map(td => {
    const [l, r] = (td[2].match(/\d+/g) || []).map(Number)
    const played = r != null && l + r > 0
    return { time: `${td[0]}:00`, left: td[1], leftScore: played ? l : null, right: td[3], rightScore: played ? r : null, status: played ? "完场" : "" }
  })
}

async function sinaCbaTable(lg) {
  const list = (await sinaRows("stats/teamrank")).filter(td => /^\d+$/.test(td[0]) && td.length >= 5)
    .map(td => ({ rank: num(td[0]), team: td[1], win: num(td[2]), lose: num(td[3]) }))
  return list.length ? [{ rows: recordRows(lg, list) }] : null
}

/* ---------------- 聚合数据 ---------------- */

/** type 就是 LEAGUES 的键名；苏超有队标，其它联赛没有 */
async function juheMatches(key) {
  const d = await juheGet("football", "query", { type: key })
  return (d?.matchs || []).flatMap(day => (day.list || []).map(m => {
    const [l, r] = [num(m.team1_score), num(m.team2_score)] // 未开赛时是 "-" 或空
    const [pl, pr] = [num(m.team1_penalty_score), num(m.team2_penalty_score)]
    const played = l != null && r != null
    return {
      time: `${day.date} ${String(m.time_start || "00:00").slice(0, 5)}:00`,
      left: m.team1, leftLogo: m.team1_logo, leftScore: played ? l : null,
      right: m.team2, rightLogo: m.team2_logo, rightScore: played ? r : null,
      status: /完/.test(m.status_text) ? "完场" : /未/.test(m.status_text) ? "" : m.status_text || "",
      note: pl != null && pr != null ? `点球 ${pl}:${pr}` : "",
    }
  })).filter(m => m.left && m.right && /^\d{4}-\d\d-\d\d/.test(m.time))
}

async function juheTable(key) {
  const d = await juheGet("football", "rank", { type: key })
  const list = (d?.ranking || []).filter(t => t.team)
  // 官方示例里苏超的 draw 和 losses 是反的（0 负 4 平却积 0 分），按积分核对，对调后更吻合就对调
  const fits = drawKey => list.filter(t => num(t.wins) * 3 + num(t[drawKey]) === num(t.scores)).length
  const [drawKey, loseKey] = fits("losses") > fits("draw") ? ["losses", "draw"] : ["draw", "losses"]
  return [{ rows: list.map(t => {
    const [win, draw, lose] = [num(t.wins), num(t[drawKey]), num(t[loseKey])]
    return {
      rank: num(t.rank_id), team: t.team, logo: t.team_logo,
      cells: soccerCells({ played: num(t.matches) ?? win + draw + lose, win, draw, lose, gf: num(t.goals), ga: num(t.losing_goals), points: num(t.scores) }),
    }
  }) }]
}

/* ---------------- 对外 ---------------- */

const MATCH_SOURCES = [
  ["dqd", "懂球帝", dqdMatches], ["qq", "腾讯体育", qqMatches], ["nhl", "NHL 官方", nhlMatches], ["mlb", "MLB 官方", mlbMatches],
  ["sina", "新浪体育", sinaCbaMatches], ["espn", "ESPN", espnMatches],
]
const TABLE_SOURCES = [
  ["dqd", "懂球帝", dqdTable], ["qq", "腾讯体育", qqTable], ["nhl", "NHL 官方", nhlTable], ["mlb", "MLB 官方", mlbTable],
  ["sina", "新浪体育", sinaCbaTable], ["espn", "ESPN", espnTable],
]

/** 联赛填了哪些来源的编号就用哪些；聚合数据有额度，填了 key 才用，排在最后 */
function sourcesOf(key, own, juhe) {
  const lg = LEAGUES[key]
  const list = own.filter(([id]) => lg[id]).map(([, label, fn]) => [label, () => fn(lg, key)])
  if (lg.juhe && juheKey("football")) list.push(["聚合数据", () => juhe(key)])
  if (!list.length) throw new ModuleError(`${lg.name}只有聚合数据能查到，要先在锅巴填写「聚合数据·足球 Key」`)
  if (lg.juhe && list.length === 1) { // 没有别的来源可换，把原因告诉用户
    const [[label, fn]] = list
    return [[label, () => fn().catch(e => { throw new ModuleError(`${lg.name}查询失败：${e.reason || "聚合数据暂时查不了"}`) })]]
  }
  return list
}

/** 近期比赛，按时间排好；休赛期为空数组 */
export const getMatches = key => cached(`match ${key}`, 5 * 60e3, async () => {
  const list = await firstOf(`${LEAGUES[key].name}赛程`, sourcesOf(key, MATCH_SOURCES, juheMatches))
  return (list || []).sort((a, b) => a.time.localeCompare(b.time))
})

export const getTable = key => cached(`table ${key}`, 10 * 60e3, async () =>
  (await firstOf(`${LEAGUES[key].name}排名`, sourcesOf(key, TABLE_SOURCES, juheTable))) || [])

/** 用名字或别名找联赛，不分大小写 */
export const findLeague = name => Object.keys(LEAGUES).find(k => [LEAGUES[k].name, ...(LEAGUES[k].alias || [])].some(n => n.toLowerCase() === name.toLowerCase()))
