import fs from "node:fs"
import path from "node:path"

const NAMES = { "trss-yunzai": "TRSS-Yunzai", "miao-yunzai": "Miao-Yunzai", "yunzai-bot": "Yunzai-Bot", yunzai: "Yunzai-Bot" }

const readPkg = file => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) } catch { return {} }
}
const bot = readPkg(path.resolve("package.json"))

/** 插件版本号，只在 package.json 里维护；加载日志、帮助图、图片底部、请求 UA 都用它 */
export const VERSION = readPkg(new URL("../package.json", import.meta.url)).version || "0.0.0"

/** 图片底部署名，和其他插件一样写「Created By 云崽 & 插件」 */
export const CREATED_BY = {
  botName: NAMES[String(bot.name || "").toLowerCase()] || bot.name || "Yunzai-Bot",
  botVersion: bot.version || "",
  pluginName: "Huitian-daily",
  pluginVersion: VERSION,
}
