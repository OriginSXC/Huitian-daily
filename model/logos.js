import { createHash } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { fetchImageDataURI } from "./http.js"

/**
 * 队标几乎不变，抓到就存到本地，之后不再联网。有的图床在境外要十几秒才连上：
 * 这次最多等 WAIT，超过就先出没有队标的图，抓取在后台继续，下次就有了。
 */

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/cache/logo")
const FRESH = 30 * 24 * 3600e3
const WAIT = 6_000
const TIMEOUT = 30_000

const pending = new Map() // 地址 → 正在进行的抓取

function download(url, file) {
  if (!pending.has(url)) {
    pending.set(url, fetchImageDataURI(url, TIMEOUT).then(async data => {
      if (!/^data:image\//.test(data)) return ""
      await fs.mkdir(DIR, { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      await fs.writeFile(tmp, data)
      await fs.rename(tmp, file)
      return data
    }).catch(() => "").finally(() => pending.delete(url)))
  }
  return pending.get(url)
}

/** @returns 队标的 data URI，没抓到时为空串 */
export async function getLogo(url) {
  const file = path.join(DIR, `${createHash("sha1").update(url).digest("hex")}.txt`)
  const stat = await fs.stat(file).catch(() => null)
  const saved = stat ? await fs.readFile(file, "utf8").catch(() => "") : ""
  if (saved && Date.now() - stat.mtimeMs < FRESH) return saved
  const job = download(url, file)
  if (saved) return saved // 过期的先用着，后台更新
  let timer
  const got = await Promise.race([job, new Promise(r => { timer = setTimeout(r, WAIT, "") })])
  clearTimeout(timer)
  return got
}
