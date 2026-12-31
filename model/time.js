/** 北京时间小工具，不受服务器时区影响 */
const cst = ms => new Date(ms + 8 * 3600e3).toISOString()

/** 今天的日期 YYYY-MM-DD；offset 为相差的天数 */
export const cstToday = (offset = 0) => cst(Date.now() + offset * 86400e3).slice(0, 10)

/** 时间 → YYYY-MM-DD HH:mm:ss */
export const cstTime = t => cst(new Date(t).getTime()).slice(0, 19).replace("T", " ")
