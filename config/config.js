import fs from "fs"
import path from "path"
import YAML from "yaml"
import _ from "lodash"

const pluginName = "Huitian-daily"
const pluginPath = path.join(process.cwd(), "plugins", pluginName)
const defPath    = path.join(pluginPath, "config", "default.yaml")
const userPath   = path.join(pluginPath, "config", "config.yaml")

/** 用户配置深合并覆盖默认配置；数组整体替换，不按下标合并 */
export function mergeLayers(def, user) {
  return _.mergeWith({}, def, user, (_a, b) => (Array.isArray(b) ? b : undefined))
}

class Config {
  constructor() {
    this.init()
  }

  /** 自动生成用户配置文件（首次运行时从 default.yaml 复制） */
  init() {
    const dir = path.join(pluginPath, "config")
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    if (!fs.existsSync(userPath) && fs.existsSync(defPath)) {
      try { fs.copyFileSync(defPath, userPath) }
      catch (e) { console.error(`[${pluginName}] 创建默认配置失败`, e) }
    }
  }

  /**
   * 读取配置
   * @param {string} app  顶层 key，如 'report' / 'moyu' / 'bangumi' / 'api'
   * @returns {object}    user 覆盖 default 的深合并结果
   */
  get(app) {
    let def = {}, user = {}
    try {
      if (fs.existsSync(defPath))  def  = YAML.parse(fs.readFileSync(defPath,  "utf8")) || {}
      if (fs.existsSync(userPath)) user = YAML.parse(fs.readFileSync(userPath, "utf8")) || {}
    } catch (e) {
      console.error(`[${pluginName}] YAML 解析错误`, e.message)
    }
    const merged = mergeLayers(def, user)
    return app ? (merged[app] || {}) : merged
  }

  /** 读取 default.yaml 原始对象（只读，永不写回） */
  defaults() {
    if (!fs.existsSync(defPath)) return {}
    try { return YAML.parse(fs.readFileSync(defPath, "utf8")) || {} }
    catch { return {} }
  }

  /**
   * 按路径改写用户配置（只写 config.yaml，保留原有注释与未涉及的字段）
   * 锅巴面板和群订阅指令都走这里；不要再用 YAML.stringify 整体重写，会丢光注释
   * @param {Array<[string[], any]>} entries  [[['report','cron'], '0 40 8 * * *'], ...]
   */
  update(entries) {
    const text = fs.existsSync(userPath) ? fs.readFileSync(userPath, "utf8") : ""
    const doc = YAML.parseDocument(text)
    if (doc.errors?.length) throw new Error(`config.yaml 解析失败：${doc.errors[0].message}`)
    if (doc.contents == null) doc.contents = doc.createNode({})
    for (const [keys, value] of entries) {
      const node = doc.createNode(value, { flow: Array.isArray(value) })
      const prev = doc.getIn(keys, true)
      if (YAML.isScalar(node) && YAML.isScalar(prev) && typeof value === "string") node.type = prev.type // 沿用原引号风格
      doc.setIn(keys, node)
    }
    // 列表写成 ['a', 'b']、字符串优先单引号，与手写风格一致；内容没变就不写盘
    const out = doc.toString({ flowCollectionPadding: false, singleQuote: true })
    if (out !== text) fs.writeFileSync(userPath, out)
  }

  /** 读取 user yaml 原始对象（不与 default 合并） */
  raw() {
    if (!fs.existsSync(userPath)) return {}
    try { return YAML.parse(fs.readFileSync(userPath, "utf8")) || {} }
    catch { return {} }
  }
}

export default new Config()
