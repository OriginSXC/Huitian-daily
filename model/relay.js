import { ModuleError } from "./errors.js"

const WAIT = 6_000

const isEmpty = v => v == null || (Array.isArray(v) && !v.length)

/**
 * 依次尝试几个来源，返回第一个有内容的结果。失败了马上换下一个；
 * 迟迟没回应的不干等，过 wait 毫秒就同时试下一个，谁先成功用谁。
 * @param steps  [async () => 结果]；null 和空数组视为没有内容
 * @returns 都没内容时为 null；有出错的就抛最后一个错。查的东西不存在（ModuleError）换来源也一样，直接抛
 */
export function relay(steps, wait = WAIT) {
  return new Promise((resolve, reject) => {
    let started = 0, running = 0, done = false, err = null, timer
    const finish = (fn, v) => {
      if (done) return
      done = true
      clearTimeout(timer)
      fn(v)
    }
    const next = () => {
      clearTimeout(timer)
      if (done) return
      if (started >= steps.length) {
        if (!running) err ? finish(reject, err) : finish(resolve, null)
        return
      }
      const step = steps[started++]
      running++
      if (started < steps.length) timer = setTimeout(next, wait)
      Promise.resolve().then(step).then(v => {
        running--
        if (!isEmpty(v)) return finish(resolve, v)
        if (!running) next()
      }, e => {
        running--
        if (e instanceof ModuleError && !e.hidden) return finish(reject, e)
        err = e
        if (!running) next()
      })
    }
    next()
  })
}
