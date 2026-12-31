import { ModuleError } from "./errors.js"
import { findRegion } from "./fuel.js"
import { getJson } from "./http.js"
import { juheGet, juheKey } from "./juhe.js"
import { sixGet } from "./six.js"
import { firstOf } from "./sources.js"
import { cstToday } from "./time.js"

/** 天气与预报 / 空气质量 / 生活指数：60s v3 一个接口全给，v2 分成两个，这里统一成一种结构 */

const TTL = 10 * 60e3
const NO_CITY = city => `没有「${city}」的天气，要填城市或区县名`
let cache = null // { city, at, promise }，三个模块共用一次请求

/** @returns {{ now, air, indices, alerts, daily }} */
export function getWeather(city) {
  if (cache?.city === city && Date.now() - cache.at < TTL) return cache.promise
  const sources = [["60s", () => fromSix(city)], ["腾讯天气", () => fromTencent(city)]]
  if (juheKey("weather")) sources.push(["聚合数据", () => fromJuhe(city)])
  const promise = firstOf("天气", sources)
  const mine = (cache = { city, at: Date.now(), promise })
  promise.catch(() => { if (cache === mine) cache = null })
  return promise
}

async function fromSix(city) {
  const q = encodeURIComponent(city.replace(/市$/, "")) // 接口不认「上海市」这种写法
  let d
  try {
    d = await sixGet(`weather?location=${q}`, `weather?query=${q}`)
  } catch (e) {
    if (e instanceof ModuleError && !e.hidden) throw new ModuleError(NO_CITY(city))
    throw e
  }
  const w = d?.weather
  if (!w) return null
  let days = d.dailyForecast
  if (!days) {
    const f = await sixGet(`weather/forecast?location=${q}`, `weather/forecast?query=${q}`).catch(() => null)
    days = (f?.daily_forecast || []).map(x => ({
      date: x.date, minTemperature: x.min_temperature, maxTemperature: x.max_temperature, day: { condition: x.day_condition },
    }))
  }
  const today = cstToday()
  const air = d.airQuality ?? d.air_quality
  return {
    now: {
      condition: w.condition,
      temperature: w.temperature,
      humidity: w.humidity,
      wind: `${w.wind?.direction ?? w.wind_direction ?? ""} ${w.wind?.power ?? w.wind_power ?? ""}级`.trim(),
    },
    air: air?.aqi > 0 ? { ...air, cityCount: air.cityCount ?? air.total_cities } : null,
    indices: d.lifeIndices ?? d.life_indices ?? [],
    alerts: (d.alerts || []).filter(a => a?.type && a?.level).map(a => ({ type: a.type, level: a.level })),
    daily: days.filter(x => x.date >= today).map(x => ({
      date: x.date, min: x.minTemperature, max: x.maxTemperature, condition: x.day?.condition || "",
    })),
  }
}

/** 腾讯天气（60s 的来源），要分别给出省、市、县 */
async function fromTencent(city) {
  const r = findRegion(city)
  if (!r) throw new Error(`地区表里没有「${city}」`)
  const [top, sub = ""] = r.parts
  const q = new URLSearchParams({
    source: "pc", weather_type: "observe|forecast_24h|index|air|alarm", province: r.province, city: top || r.province, county: sub,
  })
  const d = (await getJson(`https://wis.qq.com/weather/common?${q}`))?.data
  const w = d?.observe
  if (!w?.weather) return null
  const today = cstToday()
  const air = d.air
  return {
    now: { condition: w.weather, temperature: w.degree, humidity: w.humidity, wind: `${w.wind_direction_name || ""} ${w.wind_power || ""}级`.trim() },
    air: air?.aqi > 0 ? { aqi: air.aqi, level: air.aqi_level, quality: air.aqi_name, pm25: air.pm25, pm10: air.pm10, o3: air.o3, rank: air.rank, cityCount: air.total } : null,
    indices: Object.entries(d.index || {}).filter(([, v]) => v?.name && v?.info).map(([key, v]) => ({ key, name: v.name, level: v.info })),
    alerts: Object.values(d.alarm || {}).filter(a => a?.type_name && a?.level_name).map(a => ({ type: a.type_name, level: a.level_name })),
    daily: Object.values(d.forecast_24h || {}).filter(x => x?.time >= today).map(x => ({ date: x.time, min: x.min_degree, max: x.max_degree, condition: x.day_weather || "" })),
  }
}

const AQI_NAMES = [[50, "优"], [100, "良"], [150, "轻度污染"], [200, "中度污染"], [300, "重度污染"], [Infinity, "严重污染"]]
// 聚合数据的生活指数字段 → 统一的 key 和名称
const JUHE_LIFE = {
  chuanyi: ["clothes", "穿衣"], daisan: ["umbrella", "雨伞"], ganmao: ["cold", "感冒"], yundong: ["sports", "运动"],
  xiche: ["carwash", "洗车"], ziwaixian: ["ultraviolet", "紫外线强度"],
}

/** 聚合数据天气预报：没有预警，空气质量只有 AQI */
async function fromJuhe(city) {
  const params = { city: city.replace(/(?<=.{2})[市区县]$/, "") }
  const d = await juheGet("weather", "query", { ...params, future_num: 7 }).catch(e => {
    if (/\(20730[12]\)$/.test(e.message)) throw new ModuleError(NO_CITY(city))
    throw e
  })
  const r = d?.realtime
  if (!r?.info) return null
  const life = await juheGet("weather", "life", params).then(x => x?.life).catch(() => null) // 拿不到只少生活指数
  const aqi = Number(r.aqi)
  const level = AQI_NAMES.findIndex(([max]) => aqi <= max)
  return {
    now: { condition: r.info, temperature: r.temperature, humidity: r.humidity, wind: `${r.direct || ""} ${r.power || ""}`.trim() },
    air: aqi > 0 ? { aqi, level: level + 1, quality: AQI_NAMES[level][1] } : null,
    indices: Object.entries(JUHE_LIFE).filter(([k]) => life?.[k]?.v).map(([k, [key, name]]) => ({ key, name, level: life[k].v })),
    alerts: [],
    daily: (d.future || []).filter(x => x.date >= cstToday()).map(x => {
      const t = (String(x.temperature).match(/-?\d+/g) || []).map(Number) // "-1/7℃"
      return { date: x.date, min: Math.min(...t), max: Math.max(...t), condition: String(x.weather || "").split("转")[0] }
    }),
  }
}

const ICONS = [
  [/雷/, "⛈️"], [/雪|冰/, "🌨️"], [/雨/, "🌧️"], [/沙|尘/, "🌪️"], [/雾|霾/, "🌫️"], [/多云/, "⛅"], [/阴/, "☁️"], [/晴/, "☀️"],
]
export const weatherIcon = condition => ICONS.find(([re]) => re.test(condition))?.[1] || "🌡️"
