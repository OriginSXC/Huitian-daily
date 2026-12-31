import { createHash } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { ModuleError } from "./errors.js"

/**
 * 出图指令的最后一层兜底：每次出图成功就留一张，来源全都不通时发上一张并注明时间。
 * 图里的数据有时效，超过 keep 小时的不发。太久的由定期清理删掉。
 */

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/cache/last")
const PATIENCE = 25_000 // 网络卡住时，手里有上一张的话最多等这么久

const fileOf = key => path.join(DIR, `${createHash("sha1").update(key).digest("hex").slice(0, 16)}.png`)

function bufferOf(img) {
  const f = img?.file
  if (Buffer.isBuffer(f)) return f
  return typeof f === "string" && f.startsWith("base64://") ? Buffer.from(f.slice(9), "base64") : null
}

async function remember(key, img) {
  const buf = bufferOf(img)
  if (!buf) return
  try {
    await fs.mkdir(DIR, { recursive: true })
    await fs.writeFile(fileOf(key), buf)
  } catch (e) { logger.warn(`[Huitian-daily] 保存上一张图失败: ${e.message}`) }
}

async function recall(key, keep) {
  const file = fileOf(key)
  const stat = await fs.stat(file).catch(() => null)
  return stat && Date.now() - stat.mtimeMs < keep * 3600e3 ? { file, at: stat.mtimeMs } : null
}

/**
 * 出图并回复。查的东西不存在（ModuleError）直接回原因，其它失败先找上一张，没有才回 fail。
 * @param opts.key  哪一张图，查的城市、联赛不同要区分开
 * @param opts.keep  上一张最多用几小时
 * @param opts.make  出图函数；返回 null 表示没有内容，回 empty
 */
export async function replyImage(e, { key, keep, make, fail, empty }) {
  const last = await recall(key, keep)
  try {
    const job = make().then(async img => {
      if (img === false) throw new Error("渲染失败")
      await remember(key, img)
      return img
    })
    let timer
    const img = await (last ? Promise.race([job, new Promise((_, no) => { timer = setTimeout(no, PATIENCE, new Error("等太久了")) })]) : job).finally(() => clearTimeout(timer))
    job.catch(() => {})
    await e.reply(img ?? empty)
  } catch (err) {
    if (err instanceof ModuleError) {
      await e.reply(err.message)
      return true
    }
    logger.error(`[Huitian-daily] ${key}: ${err.stack || err.message}`)
    if (!last) {
      await e.reply(fail)
      return true
    }
    const at = new Date(last.at + 8 * 3600e3).toISOString()
    await e.reply([`数据来源暂时连不上，这是 ${Number(at.slice(5, 7))}月${Number(at.slice(8, 10))}日 ${at.slice(11, 16)} 的：\n`, segment.image(await fs.readFile(last.file))])
  }
  return true
}
