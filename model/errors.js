/** 重试也没用的失败：配置有误，或当前 60s 实例不支持。hidden 表示图上不显示这一块 */
export class ModuleError extends Error {
  constructor(message, { hidden = false } = {}) {
    super(message)
    this.hidden = hidden
  }
}
