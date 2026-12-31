import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

/** 把拿到的数据存在本地，来源不通时用；放在 resources/cache/shows，定期清理不动它 */

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../resources/cache/shows")

export async function readSaved(name) {
  try { return JSON.parse(await fs.readFile(path.join(DIR, `${name}.json`), "utf8")) } catch { return null }
}
let tmpNo = 0
export async function save(name, data) {
  try {
    await fs.mkdir(DIR, { recursive: true })
    const file = path.join(DIR, `${name}.json`)
    const tmp = `${file}.${tmpNo++}.tmp` // 热剧和番剧可能同时存，各用各的临时文件
    await fs.writeFile(tmp, JSON.stringify(data))
    await fs.rename(tmp, file)
  } catch (e) { logger.warn(`[Huitian-daily] 保存 ${name} 失败: ${e.message}`) }
}
