<div align="center">

# Huitian-daily

**Yunzai / TRSS / Miao / NapCat(OneBot v11)** 通用日报插件  
**回天日报 · 60s · 番剧 · 摸鱼日历 · 历史上的今天 · Epic · 油价**

[![license](https://img.shields.io/github/license/OriginSXC/Huitian-daily)](./LICENSE)
![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
[![stars](https://img.shields.io/github/stars/OriginSXC/Huitian-daily?style=flat)](https://github.com/OriginSXC/Huitian-daily/stargazers)
[![issues](https://img.shields.io/github/issues/OriginSXC/Huitian-daily)](https://github.com/OriginSXC/Huitian-daily/issues)
[![gitee](https://img.shields.io/badge/Gitee-%E9%95%9C%E5%83%8F-C71D23?logo=gitee)](https://gitee.com/OriginSXC/Huitian-daily)

**GitHub**：<https://github.com/OriginSXC/Huitian-daily> ｜ **Gitee 镜像**：<https://gitee.com/OriginSXC/Huitian-daily>（更新可能不及时）

</div>

## 描述

**Huitian-daily** 是一个面向 Yunzai-Bot 的日报聚合插件，每天自动把"工位人最关心的几件事"——**今日新闻、热搜、番剧、摸鱼指数、节假日倒计时、IT 资讯、Epic 免费游戏、历史上的今天、各地油价**——拼成一张派蒙主题的可视化日报推送到群里。

设计灵感来源于 HoshinoBot 的 [huannai_report](https://github.com/SonderXiaoming/huannai_report)，本插件在保留其全部功能与定时推送语义的基础上：

- 用 Yunzai 自带 puppeteer + art-template 重写渲染管线
- 把原版 PIL 手绘的 4 张图（番剧 / Epic / 历史上的今天 / 油价）改写为 HTML + CSS 模板
- 立绘换成 **原神派蒙**（清洁素材，已内置）
- 配置体系借鉴 [Huitian-mini](https://github.com/OriginSXC/Huitian-mini) —— `default.yaml` 随仓库走、`config.yaml` 走用户私有覆盖、`Config.get(app)` 深合并
- 推送按"日报 / 摸鱼 / 番剧"三个频道独立管理

## 功能一览

- ✅ **指令触发 + 定时推送**（Yunzai 原生 `task` 机制 + `cron` 表达式）
- ✅ **群订阅按频道独立**：`日报 / 摸鱼 / 番剧` 三类可分别开关
- ✅ **失败自动降级**：日报里任意一项数据源挂了用占位文案，其它照常出图；单模块拉取失败自动重试，定时推送缺模块时整张重生成
- ✅ **数据源兜底**：Bangumi 宕机自动切 AniList；节假日安排未公布时用本地农历推算节日倒计时
- ✅ **按天缓存**：同一天的相同图直接命中缓存返回，秒级响应
- ✅ **锅巴面板**：全部配置可在 [锅巴](https://github.com/guoba-yunzai/guoba-plugin) 网页里改，推送时间保存即生效，无需重启
- ✅ **清晰度可调**：`render.scale` 1~3 倍出图，默认 2 倍，排版不变、文字更清晰
- ✅ **版本署名**：每张图底部标注云崽和插件版本，如 `Created By TRSS-Yunzai 3.1.3 & Huitian-daily 1.1.0`
- ✅ **派蒙主题**：星空蓝紫 `#5b6ec9` 主色，柔和圆角，统一卡片风格

## 指令列表（`#` 前缀可选）

| 指令 | 触发 | 简述 |
|---|---|---|
| 回天日报 | 任何形式 | 今日完整日报：摸鱼/B站/新番/60s/IT/一言（按天缓存） |
| 60s早报 | 任何形式 | 60 秒读懂世界（直接转发官方早报海报） |
| 今日番剧 | 任何形式 | Bangumi 当日放送 |
| 每日番剧 / 本周番剧 / 每周番剧 | 任何形式 | 一周番剧总览（4×7 网格） |
| 每日一言 | 任何形式 | 一条 hitokoto |
| 摸鱼日历 | 任何形式 | 今日摸鱼海报（含节假日倒计时） |
| 历史上的今天 | 任何形式 | 时间线 + 卡片，按事件类型区分颜色 |
| epic免费游戏 | 任何形式 | Epic 当前及即将到来的免费游戏 |
| `<地区>今日油价` | 任何形式 | 如 `上海今日油价`；不带地区 = 主要省市。60s 接口查不到时自动改用东方财富的省级价格 |
| 日报推送开启 / 关闭 / 状态 | 群主/管理员/主人 | 频道级订阅；可加参数 `日报 / 摸鱼 / 番剧` |
| 日报帮助 | 任何形式 | 帮助图卡 |

## 定时任务（默认值，可在 `config.yaml` 或锅巴面板改）

- 每天 `08:40` 回天日报（到点后随机延后 0~50 秒）
- 每天 `10:00` 摸鱼日历（随机延后 0~50 秒）
- 每天 `00:05` 今日番剧
- 每周日 `03:00` 清理 bangumi / epic 渲染缓存

只会推送到 `config.yaml` 中对应模块 `groupList` 里的群——默认空，**需要群管在群里发 `#日报推送开启` 主动加入**（或在锅巴面板里填）。

改过时间后，发 `#日报帮助` 即可看到**当前生效**的推送时间、开关和清理范围（帮助图最下方「定时推送」一栏，按配置实时生成）。

---

## 安装

在 **云崽根目录** 执行：

```bash
# GitHub（推荐，更新最及时）
git clone https://github.com/OriginSXC/Huitian-daily.git ./plugins/Huitian-daily

# GitHub 加速（连不上 GitHub 时用，内容与 GitHub 同步）
git clone https://gh-proxy.com/https://github.com/OriginSXC/Huitian-daily.git ./plugins/Huitian-daily

# Gitee 镜像（备用，更新可能不及时）
git clone https://gitee.com/OriginSXC/Huitian-daily.git ./plugins/Huitian-daily
```

> **⚠️ Gitee 镜像更新不及时**：Gitee 由 GitHub 自动同步，可能比 GitHub 晚几天，新功能和修复请以 GitHub 为准。网络不好时，建议用上面的 GitHub 加速地址。
>
> 已经从 Gitee 安装的，在云崽根目录执行下面的命令就能换成加速地址，不用重装，配置也不会丢：
>
> ```bash
> git -C ./plugins/Huitian-daily remote set-url origin https://gh-proxy.com/https://github.com/OriginSXC/Huitian-daily.git
> ```
>
> 之后照常更新即可。加速地址由第三方提供，如果失效，可以把 `gh-proxy.com` 换成 `gh-proxy.org`，或换回 GitHub 原地址。

### 安装依赖

推荐直接使用 pnpm 的过滤器功能为插件安装依赖：

```bash
pnpm install --filter=Huitian-daily
```

> 本插件运行时依赖：`cheerio`（IT 之家 RSS 解析）、`node-fetch`、`yaml`、`lodash`。
> 上面这条命令会把它们装到 `plugins/Huitian-daily/node_modules/` 下，不污染 Yunzai 主目录。

### 重启

重启 Bot 后即可使用。首次启动会自动从 `config/default.yaml` 复制出 `config/config.yaml`。

---

## 配置说明（YAML）

为了防止 `git pull` 更新代码时产生冲突，并保护您的隐私数据（如推送群号），本插件采用 **YAML 配置文件**，**请勿直接修改 JS 源码**！

### 如何修改配置？

1. **查看默认配置**：所有默认参数位于 `config/default.yaml`。**（⚠️ 请勿直接修改此文件，以免后续更新产生代码冲突）**
2. **生成用户配置**：首次启动机器人时，系统会自动在 `config/` 下生成 `config.yaml`。（也可手动新建）
3. **自定义覆盖**：打开 `config/config.yaml`，只写需要修改的字段即可，未写入的字段沿用 `default.yaml`。该文件已加入 `.gitignore`，**绝对不会在更新或上传代码时被覆盖或泄露**。
4. **列表整体替换**：`groupList`、`targets` 这类列表在 `config.yaml` 里写了就**整个替换**默认值，不会与默认列表逐项合并。
5. **也可以不手改**：装了锅巴面板的话，直接在网页里改，见下方 [锅巴面板](#锅巴面板可选)。

### `config.yaml` 配置示例

```yaml
# 回天日报推送（聚合报告）
report:
  cron: '0 40 8 * * *'                    # 每天 08:40（秒 分 时 日 月 周）
  jitter: 50                              # 到点后随机延后 0~N 秒，0 关闭
  isAutoPush: true
  groupList: ['123456789', '987654321']   # 填入推送目标群号
  fetch_retry: 2                          # 单模块（B站/60s/IT/动漫/摸鱼）拉取失败时额外重试次数
  fetch_retry_delay_ms: 3000
  push_retry: 3                           # 定时推送时整张日报仍缺模块，等待后重生成的最多轮数
  push_retry_delay_ms: 60000

# 摸鱼日历推送
moyu:
  cron: '0 0 10 * * *'
  jitter: 50
  isAutoPush: true
  groupList: ['123456789']

# 每日番剧推送
bangumi:
  cron: '0 5 0 * * *'
  jitter: 0
  isAutoPush: true
  groupList: ['123456789']

# 周日清理缓存
cleanup:
  cron: '0 0 3 * * 0'
  enable: true
  targets: ['bangumi', 'epic']            # 可选 bangumi / epic / history / huitian_daily / moyu

# 出图清晰度
render:
  scale: 2                                # 倍数 1~3，可填小数；越大越清晰、文件也越大
  cover_width: 400                        # 番剧封面原图宽度：150（小图）/ 200 / 400

# 外部 API
api:
  six_base: 'https://60s.b23.run'         # 60s 接口实例，优先用 v3、旧实例自动退回 v2；官方 60s.viki.moe 会被 CF 挑战拦截，默认用公共实例
  timeout_ms: 15000                       # 单个接口请求超时
  image_timeout_ms: 8000                  # 渲染前预抓外链图的单张超时

# 指令行为
command:
  require_at_bot_in_group: false          # 群里发"回天日报"是否必须 @bot
```

> **常见配置项说明**:
> * **定时推送时间**：`report.cron / moyu.cron / bangumi.cron`
> * **定时推送开关**：`isAutoPush`（清缓存是 `cleanup.enable`）
> * **推送目标**：`groupList`（每个频道独立）
> * **失败重试**：`report.fetch_retry`（单模块）/ `report.push_retry`（整张重生成）
> * **出图清晰度**：`render.scale`，对所有由插件渲染的图生效（60s早报是官方海报，不受影响）。日报 1 倍约 608px 宽 / 350KB，2 倍约 1216px 宽 / 1MB，3 倍约 1.6MB；下一次出图即生效，当天已缓存的图也会按新倍数重新生成。每周番剧图很长，2 倍约 3.5MB，嫌大可调低
> * **番剧封面清晰度**：`render.cover_width`，影响日报「今日新番」和今日 / 每周番剧图的封面；高清档拉取失败会自动退回小图
> * **API 域名**：`api.six_base`（默认实例不可用时可换其它 60s 公共实例或自建）

> **💡 Cron 小贴士**：格式为 6 段「秒 分 时 日 月 周」。周字段写 `?`（Quartz 风格）或 `*` 效果相同，推荐写 `*`，如 `0 40 8 * * *`；锅巴面板里也会显示成 `*`。

### 锅巴面板（可选）

已安装 [锅巴插件 (Guoba-Plugin)](https://github.com/guoba-yunzai/guoba-plugin) 时，可在锅巴面板 →「插件」→「回天日报」里直接查看和修改上面全部配置项（推送时间、推送群、各类开关、重试参数、出图清晰度、接口地址等），无需手改 YAML。

- 面板显示的是 `default.yaml` 与 `config.yaml` 合并后的结果；**保存只写 `config.yaml`**，且只写入你改过的字段，`default.yaml` 永远不动，原有注释会保留。
- 推送时间 / 推送开关在面板保存后**立即重排定时任务，无需重启**；推送群、接口地址、重试参数等本就每次实时读取，也即时生效。
- 手动编辑 `config.yaml` 修改 cron 或开关时，仍需重启机器人生效。
- 群里的 `#日报推送开启/关闭` 与面板改的是同一份 `config.yaml`，两边互相可见；写入时都会保留文件里的注释。
- 安装或更新本插件后，锅巴需重启（或发送 `#锅巴重启`）才会识别到 `guoba.support.js`。

## 指令示例

* **手动出图**：`#回天日报` / `#60s早报` / `#摸鱼日历` / `#今日番剧` / `#每周番剧` / `#历史上的今天` / `#epic免费游戏` / `#上海今日油价`
* **群订阅**（群主/管理员/主人）：
  - 开启全部三类：`#日报推送开启`
  - 仅订阅摸鱼日历：`#日报推送开启 摸鱼`
  - 退订日报这一项：`#日报推送关闭 日报`
  - 查看本群状态：`#日报推送状态`
* **帮助图卡**：`#日报帮助`

## 数据源

- [60s API](https://github.com/vikiboss/60s)（60 秒读懂世界 / Epic / 历史 / 油价，油价地区表也取自该项目）
- [Bangumi API](https://api.bgm.tv/calendar)（番剧周日程；源站故障时自动切 [AniList](https://anilist.co/) 兜底）
- [Hitokoto](https://v1.hitokoto.cn/)（每日一言）
- [IT 之家 RSS](https://www.ithome.com/rss/)（IT 资讯）
- 放假与调休：[ShuYZ 中国节假日日历](https://github.com/lanceliao/china-holiday-calender)，备用 [chinese-days](https://github.com/vsme/chinese-days)，本地计算；联网取不到时用内置的一份，新一年安排未公布时用内置农历库推算节日

## 风格自定义

- 主色调统一为派蒙星空蓝紫 `#5b6ec9`，想换主题改 `resources/*/main.css` 的 `:root --accent` 即可
- 派蒙立绘：`resources/huitian_daily/res/image/paimon.jpg`（已内置，原图来自 miao-plugin 的 `character-img/派蒙/01.jpg`，无外部依赖）
- 想换立绘：放任意 jpg/png 到同一路径覆盖即可，CSS `object-fit: cover` 自适应

## 免责声明

* **开源性质**：Huitian-daily 为永久免费项目，基于 **MIT License** 协议向公众开放。
* **项目定位**：本项目主要面向 Yunzai-Bot 用户群体，旨在促进内部技术交流与学习。用户在使用过程中应严格遵守 MIT License 及当地法律法规。
* **第三方服务**：本项目所引用的第三方 API 均尽力遵循其官方使用准则。开发者不对该等 API 及其内容的合法性、准确性或稳定性作任何形式的担保。用户应自行评估并承担因调用第三方服务而产生的法律及相关风险。
* **素材声明**：内置的派蒙立绘 (`paimon.jpg`) 版权归 米哈游 / HoYoverse 所有，本项目仅作技术演示使用。
