import fs from "node:fs"
import path from "node:path"
import puppeteer from "../../../lib/puppeteer/puppeteer.js"
import { get as cfg } from "./config.js"
import { CREATED_BY } from "./version.js"

const PLUGIN_ROOT = path.resolve("./plugins/Huitian-daily")
const RES = path.join(PLUGIN_ROOT, "resources")

// 渲染整体超时兜底：puppeteer 冷启动偶发浏览器起不来 / goto 内部超时不触发，
// 导致 screenshot 永久挂起 → 定时任务 promise 一直 pending → 永不广播、任务无 [完成]。
// 用一个外层 race 兜底，超时就当渲染失败返回 false，让任务能收尾（下一轮/次日再试）。
const RENDER_TIMEOUT_MS = 60_000

const SCALE_MIN = 1
const SCALE_MAX = 3
const SCALE_DEFAULT = 2

/** 出图清晰度倍数（render.scale），每次实时读配置；超出 1~3 的收回到边界，填错按默认 */
export function renderScale() {
  const n = Number(cfg("render").scale ?? SCALE_DEFAULT)
  if (!Number.isFinite(n) || n <= 0) return SCALE_DEFAULT
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, n))
}

let renderNo = 0

function withTimeout(promise, ms, label) {
  let timer
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`render "${label}" 超时 ${ms}ms（疑似 Chromium 冷启动卡死）`)), ms)
  })
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer))
}

/**
 * 渲染一个模板成图片消息段（可选缓存到磁盘）
 * @param name      模板名（对应 resources/<name>/main.html）
 * @param data      模板上下文，会与 puppeteer 透传参数一起传给 art-template
 * @param opts.cacheFile  绝对路径；存在则命中返回，缺失则渲染后写盘
 * @param opts.* 其余字段透传给 puppeteer.screenshot（pageGotoParams 等）
 * @returns segment.image(...) 直接 reply 即可；失败返回 false
 */
export async function render(name, data = {}, opts = {}) {
  const { cacheFile, renderTimeout = RENDER_TIMEOUT_MS, ...passthrough } = opts

  if (cacheFile && fs.existsSync(cacheFile)) {
    return segment.image(fs.readFileSync(cacheFile))
  }

  const tplFile = path.join(RES, name, "main.html")
  // 临时 HTML 写到 ./temp/html/，所以模板里的相对路径需要靠 <base> 回指到源目录
  const _base = `file://${path.join(RES, name)}/`
  // Yunzai 的 Renderer.dealTpl 用 name 同时拼父目录和 saveId，所以 name 里不能含 /
  // 冷启动首次渲染偶发浏览器卡死（“首次必挂、第二次就好”），超时/失败自动再渲一次，
  // 让日报/摸鱼在清晨冷启动那一轮也能出图，而不是白白丢一整轮推送。
  let seg = false
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      seg = await withTimeout(
        puppeteer.screenshot(`huitian-daily-${name}`, {
          tplFile,
          saveId: `${name}-${renderNo++ % 16}`, // 临时网页各用各的，否则同一模板同时出两张图会串
          _base,
          // 模板用 transform 放大 #container；别换成 zoom，Chromium 128 之前量到的仍是原尺寸，会只截到左上角
          _scale: renderScale(),
          _created: CREATED_BY,
          ...data,
          ...passthrough,
        }),
        renderTimeout,
        name,
      )
      if (seg) break
      logger.warn(`[Huitian-daily] 渲染 ${name} 返回空${attempt === 0 ? "，重试一次" : ""}`)
    } catch (e) {
      logger.error(`[Huitian-daily] 渲染 ${name} 失败: ${e.message}${attempt === 0 ? "，重试一次" : ""}`)
    }
  }
  if (!seg) return false

  if (cacheFile && seg && seg.file) {
    try {
      const file = seg.file
      const buf = Buffer.isBuffer(file)
        ? file
        : typeof file === "string"
        ? Buffer.from(file.replace(/^base64:\/\//, ""), "base64")
        : null
      if (buf) {
        fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
        fs.writeFileSync(cacheFile, buf)
      }
    } catch (e) {
      logger.warn(`[Huitian-daily] 缓存写入失败 ${cacheFile}: ${e.message}`)
    }
  }

  return seg
}

const COVER_WIDTHS = [150, 200, 400]
const COVER_DEFAULT = 400

/** 封面清晰度（render.cover_width）：150 / 200 / 400 三档，番剧就是原图宽度，其它网站见 blocks.js 的 coverUrls。
 * bgm 只提供固定几档，填了别的取不小于它的最近一档 */
export function coverWidth() {
  const n = Number(cfg("render").cover_width ?? COVER_DEFAULT)
  if (!Number.isFinite(n) || n <= 0) return COVER_DEFAULT
  return COVER_WIDTHS.find(w => w >= n) ?? COVER_WIDTHS.at(-1)
}

const localYmd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/**
 * 按天缓存的图片路径；文件名带清晰度倍数，改了倍数就不会命中旧图（1 倍沿用原文件名）
 * @param variant  其它会影响出图的配置（如封面宽度），一并写进文件名
 */
export function cachePath(feature, dateLike = new Date(), variant = "") {
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike)
  const ymd = localYmd(d)
  const scale = renderScale()
  return path.join(RES, "cache", feature, `${ymd}${scale === 1 ? "" : `@${scale}x`}${variant}.png`)
}

/**
 * 删掉今天以前的按天缓存图，当天的还能接着用；队标、热剧周表这些不按天命名的不动
 * @returns {{ count: number, bytes: number }}
 */
export function clearOldImages() {
  const root = path.join(RES, "cache")
  const today = localYmd(new Date())
  let count = 0, bytes = 0
  if (!fs.existsSync(root)) return { count, bytes }
  for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    for (const f of fs.readdirSync(path.join(root, dir.name))) {
      const file = path.join(root, dir.name, f)
      // last 里是各指令的上一张图，放一周以上的才删
      const old = dir.name === "last" ? Date.now() - (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > 8 * 86400e3 : f.match(/^(\d{4}-\d\d-\d\d).*\.png$/)?.[1] < today
      if (!old) continue
      try {
        const { size } = fs.statSync(file)
        fs.unlinkSync(file)
        count++
        bytes += size
      } catch (e) { logger.warn(`[Huitian-daily] 删除旧图失败 ${f}: ${e.message}`) }
    }
  }
  return { count, bytes }
}
