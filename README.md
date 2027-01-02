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
- 推送按"日报 / 摸鱼 / 番剧 / 热剧 / 综艺 / 电影"六个频道独立管理

## 功能一览

- ✅ **指令触发 + 定时推送**（Yunzai 原生 `task` 机制 + `cron` 表达式）
- ✅ **群订阅按频道独立**：`日报 / 摸鱼 / 番剧 / 热剧 / 综艺 / 电影` 可分别开关
- ✅ **失败自动降级**：日报里任意一项数据源挂了用占位文案，其它照常出图；单模块拉取失败自动重试，定时推送缺模块时整张重生成
- ✅ **数据源兜底**：60s 有备用实例，都不通时直接读官方或上游接口（各平台热搜、静态镜像、Epic、百度百科、腾讯天气、金价查询网、豆瓣等）；番组计划连不上时用一周内存下的周表，再不行用 AniList；某个来源迟迟没回应时同时去试下一个，不干等；都不通时发上一次成功的图并注明时间；定时推送出图失败会自动重试；节假日安排未公布时用本地农历推算节日倒计时
- ✅ **按天缓存**：同一天的相同图直接命中缓存返回，秒级响应
- ✅ **模块可选**：日报和摸鱼日历里显示哪些内容可以自己勾选，万年历、历史上的今天、今日热剧、今日综艺、豆瓣口碑榜、Epic、金价、汇率、天气、油价等两边都能放；热搜可换成微博、知乎、抖音等，资讯来源可选 AI、体育、足球、Hacker News 或自定义 RSS，能同时开几个，今日一言可换成段子、运势、答案之书等
- ✅ **摸鱼配图可选**：摸鱼日历内置 Claude 娘、DeepSeek 娘、Gemini 娘、ChatGPT 娘和原版手绘，可以任选几个轮换，每位每月还有一天彩蛋；发 `#摸鱼日历菜单` 可看示例图、临时指定或切换默认画风
- ✅ **锅巴面板**：全部配置可在 [锅巴](https://github.com/guoba-yunzai/guoba-plugin) 网页里改，推送时间保存即生效，无需重启
- ✅ **清晰度可调**：`render.scale` 1~3 倍出图，默认 2 倍，排版不变、文字更清晰
- ✅ **版本署名**：每张图底部标注云崽和插件版本，如 `Created By TRSS-Yunzai 3.1.3 & Huitian-daily 1.1.0`
- ✅ **派蒙主题**：星空蓝紫 `#5b6ec9` 主色，柔和圆角，统一卡片风格

## 指令列表（`#` 前缀可选）

| 指令 | 触发 | 简述 |
|---|---|---|
| 回天日报 | 任何形式 | 今日完整日报：摸鱼/B站/新番/60s/IT/一言（按天缓存） |
| 60s早报 | 任何形式 | 60 秒读懂世界（直接转发官方早报海报） |
| 今日番剧 | 任何形式 | 当日更新的日番和国漫，按在看人数排，带评分和播出平台（只有海外平台时会注明） |
| 每日番剧 / 本周番剧 / 每周番剧 | 任何形式 | 一周番剧总览（4×7 网格） |
| 每日一言 | 任何形式 | 一条 hitokoto |
| 摸鱼日历 | 任何形式 | 今日摸鱼海报（含当月万年历、历史上的今天、节假日倒计时，可选；配图画风可切换） |
| 摸鱼日历菜单 | 任何形式 | 查看摸鱼日历配图画风，带示例图 |
| 摸鱼日历 [画风] | 任何形式 | 按指定画风临时出一张，可选 `all` / `claude` / `deepseek` / `gemini` / `chatgpt` / `classic` 或编号 1~6（也认 小克 / 小鲸 / 哈基米 / 小白龙 等别名），可以写几个，用空格隔开；如 `摸鱼日历 deepseek` |
| 摸鱼日历 换 [画风] | 主人 | 切换摸鱼日历默认画风，影响之后的出图和推送，如 `摸鱼日历 换 claude gemini`；也可以去锅巴面板改 |
| 万年历 | 任何形式 | 当月月历：农历、节气、节日、放假调休，以及当天干支和宜忌。可查 1901～2100 年：`万年历 下月` / `万年历 2027年2月` / `万年历 2027-2-6` |
| 历史上的今天 | 任何形式 | 时间线 + 卡片，按事件类型区分颜色 |
| epic免费游戏 | 任何形式 | Epic 当前及即将到来的免费游戏 |
| `<地区>今日油价` | 任何形式 | 如 `上海今日油价`；不带地区 = 主要省市。60s 接口查不到时直接读汽油价格网（国内可用，含市县价和调价预测），再不行用东方财富的省级价格 |
| 今日热剧 / 今日综艺 | 任何形式 | 今天更新的国产剧（写明第几集）和综艺，带封面、评分和播出平台；评分取自豆瓣，刚开播的多半还没出分 |
| 每日 / 本周 / 每周 + 热剧 / 综艺 | 任何形式 | 如 `本周热剧`，一周更新表（4×7 网格）：热剧列出未来 7 天每天更新哪几集，综艺列出每周几更新 |
| 本周电影 / 每周电影 | 任何形式 | 本周上映、下周上映和正在热映的电影，带封面、类型、评分、想看人数和国内上映日期 |
| 豆瓣榜 | 任何形式 | 豆瓣一周口碑榜：电影、国内外剧集、国内外综艺各前 5 名，带封面和评分 |
| `#英超` / `#NBA赛程` / `#CBA排名` 等 | 任何形式，须带 `#` | 近期赛程（含比分）和排名。支持英超、西甲、德甲、意甲、法甲、中超、中甲、苏超、NBA、CBA、MLB（棒球）、NHL（冰球）、NFL（橄榄球）；苏超要先填聚合数据的 key |
| `#<城市>天气` | 任何形式，须带 `#` | 如 `#上海天气` / `#昆山天气`，一张图给出天气预报、空气质量和生活指数；`#天气` 用配置里的城市（`local.city`） |
| 日报推送开启 / 关闭 / 状态 | 群主/管理员/主人 | 频道级订阅；可加参数 `日报 / 摸鱼 / 番剧 / 热剧 / 综艺 / 电影` |
| 日报帮助 | 任何形式 | 帮助图卡 |

## 定时任务（默认值，可在 `config.yaml` 或锅巴面板改）

- 每天 `08:40` 回天日报
- 每天 `10:00` 摸鱼日历
- 每天 `00:05` 今日番剧
- 每天 `18:00` 今天更新的热剧、`18:05` 今天更新的综艺，当天没有更新就不推
- 每周五 `12:00` 本周电影
- 每周日 `03:00` 清理旧图：删掉今天以前生成的，当天的保留

以上推送到点后都会随机延后 0~50 秒，免得很多机器人同时请求接口；用各自的 `jitter` 调整，填 0 关闭。

只会推送到 `config.yaml` 中对应模块 `groupList` 里的群——默认空，**需要群管在群里发 `#日报推送开启` 主动加入**（或在锅巴面板里填），没加入的群什么都不会收到。`isAutoPush` 是主人用的总开关，关掉后所有群都不再收到这一项。

改过时间后，发 `#日报帮助` 即可看到**当前生效**的推送时间和开关（帮助图最下方「定时推送」一栏，按配置实时生成）。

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
4. **列表整体替换**：`groupList`、`modules` 这类列表在 `config.yaml` 里写了就**整个替换**默认值，不会与默认列表逐项合并。
5. **也可以不手改**：装了锅巴面板的话，直接在网页里改，见下方 [锅巴面板](#锅巴面板可选)。

### `config.yaml` 配置示例

```yaml
# 回天日报推送（聚合报告）
report:
  cron: '0 40 8 * * *'                    # 每天 08:40（秒 分 时 日 月 周）
  jitter: 50                              # 到点后随机延后 0~N 秒，0 关闭
  isAutoPush: true
  groupList: ['123456789', '987654321']   # 填入推送目标群号
  fetch_retry: 2                          # 单模块（热搜/60s/IT/动漫/摸鱼）拉取失败时额外重试次数
  fetch_retry_delay_ms: 3000
  push_retry: 3                           # 定时推送时整张日报仍缺模块，等待后重生成的最多轮数
  push_retry_delay_ms: 60000
  modules: ['holiday', 'hot', 'anime', 'six', 'news', 'epic', 'gold', 'rate', 'quote']   # 日报里显示的模块，见下方说明

# 摸鱼日历推送
moyu:
  cron: '0 0 10 * * *'
  jitter: 50
  isAutoPush: true
  groupList: ['123456789']
  style: 'all'                            # 配图画风，见下方说明；选几个写成 ['claude', 'gemini']
  modules: ['tip', 'calendar', 'history', 'timeline', 'salary', 'festival', 'quote']
  content:                                # 摸鱼日历单独的模块设置，没写的项跟日报相同
    city: '上海'

# 日报「热搜」模块的来源
hot:
  source: 'bili'                          # bili / weibo / zhihu / baidu / douyin / toutiao / tieba / quark / ithome

# 日报「资讯」模块的来源
news:
  sources: ['ithome']                     # ithome / ai / sports / football / basketball / hackernews / rss，可多选
  rss_url: ''                             # sources 里有 rss 时填订阅地址

# 「今日一言」模块的内容，可多选
quote:
  sources: ['hitokoto']                 # hitokoto / duanzi / luck / kfc / answer / fabing

# 豆瓣一周口碑榜，选多个就每天轮一个
douban:
  lists: ['movie', 'tv', 'tv_global', 'show', 'show_global']

# 赛事赛程模块显示哪些赛事
sports:
  leagues: ['yingchao', 'xijia', 'dejia', 'yijia', 'fajia', 'zhongchao', 'nba', 'cba']

# 天气与预报 / 空气质量 / 生活指数 / 油价模块显示哪个城市
local:
  city: '上海'

# 汇率模块
market:
  currencies: ['USD', 'EUR', 'JPY', 'HKD', 'GBP']

# 每日番剧推送
bangumi:
  cron: '0 5 0 * * *'
  jitter: 50
  isAutoPush: true
  groupList: ['123456789']
  min_watching: 50                        # 「在看」达到这么多人的番剧才列出，填 0 全部列出

# 热剧 / 综艺更新推送：推今天更新的，当天没有就不推
drama:
  cron: '0 0 18 * * *'
  jitter: 50
  isAutoPush: true
  groupList: []
variety:
  cron: '0 5 18 * * *'
  jitter: 50
  isAutoPush: true
  groupList: []
  regions: ['CN']                         # 显示哪些地区的综艺：CN / KR / JP / US / GB

# 本周电影推送，每周一次
movie:
  cron: '0 0 12 * * 5'                    # 每周五 12:00
  jitter: 50
  isAutoPush: true
  groupList: []

# 每周清理旧图
cleanup:
  cron: '0 0 3 * * 0'
  enable: true

# 出图清晰度
render:
  scale: 2                                # 倍数 1~3，可填小数；越大越清晰、文件也越大
  cover_width: 400                        # 封面清晰度：150（小）/ 200（中）/ 400（大）

# 外部 API
api:
  six_base: 'https://60s.b23.run'         # 60s 接口实例，优先用 v3、旧实例自动退回 v2；官方 60s.viki.moe 会被 CF 挑战拦截，默认用公共实例
  six_backup: ['https://60s.114128.xyz', 'https://60s.crystelf.top']   # 主实例不通时依次试的 60s 实例
  tmdb_key: ''                            # 可选，TMDB 的 key；综艺更新表更全，海外综艺有中文名
  juhe_oil_key: ''                        # 可选，聚合数据「国内油价」的 key；留空不用
  juhe_weather_key: ''                    # 可选，聚合数据「天气预报」的 key；留空不用
  juhe_football_key: ''                   # 可选，聚合数据「足球联赛」的 key；留空不用
  timeout_ms: 15000                       # 单个接口请求超时
  image_timeout_ms: 8000                  # 渲染前预抓外链图的单张超时

# 指令行为
command:
  require_at_bot_in_group: false          # 群里发"回天日报"是否必须 @bot
```

> **常见配置项说明**:
> * **定时推送时间**：`report.cron / moyu.cron / bangumi.cron / drama.cron / variety.cron / movie.cron`
> * **定时推送开关**：`isAutoPush`（清缓存是 `cleanup.enable`）
> * **推送目标**：`groupList`（每个频道独立）
> * **失败重试**：`report.fetch_retry`（单模块）/ `report.push_retry`（整张重生成）
> * **显示哪些模块**：`report.modules`（日报）/ `moyu.modules`（摸鱼日历），锅巴里也能勾选；出图顺序固定，改完下一次出图即生效
>   * 两边都能放：`calendar` 万年历、`drama` 今日热剧、`variety` 今日综艺、`douban` 豆瓣一周口碑榜、`sports` 赛事赛程、`history` 历史上的今天、`epic` Epic 免费游戏、`gold` 今日金价、`rate` 今日汇率、`weather` 天气与预报、`air` 空气质量、`life` 生活指数、`oil` 今日油价、`quote` 今日一言
>   * 仅日报：`holiday` 摸鱼日历、`hot` 热搜、`anime` 今日新番、`six` 60S读世界、`news` 资讯
>   * 仅摸鱼日历：`tip` 摸鱼提醒、`timeline` 摸鱼时间轴、`salary` 发工资倒计时、`festival` 节日倒计时
>   * 默认：万年历和历史上的今天在摸鱼日历，今日新番、Epic、金价、汇率在日报；今日热剧、今日综艺、豆瓣口碑榜、赛事赛程、天气与预报、空气质量、生活指数、油价默认不开，要自己加上
> * **摸鱼配图画风**：`moyu.style`，可选 `all` 全员轮换（默认）、`claude` Claude 娘、`deepseek` DeepSeek 娘、`gemini` Gemini 娘、`chatgpt` ChatGPT 娘、`classic` 原版手绘（水豚等动物，上班日是联网的摸鱼图）；选几个就写成列表，选中的轮着出。节日假期：四位角色都选上时出四人合照，选了原版手绘时出原版节日图，都选就两种换着出；只选了其中几位时，出他们平时的休息图。假期里每天都出节日图，春节、劳动节、国庆各有几张合照换着来。元宵节、七夕、情人节、复活节、感恩节（美国和加拿大两个日期）、万圣节、圣诞节不放假，四位角色都选上时当天出合照，文案照常。每位角色每月有一天彩蛋：Gemini 娘 6 号、Claude 娘 14 号、DeepSeek 娘 17 号、ChatGPT 娘 30 号，只出选中的。万年历上会标出选中角色的生日，到了彩蛋日当天也会标出来。下一次出图即生效，当天已缓存的图也会按新画风重新生成。发 `#摸鱼日历菜单` 看示例图
> * **热搜来源**：`hot.source`，可选 `bili` B站（默认）、`weibo` 微博、`zhihu` 知乎、`baidu` 百度、`douyin` 抖音、`toutiao` 头条、`tieba` 贴吧、`quark` 夸克、`ithome` IT之家日榜；选的来源不可用时自动退回 B 站
> * **资讯来源**：`news.sources`，可选 `ithome` IT之家（默认）、`ai` AI资讯、`sports` 体育新闻、`football` 足球新闻、`basketball` 篮球新闻、`hackernews` Hacker News（英文）、`rss` 自定义（地址填 `news.rss_url`）；可以多选，每个来源一块，选得多时每块少放几条。某个来源不可用时用 IT 之家顶上
> * **今日一言内容**：`quote.sources`，可选 `hitokoto` 一言（默认）、`duanzi` 段子、`luck` 运势、`kfc` 疯狂星期四文案、`answer` 答案之书、`fabing` 发病文学（尺度偏大，群里慎用）；多选时每次出图随机挑一种
> * **豆瓣榜单**：`douban.lists`，可选 `movie` 电影、`tv` 国内剧集、`tv_global` 全球剧集、`show` 国内综艺、`show_global` 全球综艺，默认全选。榜单一周才更新一次，所以每天轮一个；想一次看全发 `#豆瓣榜`
> * **赛事**：`sports.leagues`，足球 `yingchao` 英超、`xijia` 西甲、`dejia` 德甲、`yijia` 意甲、`fajia` 法甲、`zhongchao` 中超、`zhongjia` 中甲、`jiangsu` 苏超（要填聚合数据的足球 key，没有别的来源），篮球 `nba`、`cba`，以及 `mlb` 棒球、`nhl` 冰球、`nfl` 橄榄球；模块显示今明两天的比赛，每个赛事最多 5 场，完整赛程和排名用指令看
> * **城市**：`local.city`，天气与预报、空气质量、生活指数、油价都按它显示，默认上海；填城市或区县名
> * **汇率币种**：`market.currencies`
> * **出图清晰度**：`render.scale`，对所有由插件渲染的图生效（60s早报是官方海报，不受影响）。日报 1 倍约 608px 宽 / 350KB，2 倍约 1216px 宽 / 1MB，3 倍约 1.6MB；下一次出图即生效，当天已缓存的图也会按新倍数重新生成。每周番剧图很长，2 倍约 3.5MB，嫌大可调低
> * **封面清晰度**：`render.cover_width`，150（小，省流量）/ 200（中）/ 400（大，默认）三档，今日新番、番剧图、热剧、综艺、豆瓣榜、Epic 的封面都按它取最接近的大小；大图拉取失败会自动退回
> * **聚合数据（可选）**：油价、天气和足球联赛可以再加一个备用来源，在 [聚合数据](https://www.juhe.cn/) 分别申请「国内油价」「天气预报」「足球联赛」接口，把 key 填到 `api.juhe_oil_key` / `api.juhe_weather_key` / `api.juhe_football_key`（只写在 `config.yaml`，不要公开）。不填也能正常使用；填了只在其它来源都不通时才查，节省次数。油价填了之后，海外也能查到 98# 汽油
> * **摸鱼日历单独设置**：上面的一言内容、豆瓣榜单、赛事、城市、汇率币种，摸鱼日历可以和日报不一样，写在 `moyu.content` 的 `quote` / `douban` / `leagues` / `city` / `currencies`；没写的项跟日报相同
> * **番剧列哪些**：`bangumi.min_watching`，番组计划上「在看」达到这么多人的才列出，默认 50，日番、国漫一样，热门的在前；开播两周内的新番不受限制，某天达标的不到 3 部时按人数补足 3 部。番组计划周表里没有的国漫从 TVmaze 补，每天最多 6 部。填 0 全部列出
> * **综艺地区**：`variety.regions`，可选 `CN` 国内（默认）、`KR` 韩国、`JP` 日本、`US` 美国、`GB` 英国，可多选；每天播的海外节目（早间新闻、深夜脱口秀）不列。海外的时间都换算成北京时间
> * **TMDB（可选）**：在 [TMDB](https://www.themoviedb.org/settings/api) 免费申请，把 API Key 或 API 读取令牌填到 `api.tmdb_key`（只写在 `config.yaml`，不要公开）。填了之后综艺更新表更全、写明第几集，海外综艺有中文名，日本综艺也能查到；不填时国内用追剧日历的周表，海外只有 TVmaze 的原名
> * **API 域名**：`api.six_base` 是主实例，可换成其它 60s 公共实例或自建的；不通时自动试 `api.six_backup` 里的备用实例，都不通再直接读官方或上游接口。60s 完全不能用时，所有模块仍能正常显示

> **💡 Cron 小贴士**：格式为 6 段「秒 分 时 日 月 周」。周字段写 `?`（Quartz 风格）或 `*` 效果相同，推荐写 `*`，如 `0 40 8 * * *`；锅巴面板里也会显示成 `*`。

### 锅巴面板（可选）

已安装 [锅巴插件 (Guoba-Plugin)](https://github.com/guoba-yunzai/guoba-plugin) 时，可在锅巴面板 →「插件」→「回天日报」里直接查看和修改上面全部配置项（推送时间、推送群、各类开关、重试参数、出图清晰度、接口地址等），无需手改 YAML。设置按功能分成几个标签页：日报、摸鱼日历、番剧、热剧和综艺、电影、出图和清理、接口和 Key。

- 面板显示的是 `default.yaml` 与 `config.yaml` 合并后的结果；**保存只写 `config.yaml`**，且只写入你改过的字段，`default.yaml` 永远不动，原有注释会保留。
- 推送时间 / 推送开关在面板保存后**立即重排定时任务，无需重启**；推送群、接口地址、重试参数等本就每次实时读取，也即时生效。
- 手动编辑 `config.yaml` 修改 cron 或开关时，仍需重启机器人生效。
- 群里的 `#日报推送开启/关闭` 与面板改的是同一份 `config.yaml`，两边互相可见；写入时都会保留文件里的注释。
- 安装或更新本插件后，锅巴需重启（或发送 `#锅巴重启`）才会识别到 `guoba.support.js`。

## 指令示例

* **手动出图**：`#回天日报` / `#60s早报` / `#摸鱼日历` / `#万年历` / `#今日番剧` / `#每周番剧` / `#历史上的今天` / `#epic免费游戏` / `#上海今日油价` / `#上海天气` / `#豆瓣榜`
* **摸鱼日历画风**：`#摸鱼日历菜单` 看菜单和示例图；`#摸鱼日历 deepseek` 临时用 DeepSeek 娘出一张；主人发 `#摸鱼日历 换 claude gemini` 把默认画风换成这两位轮换
* **群订阅**（群主/管理员/主人）：
  - 开启全部：`#日报推送开启`
  - 仅订阅摸鱼日历：`#日报推送开启 摸鱼`
  - 退订日报这一项：`#日报推送关闭 日报`
  - 查看本群状态：`#日报推送状态`
* **帮助图卡**：`#日报帮助`

## 数据源

- [60s API](https://github.com/vikiboss/60s)（60 秒读懂世界 / Epic / 历史 / 油价 / 金价 / 汇率 / 天气 / 豆瓣口碑榜 / 各平台热搜 / AI 资讯 / Hacker News / 段子等文案，油价地区表也取自该项目）
- 60s 早报纠错：上游偶尔会抓错文章，把几个月前的早报当成今天的，接口实例和 CDN 镜像还会缓存很久。插件会用公众号文章编号核对，发现是旧的就改读 60s 项目的 GitHub 仓库和静态站，都不对时用 [news.topurl.cn](https://news.topurl.cn/api) 的实时新闻顶上
- 赛事：懂球帝、腾讯体育、NHL / MLB 官方接口，备用 ESPN 和新浪体育
- 热剧更新表：[TVmaze](https://www.tvmaze.com/)（CC BY-SA）的国内播出表；综艺更新表：[ForwardWidgets](https://github.com/huangxd-/ForwardWidgets) 整理的追剧日历周表，海外的来自 TVmaze，填了 key 时再用 [TMDB](https://www.themoviedb.org/) 补充（This product uses the TMDB API but is not endorsed or certified by TMDB.）；封面和评分取自豆瓣，播出平台取自 TVmaze、豆瓣和百度百科。来源不通时先用上次存下的
- 本周电影：豆瓣（评分、类型）和猫眼（想看人数），哪个不通就只用另一个；都不通时用 TMDB（要填 key）
- 油价兜底：[汽油价格网](http://www.qiyoujiage.com/)（60s 的原始来源，国内可用）→ [聚合数据](https://www.juhe.cn/)（填了 key 才用）→ 东方财富（省级价格，海外也能用）
- [Bangumi API](https://api.bgm.tv/calendar)（番剧周日程；源站故障时自动切 [AniList](https://anilist.co/) 兜底）；播出平台取自 [bangumi-data](https://github.com/bangumi-data/bangumi-data)（CC BY 4.0）和 TVmaze，填了 TMDB 的 key 时国漫更全
- [Hitokoto](https://v1.hitokoto.cn/)（每日一言）
- [IT 之家 RSS](https://www.ithome.com/rss/)（IT 资讯）
- 放假与调休：[ShuYZ 中国节假日日历](https://github.com/lanceliao/china-holiday-calender)，备用 [chinese-days](https://github.com/vsme/chinese-days)，本地计算；联网取不到时用内置的一份，新一年安排未公布时用内置农历库推算节日
- 农历、节气、宜忌：[lunar-javascript](https://github.com/6tail/lunar-javascript)（已内置，本地计算）

## 风格自定义

- 主色调统一为派蒙星空蓝紫 `#5b6ec9`，想换主题改 `resources/*/main.css` 的 `:root --accent` 即可
- 派蒙立绘：`resources/huitian_daily/res/image/paimon.jpg`（已内置，原图来自 miao-plugin 的 `character-img/派蒙/01.jpg`，无外部依赖）
- 摸鱼日历配图：`resources/moyu/` 下的 `rest/`（原版手绘）、`claude/`、`deepseek/`、`gemini/`、`chatgpt/`（四位角色）和 `festival/`（四位角色的节日合照）均内置在插件里，不依赖外链；想改画风可替换对应 SVG 或调整 `moyu.style`
- 原版手绘沿用上班日那几张联网摸鱼图里的角色（水豚、眼镜猫、大眼蛙、白团子、短发女孩），重新手绘成休息版和节日版；图里的手写字用的是 [站酷快乐体](https://github.com/googlefonts/zcool-kuaile)（OFL 1.1）
- Claude 娘、DeepSeek 娘、Gemini 娘、ChatGPT 娘：角色形象出自 [ZipZipPipe](https://space.bilibili.com/4168597)，造型参考 [lmy414/ai-chan-sheets](https://github.com/lmy414/ai-chan-sheets) 的设定图，用 AI 重新绘制成 Q 版摸鱼场景，人物设定另参考萌娘百科的 [Claude 娘](https://zh.moegirl.org.cn/Claude%E5%A8%98)、[DeepSeek 娘](https://zh.moegirl.org.cn/DeepSeek%E5%A8%98)、[Gemini 娘](https://zh.moegirl.org.cn/Gemini%E5%A8%98)、[ChatGPT 娘](https://zh.moegirl.org.cn/ChatGPT%E5%A8%98)。均为同人作品，并非官方形象
  - **许可**：这四套图和节日合照按 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans) 共享，不适用本仓库的 MIT 许可，**不可商用**，详见各目录里的 `LICENSE.md`。商用的机器人请把 `moyu.style` 设为 `classic`，并删掉这四个目录和 `festival/`
  - **彩蛋**：都是原创小角色。Gemini 娘每月 6 号（网友设定的生日 12 月 6 日）是一对双子小星星；Claude 娘每月 14 号（网友设定的生日 3 月 14 日）是最初的原创版本，一头光芒似的橙色炸毛；DeepSeek 娘每月 17 号（DeepSeek 成立日 7 月 17 日）是深海小灯笼鱼；ChatGPT 娘每月 30 号（ChatGPT 发布日 11 月 30 日）是一颗龙蛋
- 想换立绘：放任意 jpg/png 到同一路径覆盖即可，CSS `object-fit: cover` 自适应

## 免责声明

* **开源性质**：Huitian-daily 为永久免费项目，基于 **MIT License** 协议向公众开放（四位角色的配图除外，见上文「风格自定义」）。
* **项目定位**：本项目主要面向 Yunzai-Bot 用户群体，旨在促进内部技术交流与学习。用户在使用过程中应严格遵守 MIT License 及当地法律法规。
* **第三方服务**：本项目所引用的第三方 API 均尽力遵循其官方使用准则。开发者不对该等 API 及其内容的合法性、准确性或稳定性作任何形式的担保。用户应自行评估并承担因调用第三方服务而产生的法律及相关风险。
* **素材声明**：内置的派蒙立绘 (`paimon.jpg`) 版权归 米哈游 / HoYoverse 所有，本项目仅作技术演示使用。
