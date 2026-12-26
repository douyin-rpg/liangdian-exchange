# Lumen Exchange（亮点交易所）

> GitHub 仓库：<https://github.com/douyin-rpg/liangdian-exchange>。GitHub 会把非 ASCII 的仓库名归一化，因此仓库 slug 使用 `liangdian-exchange`，项目中文名为「亮点交易所」。

> 当前线上入口：<https://coupon-platform110.vercel.app/>（Vercel 前端 + 香港 VPS 后端）。`coupon-platform110` 是沿用的 Vercel 项目名；Vercel 项目内已重新绑定本 GitHub 仓库，旧的抵扣券部署与环境变量已移除。香港 VPS 上同时运行着另一个独立的抵扣券（huiqiang）项目；Lumen 使用独立容器、端口、Nginx 站点与数据卷，不动对方的容器、配置或数据。架构与回源说明见下文「Vercel 混合部署」及「香港 VPS 多项目隔离边界」。

一体化数字资产交易平台：公开市场行情、零余额开户、三级团队返利、分层 KYC、USDT 链上钱包、币币兑换、永续合约、抵押借币、资产分析与个人收益率报告、后台审核与审计。前端无打包步骤，后端为原生 Node.js ESM + SQLite，随项目自带全部资源。

界面默认采用参考 Gate.com 公共页面设计的蓝白浅色皮肤：前台与独立后台统一使用 Gate 蓝主色、黑色顶栏、白/浅蓝灰面板、荧光黄绿强调按钮，以及新的线框图标系统；手机端与桌面端同步适配。

> 当前交付已实现真实 USDT-TRC20 / USDT-ERC20 的**充值地址派生、链上到账扫描、确认数入账、提现审核、签名广播和确认结算**。尚未在公开主网用真实资金广播验收；小额上线前请在测试网或受控地址完整走一遍充值、出款、失败退款与备份恢复。界面与接口不再使用“本地虚拟资金”口径，银行卡提现为后续法币通道预留，当前链上模式不发起银行卡出款。

## 快速开始

需要 Node.js 24（最低 22.5，内置 `node:sqlite`）。项目没有 npm 第三方依赖，无需 `npm install`。

```powershell
# Windows PowerShell；默认就是真实链上钱包模式
node server/src/index.js

# 全新开始（删除数据库，不删除钱包助记词；仅限开发/测试）
node server/src/reset.js
node server/src/index.js
```

- 前台：<http://127.0.0.1:4317/>
- 管理后台：<http://127.0.0.1:4317/admin.html>
- 初始管理员：`admin` / `Admin1234!`（首次启动后请立即改密；可由 `ADMIN_INITIAL_PASSWORD` 指定）。公开部署或公开演示后不要继续使用默认密码。
- 新注册用户余额为 **0 USDT**，没有一键体验账户或注册赠金。邀请注册可带 `?ref=<8位邀请码>`。
- 首次以链上模式启动时，如果未配置助记词且允许自动创建，会生成 `data/wallet.mnemonic`（权限 0600，Git 忽略）以及 `data/sandbox.db`。备份、迁移和重置的注意事项见下文。

Windows 也可以使用 `sandbox.cmd`：`start`、`reset`、`test`、`onchain-e2e`、`account-e2e` 等。

## 当前功能

| 模块 | 功能 |
| --- | --- |
| 首次访问 | 蓝黑色动效落地页：公开市场数据卡、核心功能、账户安全说明、四步入驻指南；背景网格/极光/星链、实时价格卡、行情折线、按钮高光、卡片鼠标聚光与滚动入场动画；首屏行情折线可悬停/点击查看任意时间点的价格和涨跌；手机端自适应并尊重 `prefers-reduced-motion`。登录/注册弹窗；保留五语切换。 |
| 官网与浏览器安装 | 全英文独立官方安装页 `/download`（别名 `/install`）：深色 midnight editorial 视觉，一个入口覆盖 iPhone/iPad、Android、HarmonyOS 与桌面浏览器；自动识别设备并高亮对应步骤，支持 Chrome/Edge 原生安装提示，无提示时引导到对应浏览器菜单的“Install app / Add to Home Screen”，含设备指南、体验亮点、三步安装、FAQ 与页内 CTA；带 PWA manifest、应用图标、Service Worker 离线页与落地页/登录页安装入口。**这是浏览器网页应用（PWA），不是 IPA / APK / HAP 原生安装包**；iOS 不能从网页直接安装 IPA（需 App Store/TestFlight 等），HarmonyOS NEXT 原生应用也需应用市场分发。 |
| 总览与行情 | 内置 43 个交易对（15 个基础资产 + 28 个新增热门币种）：Gate.io 公开实时行情刷新价格、24H 涨跌、最高/最低、成交额与盘口，CoinGecko 提供补充市值、1H/7D、7 日走势与新增币种图标（交易所映射：EOS→A/Vaulta、GOLD→XAUT）；平台币由后台币种管理动态扩展，行情与交易页实时使用最新币种目录。 |
| 登录与注册 | 登录/注册采用 Gate.com 风格独立双栏页面：登录支持邮箱/用户名、手机号（+86 等常见区号）与二维码三种方式；注册支持邮箱和手机号、昵称、可选邀请码、密码显示切换与分层校验。认证弹窗全屏进入，手机端自动隐藏左侧品牌区并改为单栏布局。 |
| 币对行情 | Gate 同款“币对行情”列表：名称/币种图标、最新价与 ≈ USD 折算、24H 涨跌、24H 成交额、市值、自选星标、搜索、排序、涨跌幅/成交额/自选筛选、详情弹窗（24H 高低/成交额/市值/流通量/价格区间 + 24h 迷你走势）和直达交易。支持后台自定义币种动态追加，内置 43 对之外还可展示管理员上架的交易对。 |
| 交易所榜 | 15 家交易所来自 CoinStats 公开榜单：24H/7D/30D 成交量、市场数、成交量日变化（非价格变化）、上线日期与每日表现卡。 |
| 交易台 | 参考 Binance 现货终端的三栏布局：顶部币对/现价/24H 统计与站内「热门交易对」快捷条（点击只切换站内 `#/trade?symbol=…`，附实时价/涨跌），紧接「持仓收益率」条（未实现收益率、持仓均价、持仓数量、持仓市值、未实现盈亏、账户累计收益率，`—` 表示无有效成本）；桌面 1440 按「订单簿左｜K 线中｜下单右」排列（`styles-gate-binance.css`, 258px / 1fr / 302px），K 线支持 1m/5m/15m/30m/1H/4H/1D、MA5/10/30、OHLC 十字线、滚轮/双指缩放、拖动平移、复位、全屏，盘口含买卖十档/中间价/点差/买卖力量，点击盘口档位可自动切到限价并填入价格；下单支持市价委托、限价委托、条件限价（trigger price + limit price，最新价首次达到触发价后才进入限价委托）、只做 Maker（post-only）、比例、手续费预估、冻结/撤单；底部当前委托、历史委托、成交记录、交易机器人四个页签。手机端保持图表→下单→盘口顺序，并支持双指缩放 K 线、单指拖动与轻触查看 OHLCV。内置币 K 线/成交额来自 Gate.io 实时现货蜡烛，后台新增币使用可配置的历史模拟 K 线。 |
| 交易机器人 | 登录后主导航「机器人」进入 `#/bots`：策略市场展示现货网格、合约网格、合约马丁格尔、趋势跟踪、期现套利五种策略；可按金额、交易对、价格区间、杠杆/加仓/止盈止损等参数创建，并查看我的机器人、详情（本金/估值/累计盈亏/累计收益率/参数/成交记录）、停止并释放本金。运行采用服务端后台 tick + 实时行情结算的受控模拟引擎（`server/src/bots.js`），占用资金冻结在 USDT 可用余额、停止返还；仅做平台内模拟执行，不接真实交易所、不自动提币；合约页机器人卡片直接深链到 `#/bots?strategy=…` 对应创建表单。 |
| 币币兑换 | USDT 与全部在架平台币即时兑换；按公开行情报价，手续费 0.30%，成交后余额与资金流水同步写入。所有兑换记录可查。 |
| 合约交易 | 参照 Gate 永续合约终端布局：顶部行情概览、快捷合约带、保证金快捷划转条、实时 K 线 / 盘口 / 下单三栏；支持 1–50× 杠杆与快捷预设、保证金比例、开仓价值/强平价/强平距离/保证金率/预估盈亏、止盈止损与盘中修改、保证金划转、风险条、市价平仓、维持保证金率 0.5% 与自动强平/结算。账户新增「未实现收益率 (ROE)」卡（未实现盈亏 ÷ 占用保证金）并同步到顶部行情带；历史成交新增逐笔收益率列。底部当前持仓、历史仓位、资金流水、交易机器人四页签；`?tradModel=strategybot` 直接打开机器人页签。机器人卡片现直接进入 `#/bots?strategy=…` 的策略创建表单，由服务端模拟引擎负责运行。手机端优先呈现行情与 K 线，再依次为下单、盘口、划转、账户工具与机器人页签。 |
| 借币 | 以 USDT 为保证金借入平台币：最高 LTV 50%、强平线 80%、日利率 0.05%、最长 30 天；支持随时还币、释放保证金。 |
| 锁仓挖矿 | 7 档 USDT 锁仓产品（1/7/15/30/60/90/120 天，原前台“理财”入口并入合约，锁仓继续独立展示）；按日单利，前 3 档可提前赎回并扣本金 2% 违约金。产品可由后台新增、编辑、下架或删除。 |
| USDT 钱包 | 每人在 TRC20 / ERC20 各有独立充值地址与二维码；链上确认后自动入可用余额；提现要求 KYC Lv1、绑定本人地址、审核、链上广播、确认后完成；提现失败自动解冻。管理员可在「用户管理 → 用户详情 → 充值地址管理」修改 TRC20/ERC20 充值地址（必须填写至少 2 字原因并写审计日志）；留空可恢复系统派生地址。地址完整性校验码用服务端密钥 HMAC-SHA256 保护，启动时校验并补签系统派生地址；数据库被篡改会返回 `DEPOSIT_ADDRESS_TAMPERED` 并在后台标记异常。手动地址不由平台派生，平台无法用该地址签提现，旧地址也不再扫描入账。 |
| 团队与分享 | 8 位邀请码、专属链接、本地 SVG 二维码、三代成员、团队充提统计、返利记录。邀请人充值审核入账后按层级比例发放 USDT 返利。 |
| 身份认证 | Lv1：签发国家/地区（初始必须选择「请选择国家或地区」，不再默认中国大陆）、证件类型（身份证/护照）、证件姓名与号码、正反面照片；Lv2：Lv1 通过后补充手持证件自拍。后台人工审核；图片本地保存。 |
| 总账户中心 | Binance 风格个人中心：左侧分组导航 + 右侧概览；深蓝渐变账户 hero 展示系统头像（8 款可选，点击进入资料设置）/昵称/UID/VIP 等级（不再显示加入日期；也不再在个人主页展示认证状态，认证入口仍保留）、预估总资产、今日盈亏、累计收益率、可用余额、邀请码以及充值、提现、闪兑按钮。顶栏头像与个人中心头像统一进入 `#/account`。下方有资产概览（现货钱包、合约权益、待结收益、负债）、快捷服务、市场热点、邀请奖励、身份与安全、最近订单；手机端折叠为顶部横向导航和纵向卡片。身份认证、钱包、银行卡、安全设置、默认法币、五语切换、分享、团队、在线客服、资产分析、关于入口全部保留。 |
| VIP 等级与权益 | 参考币安 VIP 的 6 档等级（VIP 0–5）：按近 30 天现货成交额 + 合约开仓名义金额滚动评定，不收取购买费用。门槛 0 / 10,000 / 50,000 / 250,000 / 1,000,000 / 5,000,000 USDT；现货手续费 0.10% / 0.08% / 0.06% / 0.04% / 0.02% / 0.00%；单笔提现上限 100,000 / 150,000 / 250,000 / 500,000 / 1,000,000 / 2,000,000 USDT（依次为 VIP 0–5）。个人中心展示当前等级、距离下一级进度与完整权益表；交易台预计手续费随等级实时变化，提现校验使用该用户对应上限。手续费只对生效后的新成交生效，历史成交不追溯（订单保存 `fee_bps`）。 |
| 管理后台 | 运营总览、用户管理（搜索、详情、停启用、可用余额调整）、资金审核、认证审核、业务规则、币种管理、锁仓产品管理、管理员与 TOTP 2FA、全链路审计日志。 |
| 在线客服 | 登录后从主导航「客服」进入 `#/support`：规则型智能应答、充值/提现/身份认证/账户安全/交易等快捷问题、推荐追问、一键转人工、会话列表与新建咨询、等待接入提示、关闭/重开与 1–5 星评价。管理后台「客服工作台」`#/support` 提供 5 个 KPI、7 个筛选、搜索、会话详情抽屉、优先级、人工回复、关闭/重开、未读标记与全链路审计。智能应答由内置规则提供，不依赖外部大模型，也不替代人工审核结论。 |
| 平台公告 | 登录后主导航「公告」进入 `#/announcements`：暗金专业公告中心，包含置顶最新公告、分类筛选（最新公告 / 产品更新 / 规则说明 / 风险提示 / 维护通知）、搜索、阅读计数、分页和文章详情；后台「平台公告」可新建草稿、编辑、发布、置顶、排序或删除，所有变更写入审计。内置上线、风险、充值、KYC、PWA 等种子公告。 |
| 资产分析 | 资产页新增「个人收益率与资产分析」：累计收益率、累计盈亏、今日盈亏、净投入，并可进入独立的 `#/analytics` 资产分析报告。报告支持 1/7/30/90/180/360 天与自定义日期区间，展示总资产、累计/今日盈亏、区间资产变化、区间收益率、净转入转出、期初/期末资产、区间高低点、资产走势、资产构成、现货/合约交易分析、收益来源（邀请返利、锁仓、理财）和完整口径说明。资产快照每分钟自动采集，访问报告时也会补录；充提等外部资金流不计入收益。 |
| 多语言 | 简体中文、English、日本語、한국어、Español；已保存的 `lumen_locale` 优先，未选择过语言时按浏览器语言（非中文环境默认 English）。新交易页面、合约、KYC 与收益率文案均接入五语。 |
| 界面外观 | 默认 Gate.com 风格浅色皮肤（`data-skin="gate"`）：Gate 蓝主按钮、荧光黄绿主 CTA、黑色顶栏、白/浅蓝灰卡片与轻边框；前台与后台统一换肤。保留原有曜石黑、星云蓝、翡翠绿图表/强调配色与星链粒子动效；系统开启“减少动态效果”时动画关闭。 |

落地页动效由 `public/styles-landing-motion.css` 与 `public/js/views/login.js` 的 `enhanceLandingMotion()` 提供。布局与内容不使用 `opacity:0` 的永久隐藏；滚动揭示由 IntersectionObserver 驱动并预留降级，系统开启“减少动态效果”时全部动画关闭、内容直接可见。动效参数集中在 CSS 自定义变量中，可按需调整。

首页（落地页首屏）与登录后总览的 BTC 走势图由 `public/js/charts.js` 的 `areaChart` + `bindAreaChart` 提供。鼠标移入会显示十字准线、具体时间和价格、相对前一点的涨跌幅；点击可固定查看，再点同一点或按 Esc/移出解除；支持 Tab 聚焦、左右方向键/Home/End 移动点位、Enter/空格固定。总览数据使用 `/api/markets/BTC%2FUSDT/history` 的 24h 时间点，并在每 30 秒行情刷新时重绑到新的曲线。

现货与合约 K 线共用 `public/js/pro-chart.js`。桌面端支持滚轮缩放、拖动平移、十字光标/OHLCV 提示、MA/VOL 开关、周期切换、复位与全屏；手机端支持双指 pinch 缩放蜡烛数量、单指平移、轻触固定/取消提示。全屏会在竖屏（390×844）与横屏（844×390）填满整个视口并隐藏页面顶栏/底部 Dock，支持退出回到正常图表；`public/styles-mobile-pro.css` 还在窄屏隐藏冗余的行情带与快捷条、让盘口更紧凑，并保证输入控件使用 16px 字号、只通过 CSS `touch-action` 管理手势。图表 surface 使用 `touch-action: pan-y` 并在图表手势期间阻止页面缩放；`visualViewport.scale` 保持不变，页面不产生横向溢出。触屏事件与鼠标事件分开处理，指针离开后不会残留浮层。

界面换肤位于 `public/styles-gate.css`（前台）与 `public/admin-gate.css`（管理后台）；`public/js/icons.js` 的图标集来自 IconPark Outline（Apache-2.0，通过 Iconify 公共集合取得并内嵌，离线可用），`public/assets/gate/` 保存从 Gate.com 公共首页视觉参考中提取的 8 个 SVG（来源与商标归属见该目录 `SOURCE.txt`）。这只是外观与公开图标资源的参考实现，不代表与 Gate.com 有任何合作或官方背书；上线前请按自己的品牌与授权替换相关商标素材。

## 链上 USDT 钱包

## 浏览器安装与官方入口

打开 <http://127.0.0.1:4317/download>（或 `/install`）进入 Lumen 官方安装页。部署到公网时请使用 HTTPS；浏览器只允许安全上下文注册 Service Worker、显示安装提示。

- **iPhone / iPad**：Safari 打开官网安装页 → 分享 → 添加到主屏幕。
- **Android**：Chrome / Edge 打开 → 菜单 → 安装应用（部分浏览器显示“添加到主屏幕”）。
- **HarmonyOS**：华为浏览器等支持 PWA 的浏览器打开 → 菜单 → 添加至桌面/安装应用；HarmonyOS NEXT 的原生 HAP 分发仍应走华为应用市场。
- **桌面**：Chrome / Edge 使用地址栏安装图标或浏览器菜单 → 安装 Lumen 网页应用。

入口：`public/download.html`、`public/styles-official.css`、`public/js/official.js`、`public/js/pwa.js`、`public/js/i18n-official.js`、`public/manifest.webmanifest`、`public/sw.js`、`public/offline.html`、`public/assets/app/*`。`server/src/app.js` 为 `/download` / `/install` 映射安装页，并返回 `.webmanifest` 的正确 MIME；`public/js/main.js` 引入 PWA 注册，落地页与登录页头部/移动菜单/页脚均带“安装 App”入口。

Service Worker 只缓存 Lumen 自身外壳和离线页（`lumen-shell-v2`），不缓存 `/api`、跨域行情或账户数据；静态资源先回缓存并在后台刷新，导航请求 6.5 秒超时后回退缓存外壳/`public/offline.html`。`public/js/api.js` 默认 15 秒超时，启动会话检查 8 秒。PWA 安装后与普通浏览器访问共用同一个网址、账号与数据。

验收：`node scripts/pwa-smoke.mjs`（桌面 / iPhone / Android / HarmonyOS UA、manifest、安装提示与引导、图标、Service Worker、落地页入口，44/44 通过）；`node scripts/pwa-offline-check.mjs`（暂停本地服务后验证未知路由回退离线页并恢复服务，4/4 通过）。报告与截图在 `artifacts/pwa/`。

安装页在 2026-12-26 改为全英文重设计：`download.html`、`styles-official.css`、`js/official.js` 与 `manifest.webmanifest` 同步更新；保留原来的设备检测、native install prompt、无提示回退、Service Worker 与 `/download`、`/install` 路由。桌面 1440px 与 iPhone / Android / HarmonyOS 的 390px 查看均无横向溢出；`scripts/pwa-smoke.mjs` 的英文断言和 no-CJK 检查 **44/44** 通过，截图在 `artifacts/pwa/`（`download-desktop-fold.png`、`download-ios-full.png` 等），分区截图在 `artifacts/official-redesign/`。

## 在线客服

- 用户端：`#/support`，服务端模块 `server/src/support.js`，界面 `public/js/views/support.js`、`public/styles-support.css`。登录用户首次进入自动创建会话并收到规则欢迎语；支持充值到账、提现审核、身份认证、账户安全、交易问题与安装 App 等快捷问题；可输入 2000 字内消息、随时转人工、关闭/重新打开会话，关闭后 1–5 星评价与选填评价内容。
- 管理后台：`admin.html#/support`，界面在 `public/admin.html` 与 `public/admin-support.css`。运营人员可看 KPI、状态标签（all/open/waiting/assigned/priority/bot/closed）、搜索、打开会话详情、设优先级、回复、结束与重新打开；首次打开详情会清除未读标记；所有回复、关闭、重开、优先级变化写入后台审计。RBAC 中新增 `support:read` / `support:write`：超级管理员、运营可操作，审计员只读。
- 数据表：`support_conversations`、`support_messages`，由 `initSupport(db)` 在启动时自动建表/迁移。消息角色为 `user` / `bot` / `agent` / `system`；一轮人工回复会把状态从 `waiting` 推进到 `assigned`，管理员结束进入 `closed`；用户或管理员可重开回 `waiting`/`assigned`。用户只能读写自己的会话（他人会话返回 404），后台接口走管理员会话鉴权。
- 主要接口：`GET /api/support`、`POST /api/support/conversations`、`GET /api/support/conversations/:id`、`POST /api/support/conversations/:id/messages|escalate|reopen|close|rating`；`GET /api/admin/support`、`GET /api/admin/support/conversations/:id`、`POST .../reply|close|reopen`、`PATCH .../priority`。所有回复带 `adminName`；未读分为用户未读与管理端未读。
- **独立客服控制台**：`public/support-console.html` + `public/js/support-console.js` + `public/styles-support-console.css`，从后台客服工作台可打开。三视图（会话收件箱 / 话术库 / AI 回复）固定左侧导航，顶部横栏支持提示音开关、中文/English 语音选择与试听，3 秒轮询自动刷新会话和未读；有新客户消息时播放 WebAudio 提示音并用浏览器 SpeechSynthesis 播报（支持 `zh-CN`、`zh-TW`、`en-US`）。独立登录复用管理员会话/Cookie，不依赖 admin.html 的页面脚本。
- **快捷话术库**：`support_quick_replies` 表，默认包含问候、充值核查、提现进度、身份认证、确认转人工、结束语 6 条；控制台内可新增、编辑、启用/停用、排序、删除，回复会话时可一键填入回复框再发送。后台 API 包括 `/api/admin/support/quick-replies` 的列表、新建、编辑、删除。
- **可配置 AI 回复**：`support_ai_settings` 表保存启用状态、OpenAI 兼容 Chat Completions 端点、模型、系统提示词及 API Key。控制台「AI 回复」页可保存配置、测试连接；API Key 只存服务端、不回显，页面仅显示是否已设置。启用后用户发给智能客服的非转人工消息优先走配置的接口；未启用、超时或请求失败会自动回退原有本地规则回复，不阻塞用户。AI 回复仍只读取会话文本，不会访问用户资金或替代人工审核。当前默认未配置、未启用外部 AI。

## 平台公告

`server/src/announcements.js` 管理公告数据与种子内容，表 `platform_announcements` 包含分类、状态、置顶、排序、摘要、正文、阅读数与发布时间；启动时自动建表并补齐初始公告。公开接口无需登录：`GET /api/announcements?category=&search=&page=&pageSize=`、`GET /api/announcements/:id`（仅已发布，记录阅读数）；后台接口 `GET/POST/PATCH/DELETE /api/admin/announcements` 受 `announcements:read` / `announcements:write` 权限和审计保护。前台页面在 `public/js/views/announcements.js`，样式 `public/styles-announcements.css`，主导航新增「公告」；管理页在 `public/admin.html` 的 `#/announcements`，样式 `public/admin-announcements.css`。暗色公告页使用更高优先级的 Gate 作用域样式覆盖浅色通配文字色，并对 1440、390 两档验证无横向溢出。

## 资产分析与个人收益率

资产页的 `#/analytics` 入口与概览卡片使用同一份数据：`GET /api/analytics/overview` 返回 `totalAssets`、`totalPnl`、`totalReturnPct`、`totalNetContributions`、`todayPnl`、`todayReturnPct`、`todayBaselineAt` 和 `components:{spot,contract,receivables,liabilities}`。`GET /api/analytics/report?range=7d` 返回所选区间的 `summary`（区间变化、区间收益、收益率、净流入、期初期末、高低点）、`series`、`trading`（现货/合约实现盈亏）、`income`（返利/锁仓/理财）与 `components`。`range` 支持 `1d`、`7d`、`30d`、`90d`、`180d`、`360d`、`custom`；自定义区间用 `start=YYYY-MM-DD&end=YYYY-MM-DD`，最长 366 天。

- 净资产口径：现货钱包余额及按公开现价折算的持仓 + 合约账户权益 + 未到期的锁仓/理财应计待结收益 − 借币应计本息；累计净投入只统计充值、提现（按实际净流出）与后台调整等外部资金流。累计盈亏 = 净资产 − 累计净投入；区间收益 = 期末资产 − 期初资产 − 净转入转出，充值与内部交易不当作盈利。净投入或期初资产不大于 0 时，对应收益率显示 `—` 而不是虚构百分比。
- 数据在 `asset_snapshots` 表（按用户、时间索引；60 秒内重复访问不重复写）。服务端每 60 秒对所有正常用户采样一次；首次访问报告时会记录当前基线，并如实告知“自某时点开始统计”。余额与行情刷新后，重新打开或刷新报告即可看到最新数值。
- 实现：`server/src/analytics.js`（`initAnalytics`、`analyticsOverview`、`assetReport`、`captureAnalyticsSnapshots`、`netContributions`），`public/js/views/analytics.js`、`public/styles-analytics.css`；入口路由与导航在 `public/js/main.js`，资产页卡片在 `public/js/views/portfolio.js`。
- 英文/五语词典：新增 `#/analytics` 与资产页卡片后重建为 **1129 条源文案 × 4 目标语言**；英文报告页和资产页无业务中文残留（`artifacts/analytics/i18n-report.json`，脚本 `.tmp/check-analytics-i18n.mjs`）。
- 实时持仓收益率：`services.portfolioSnapshot()` 返回 `spotPositions`（逐币种数量、移动加权平均成本、成本市值、市值、未实现盈亏、收益率；缺成本时返回 `hasCostBasis:false` 而不是 0）；`contracts.contractOverview()` 的 `account` 增加 `unrealizedRoePct`、`realizedPnl`、`marginUsagePct`，平仓记录带 `roePct`。现货交易台显示持仓收益率条并随实时价格刷新；合约页显示 ROE 卡与历史收益率列。成本法：现货按成交金额的移动加权平均，合约 ROE = 未实现盈亏 ÷ 占用保证金。

## 链上 USDT 钱包

实现位于 `server/src/chain-wallet.js`。默认 `WALLET_MODE=onchain`；测试夹具使用的 `ledger` 模式不是默认行为。

### 充值

1. `GET /api/wallet/overview` 按用户 ID 派生每网络唯一地址：EVM 路径 `m/44'/60'/0'/0/<userId>`，TRON 路径 `m/44'/195'/0'/0/<userId>`。可重复恢复，不把同一地址复用于多个用户。
2. 后台钱包同步器按配置轮询：Ethereum 用 `eth_getLogs` 分块读取 USDT `Transfer` 到已分配地址的日志；TRON 使用 TronGrid 的 TRC20 交易列表并用 `gettransactioninfobyid` 核对区块高度与回执。
3. 达到确认数（默认 ERC20 12、TRC20 19，可配置）后，事务内写入 `deposit_orders`（approved）、余额账本 `deposit`、三级返利入账和返利记录。用 `chain_key` 唯一约束保证重扫不重复入账。
4. 未达到确认数不入账。充值页面不再接受手工金额、测试哈希或“生成凭证”。旧账本模式的接口保留给测试，链上默认模式后端拒绝手工提交。

### 提现

1. 用户必须 **KYC Lv1 通过**，并先在钱包地址簿绑定本人 TRC20 或 ERC20 地址；银行卡选项不会在链上模式发起出款。
2. 提交时校验可用余额与提现金额精度（USDT 链上最多 6 位小数），按提交时的可配置百分比手续费计算净额（默认 2%）。`available -= amount; locked += amount`，保存 `pending` 提现和 `withdrawal_hold` 流水。
3. 超级管理员后台审核；链上模式下将订单置为签名中、用运营方助记词签名并保存 `raw_tx` / 真实 `txHash`，再广播到对应 RPC。广播期间状态为 `reviewed` + `chain_status`（`broadcast_pending` / `pending_confirmation` / `broadcast_failed`），**只有链上达到确认数后才置为 `paid`，并扣除冻结额、写入 `withdrawal` 流水**。
4. 链上回执失败时自动退回冻结金额并记 `withdrawal_refund` 流水，不能把失败包装成已付款。广播失败允许用同一签名交易重试；没有“生成假交易哈希并标记已打款”的链上路径。

### 状态 JSON

`/api/wallet/overview` 的充值/提现记录包含 `walletMode`、网络、金额、手续费、净额、`txHash`、`confirmations`、`chainStatus` 和审核人；充值记录还包含来源地址与区块高度。提现记录中 `pending`/`reviewed` 分别对应提交待审、已审核进入出款流程；实际链上状态看 `chainStatus`。

## 注册、返利、KYC 与后台

- 注册：用户名、显示名称、密码（至少 8 位且含字母与数字）、可选邀请码；新用户零余额。无效邀请码拒绝。
- 团队：每个用户唯一邀请码；关系在注册时绑定且不可更改；直推/二代/三代依次向上查找。返利只在被邀请人的**充值确认入账**时按当前设置发放，每笔充值每个层级只发一次；后台修改比例只影响之后入账的充值。
- 默认费率：提现手续费 2%；一代返利 1%、二代 0.1%、三代 0.01%（后台可改，每项范围 0–20%）。
- KYC：图片在浏览器压缩成 JPEG 随 JSON 提交；后端请求体上限 6 MB。Lv2 必须在 Lv1 通过后提交。后台审核的通过/驳回、原因、操作人、时间写审计日志。
- 绑定：Lv1 通过后才能绑定地址或银行卡；地址格式和归属校验；银行卡只保存脱敏展示所需的品牌、后四位等。当前链上模式提现仅支持加密地址。
- 管理角色：`super_admin`（全部）、`operator`（审核、用户管理，无打款与系统设置）、`auditor`（只读）；越权返回 403 并审计。超级管理员的 TOTP 2FA 在账号安全中配置，密码登录后需一次性验证码。
- 币种管理：后台可新增/编辑/上架/下架/删除平台币种，自定义交易代码、名称、价格、24H 涨跌、成交量、流通量、颜色与排序；新币自动进入行情、交易、兑换、合约、借币等使用在架币种的页面。历史成交与下单记录不会因下架丢失。上架还可配置币种图标与 K 线表现，详见下节。**内置 15 币的行情、成交量和 K 线涨跌由实时市场数据驱动，后台接口会拒绝改写这些字段；只有后台新增的币种可以自定义 24H 累计交易量及 K 线模式、周期、根数、波动率。**
- 锁仓产品管理：后台可新增/编辑/上架/下架/删除产品并设置期限、日利率、起投/上限与提前赎回规则；前台锁仓页实时读取最新产品。

### 币种图标与实时 K 线

- 图标两种来源：`自动生成` 按品牌色、样式（orb / ring / tile / mono）和 1–4 位字符即时生成 SVG；也可上传 PNG、JPEG 或 WebP（≤300KB，后端校验文件签名）。自定义币图标由 `GET /api/coin-icons/<base>` 提供，内置币使用 `public/assets/coins/` 的本地图标；后台弹窗修改样式/字符/上传后调用 `POST /api/admin/coins/icon-preview` 实时预览。
- 每只新上架币种可设置 K 线周期（1 / 5 / 15 / 30 / 60 / 240 / 1440 分钟）、根数（12–240，默认 120）、走势形态（跟随 24h 涨跌 / 横盘震荡 / 冲高回落 / 探底回升 / 宽幅震荡）及波动率。系统用确定性随机算法按这些参数生成首尾一致的历史 OHLCV K 线和成交量，并保存到 `price_candles`；编辑币种参数会重新生成。内置币则使用 Gate.io 现货实时 K 线与 24h 成交额，定时及按需拉取后写入 `market_candles` 缓存。
- `GET /api/markets` 返回自定义币的 `iconUrl` 与 K 线配置；`GET /api/markets/:symbol/history` 同时返回 `candles`、`points`（兼容字段）及 `candleSource/isLive/sourceLabel/updatedAt`。交易页和合约页都以蜡烛图 + 成交量展示；实时 tick 更新当前价格，内置币 K 线会定时并支持 `?fresh=1` 在切换周期时重新从源站拉取。
- 实现位于 `server/src/coin-icons.js`（自动图标、上传校验、SVG 响应）、`server/src/kline.js`（K 线参数、确定性 OHLCV 生成、落库和实时 tick 合并）与 `server/src/market-candles.js`（Gate.io ticker/蜡烛图、缓存、映射和盘口模型）；后台由 `public/admin.js` 的币种弹窗配置。

## 配置

复制 `.env.example` 为 `.env` 并填写。关键变量：

| 变量 | 默认 / 说明 |
| --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `4317`；容器内设为 `0.0.0.0`。 |
| `DB_PATH` | `data/sandbox.db`；容器内 `/app/data/sandbox.db`。 |
| `WALLET_MODE` | `onchain`（默认）；`ledger` 仅开发/历史回归用。 |
| `WALLET_MNEMONIC` / `WALLET_MNEMONIC_FILE` | BIP-39 助记词或其文件。`WALLET_MNEMONIC_AUTO_CREATE=1` 时首启生成 12 词并写文件，权限 0600。 |
| `ETHEREUM_RPC_URL` / `TRON_RPC_URL` / `TRON_API_KEY` | 默认公共 Ethereum RPC 与 TronGrid；生产请使用自有节点/索引服务与 API key。 |
| `USDT_ERC20_ADDRESS` / `USDT_TRC20_ADDRESS` | 默认 Ethereum / TRON 主网 USDT 合约。 |
| `ETH_CONFIRMATIONS` / `TRON_CONFIRMATIONS` | 12 / 19。 |
| `WALLET_CONFIRM_POLL_MS` | 钱包同步器独立轮询间隔，默认 15000 ms；每轮先扫描充值，再检查广播中的提现，与行情刷新周期相互独立。 |
| `WALLET_START_LOOKBACK` / `WALLET_MAX_BLOCK_RANGE` | 首次回看 200 块，单次 200 块。 |
| `ADMIN_INITIAL_PASSWORD` | 初始管理员密码，仅首次建库有效。 |
| `LEGACY_FIXTURES` | 仅供历史浏览器测试的夹具开关；`NODE_ENV=production` 时强制失效。不要在生产开启。 |
| `LIVE_DATA` / `REFRESH_MS` | 公开行情替代/名单及市值刷新间隔。 |
| `REALTIME_REFRESH_MS` / `CANDLE_REFRESH_MS` | 内置币 Gate.io 行情与 K 线定时刷新间隔，默认 15000 / 30000 ms。 |

`data/wallet.mnemonic`、`.env` 和数据库已在 `.gitignore` 中；不要提交或通过聊天发送真实助记词。**助记词一旦丢失，所有派生地址的资产都无法控制；一旦泄露，资产可被转走。** 迁移服务器时请同时迁移数据库和助记词，并妥善离线备份。

## 云端部署

仓库包含 `Dockerfile`、`docker-compose.yml`、`.env.example`。镜像基于 Node 24，无构建步骤；`/app/data` 是持久的数据库和助记词卷。

```bash
cp .env.example .env
# 修改 .env：管理员初始密码、RPC、主网/测试网地址及确认数等
docker compose up -d --build
docker compose logs -f lumen
```

- compose 只把端口绑定到宿主机 `127.0.0.1:4317`。公网请在前面加 HTTPS 反向代理（Caddy/Nginx），不要直接裸露 4317。
- 首次启动会创建 `/app/data/sandbox.db` 与 `/app/data/wallet.mnemonic`（命名卷 `lumen_data`）；备份用 `docker compose cp` 或卷快照同时取出两者并加密保存。
- 更严格的生产环境可关闭自动创建：`WALLET_MNEMONIC_AUTO_CREATE=0`，通过 Docker secret/宿主机只读文件路径提供 `WALLET_MNEMONIC_FILE`。不要用 `WALLET_MNEMONIC` 写入镜像或提交到仓库。
- 单机多进程/多节点共享 SQLite 不适合横向扩展。当前版本适合单实例容器 + 持久卷；继续扩展时应迁到托管 PostgreSQL + Redis/队列 + 对象存储保存 KYC 图片，并把链同步器拆为独立 worker。仓库尚未内置 PostgreSQL 迁移；`node:sqlite` schema 与事务封装都集中在 `server/src/db.js` / `chain-wallet.js`。
- 上线前设置 `NODE_ENV=production`、强随机管理员密码、自有 RPC、备份恢复演练，以及按所在司法辖区完成合规与资金托管审查。

### Vercel 混合部署（当前线上方案）

线上地址为 <https://coupon-platform110.vercel.app/>。前端静态文件由 Vercel 托管；Vercel 无法承载长连接/SSE 与本地 SQLite，因此 `/api/*` 通过 `vercel.json` 的 external rewrite 回源到香港 VPS 上 Lumen 专用的 TLS SNI origin `https://103-233-251-113.sslip.io/api/*`，再到绑定在 `127.0.0.1:4317` 的 Lumen Docker 容器。数据库与助记词保存在 VPS 的 `lumen-exchange_lumen_data` 卷中，单实例运行。

- `vercel.json`：`outputDirectory: public`、`framework: null`（纯静态，无安装/构建步骤）；`/download`、`/install` → `/download.html`；`/api/(.*)` → `https://103-233-251-113.sslip.io/api/$1`。更改 VPS 地址时同步改这条 rewrite。
- 回源 nginx 的完整示例见 [`deploy/nginx-lumen-origin.conf`](deploy/nginx-lumen-origin.conf)。Lumen 配置保留独立的 `8080` 端口块（仅供宿主机本地诊断，UFW 放行但供应商会在到达 UFW 前丢弃该端口的公网入站，不能作为公网回源），生产回源实际走 Lumen 单独申请的 `103-233-251-113.sslip.io` 证书和 `server_name` 虚拟主机（listen `443 ssl`），仅 `/api/` 走反代，`/` 返回 404；绝不声明 `default_server`、不出现旧站域名、不复用旧站证书。TLS 仅由 nginx 终止，反向代理仍是 `http://127.0.0.1:4317`，所以继续设置 `proxy_set_header X-Forwarded-Proto https;`。`/api/stream` 等 SSE 依赖 `proxy_buffering off;` 与长读超时。`deploy/nginx-lumen-acme.conf` 是同一主机名在 80 端口上的 HTTP-01 challenge responder（只为 `/well-known/acme-challenge/` 服务，其余 404）；证书通过 `certbot certonly --webroot -w /var/www/html -d 103-233-251-113.sslip.io --cert-name lumen-origin-sslip` 签发并已配置续期。
- Vercel 项目已绑定 GitHub `douyin-rpg/liangdian-exchange` 的 `main` 分支，推送会触发自动部署。`vc deploy --prod --yes` 可直接发布当前静态前端与 rewrite。Vercel 项目 slug 仍为 `coupon-platform110`（只改绑定与内容，不删项目）。香港 VPS 上的旧 `huiqiang-web` 容器与 `huiqiang.conf` 是另一个项目，仍运行在 `127.0.0.1:3000` 与它的 80/443 域名站点；Lumen 的部署、排障、清理脚本不得操作它们。
- 生产 `/api/health` 应返回 `{"ok":true,"data":{"status":"ok","mode":"local","demoOnly":false,"name":"Lumen Exchange","walletMode":"onchain"}}`；`/api/markets` 应返回 43 个市场，`/api/stream` 应返回 `event: prices`。
- 上线后验证：`npm run verify:vercel`（脚本 `scripts/vercel-production-smoke.mjs`，默认 `https://coupon-platform110.vercel.app`，可用 `VERCEL_BASE` 覆盖）。它会真实注册一个新用户，因此应在初始部署验收阶段运行，或在运行后清理数据库。10 项检查覆盖落地页、43 市场 JSON 代理、同源注册 POST、Cookie 会话、资产、现货台与手机 390px；截图和报告写入 `artifacts/vercel-production/`。

### 香港 VPS 多项目隔离边界

同一台香港 VPS（`103.233.251.113`）还承载另一个独立的抵扣券项目。两者只共用宿主机/内核与 Nginx 主进程，其余资源必须按下列归属保持隔离：

| 资源 | Lumen（本仓库，唯一可管理） | 旧抵扣券（他人项目，只读观察，禁止改动） |
|---|---|---|
| Compose 项目 | `lumen-exchange` | `deploy`（`/opt/huiqiang/deploy`） |
| 容器名 | `lumen-exchange`（Dockerfile image `lumen-exchange:latest`） | `huiqiang-web` |
| 容器端口 | `127.0.0.1:4317` | `127.0.0.1:3000` |
| Docker 网络 | `lumen-exchange_default` | `deploy_default` |
| 数据卷 | `lumen-exchange_lumen_data` → `/app/data` | `deploy_front_errors` 及它的卷 |
| Nginx | `/etc/nginx/sites-available/lumen-origin.conf`（启用名 `lumen-origin.conf`）：保留独立 `8080` 本机诊断端口，并新增只绑定 `103-233-251-113.sslip.io` 及其自有证书的 `443 ssl` TLS SNI vhost；`lumen-origin-acme.conf` 的 80 端口块只做该域名的 ACME challenge | `/etc/nginx/sites-available/huiqiang.conf`，它的域名 `server_name` 使用 80/443 及旧站自己的证书 |
| Nginx 日志 | `/var/log/nginx/lumen-origin.*.log` | 旧项目自己的日志 |
| 公网入口 | Vercel `https://coupon-platform110.vercel.app/*` → 回源 `https://103-233-251-113.sslip.io/api/*`（独立 SNI 证书），仅 `/api/*` | 旧项目自己的域名与 Vercel 项目 |

**后续改动必须遵守**

1. 只在本项目目录 `/opt/lumen-exchange` 运行带显式项目名的 Compose 命令（如 `docker compose -p lumen-exchange ...`）；不要执行全局的 `docker system prune --volumes`、`docker container prune`、`docker network prune`、`docker volume prune`，不要使用 `--remove-orphans` 去清理其他目录的容器。
2. 不修改/重命名/停止/删除/重建 `huiqiang-web`，不动 `/opt/huiqiang`、`deploy_default`、旧卷、旧 `/etc/nginx/sites-available/huiqiang.conf`、`sites-enabled` 中它的符号链接、它的证书、防火墙白名单和定时恢复任务。Lumen 的部署脚本只操作 `lumen-exchange` 资源，不得做全局 `docker restart`；Nginx 变更先 `nginx -t` 再 `systemctl reload nginx`。
3. 端口/入口约束：Lumen 容器映射固定为 `127.0.0.1:4317`，不会占用 3000；nginx 的 Lumen 专属 8080 端口块保留但公网不可达。生产走**独立证书、独立 server_name 的 443 SNI 虚拟主机**（`103-233-251-113.sslip.io`），只共享宿主机 443 监听套接字，与旧站域名/证书/配置完全分离；修改回源地址必须同步改 [`vercel.json`](vercel.json)、nginx 并用 `npm run verify:vercel` 端到端验证。不可改回 `default_server`、直接监听裸 80 的 Lumen 应用入口，或借用旧端口 `3000`/旧域名证书。
4. 修改部署相关文件后先跑 `npm test`（其中 `server/test/deployment-isolation.test.js` 静态检查本文件、Compose、Nginx 示例的隔离约束）；上机后运行只读守卫 `bash deploy/check-hk-isolation.sh`，任何 FAIL 都应先修复再发布。守卫只 `docker inspect`/`curl`/读取 Nginx 与测试配置，不会重启或修改任何容器。
5. 改动 Nginx 后保留 Lumen 独立文件路径；不要在 Lumen 配置使用 `default_server`、裸的 80/443 `listen`、或任何指向 3000 的 `proxy_pass`。新增的 443 SNI vhost 必须带自己的 `server_name`/证书，不得复用旧站证书或配置，也不得触碰 `lumen-origin-acme.conf` 以外的 ACME 配置。

## 技术结构

- 运行时：Node.js ESM、`node:http`、`node:sqlite`、`fetch`。`server/vendor/ethers.umd.min.js`（v6.17.0）和 `server/vendor/tronweb.umd.cjs` 为本地打包的上链库，不访问 CDN。
- 后端：`server/src/app.js` HTTP 路由；`db.js` 迁移与事务/余额；`services.js` 行情与交易；`funding.js` 资金订单；`chain-wallet.js` 链上地址、扫描、提现签名与确认；`account.js` 邀请、KYC、银行信息、团队；`coins.js` 平台币种目录、`coin-icons.js` 图标生成/校验、`kline.js` 蜡烛线、`market-candles.js` Gate.io 行情/K线；`swap.js` 币币兑换；`contracts.js` 永续合约；`loans.js` 借币；`lockup.js` 锁仓产品；`vip.js` VIP 等级/费率/提现限额；`bots.js` 模拟策略机器人；`announcements.js` 平台公告；`support.js` 客服会话、快捷话术与 AI 回复；`admin*.js` 角色权限、审计、2FA；`live-data.js` CoinGecko/CoinStats/Gate 聚合。
- 前端：`public/index.html` + `public/js/main.js` hash SPA、`public/js/views/*` 页面、`public/js/pro-chart.js` 专业 K 线（含触屏 pinch/拖动/轻触）、`public/js/theme.js` 主题、`public/js/ambient.js` 星链背景、`public/styles-pro.css` 终端视觉、`public/styles-gate.css` Gate 风浅色换肤、`public/styles-gate-trade.css` Gate 现货终端布局、`public/styles-gate-futures.css` Gate 永续合约终端布局、`public/js/i18n*.js` 五语、`public/js/vendor/qrcode.mjs` 本地二维码。后台 `public/admin.html`、`admin.js`、`admin.css`、`admin-extras.css`、`admin-gate.css`。
- 数据库：SQLite WAL，默认 `data/sandbox.db`。新表包含 `app_settings`、`kyc_applications`、`bank_cards`、`referral_rebates`、`wallet_meta`、`wallet_deposit_addresses`、`wallet_chain_state`；`deposit_orders` / `withdrawal_orders` 扩展链上字段。
- 测试：`server/test/*.test.js`；当前浏览器验收入口为 `scripts/trading-smoke.mjs`（兑换、合约、借币、后台币种/锁仓产品）、`scripts/contract-live-smoke.mjs`（真实行情 K 线、盘口、盘中保护价、内置字段锁定与自定义币种设置）、`scripts/e2e-account.mjs`（账号、KYC、团队、返利与钱包）和 `scripts/e2e-onchain.mjs`（默认链上钱包界面）。`scripts/e2e.mjs`、`scripts/admin-e2e.mjs`、`scripts/e2e-funding.mjs` 是旧界面脚本，仅作历史参考，不再作为当前验收依据。

```text
lumen-sandbox/
├─ Dockerfile, docker-compose.yml, .env.example, .gitignore, package.json
├─ server/
│  ├─ src/{index,app,db,auth,config,services,funding,account,chain-wallet,admin,admin-routes,live-data,lockup,coins,coin-icons,kline,swap,contracts,loans,totp,...}.js
│  ├─ vendor/{ethers.umd.min.js,tronweb.umd.cjs}
│  └─ test/{api,admin,funding,account,chain-wallet,advanced,coin-media,market-realtime}.test.js
├─ public/{index.html,admin.html,styles*.css,admin*.css,assets/,js/...}
├─ scripts/{trading-smoke,gate-auth-markets-smoke,contract-live-smoke,landing-motion-smoke,chart-interaction-smoke,e2e-account,e2e-onchain,e2e,admin-e2e}.mjs + lib/
├─ artifacts/  测试截图与报告
└─ data/       SQLite 与助记词（不入库）
```

## 验证命令

```powershell
# 后端单元/集成：87 项（或直接 npm test，包含全部 15 个测试文件）
node --test server/test/api.test.js server/test/admin.test.js server/test/funding.test.js server/test/account.test.js server/test/chain-wallet.test.js server/test/advanced.test.js server/test/coin-media.test.js server/test/market-realtime.test.js server/test/analytics.test.js server/test/trading-advanced.test.js server/test/bots.test.js

# 重置后以默认链上模式启动，再跑链上界面验收
node server/src/reset.js
node server/src/index.js
node scripts/e2e-onchain.mjs

# 落地页动效、滚动揭示、主题/手机适配和 reduced-motion：先用默认 onchain 模式启动
node scripts/landing-motion-smoke.mjs

# K 线标签不重叠、落地页与总览走势图悬停/点击/键盘交互：无需清库，测试会创建临时用户
node scripts/chart-interaction-smoke.mjs

# 完整账号/返利/KYC/钱包流程：需 ledger 夹具（无需 LEGACY_FIXTURES）
$env:WALLET_MODE='ledger'
node server/src/reset.js
node server/src/index.js
node scripts/e2e-account.mjs

# 新增交易模块冒烟：重置后以默认 onchain 模式启动
node server/src/reset.js
node server/src/index.js
node scripts/trading-smoke.mjs
node scripts/contract-live-smoke.mjs

# Gate 风格登录/注册与 43 币对行情页验收：重置后以默认 onchain 模式启动
node server/src/reset.js
node server/src/index.js
node scripts/gate-auth-markets-smoke.mjs

# 在线客服 API（25 项）与用户端/客服工作台 UI（34 项）验收：重置后以默认 onchain 模式启动
node scripts/support-api-smoke.mjs
node scripts/support-ui-smoke.mjs

# 平台公告 + 独立客服控制台 + 快捷话术/AI 配置：桌面 15 项、移动 8 项（会创建临时用户，需运行中的 onchain 服务）
node scripts/announcements-ui-smoke.mjs
node scripts/announcements-mobile-smoke.mjs

# 资产分析概览/报告与浏览器交互：需以默认 onchain 模式启动；脚本会注册临时用户
node scripts/analytics-ui-smoke.mjs

# 个人收益率与交易/KYC 体验验收：需设置 LUMEN_ADMIN_PASSWORD（重置后默认 Admin1234!），脚本会注册临时用户
node scripts/returns-ui-smoke.mjs
node scripts/returns-mobile-contract-smoke.mjs
node scripts/returns-i18n-check.mjs

# Binance 风格顶部行情带/个人中心（23 项）与交易终端重排/热门交易对（12 项）；需设置 LUMEN_ADMIN_PASSWORD（重置后默认 Admin1234!），脚本会注册临时用户
node scripts/binance-ui.mjs
node scripts/binance-trade.mjs

# 专业下单台：条件限价/只做 Maker/盘口点价/触发排队与桌面手机布局（21 项）
node scripts/terminal-pro-smoke.mjs

# 本轮反馈：系统头像/资料设置、个人主页隐藏认证状态、950px 下单列、手机充值浅色面板与英文残留
node scripts/feedback-ui-smoke.mjs
node scripts/feedback-i18n-check.mjs

# 交易机器人：策略市场、创建、我的机器人、详情、停止释放与合约页深链（28 项；会注册临时用户）
node scripts/bots-ui-smoke.mjs

# 交易机器人英文：策略市场、我的机器人、5 种策略创建弹窗无业务中文残留
node scripts/bots-i18n-check.mjs
```

- 最新通过记录（2026-12-24）：后端测试 58/58（含 `coin-media.test.js` 图标/K 线专项、`market-realtime.test.js` 实时行情/盘口专项）；账号链路浏览器验收 64 项检查 / 17 张截图（ledger 模式）；链上钱包界面验收 21 项检查 / 6 张截图（默认 onchain 模式）；`scripts/trading-smoke.mjs` 新交易模块浏览器验收 23 项检查 / 0 失败 / 0 console error（默认 onchain 模式，`artifacts/trading-smoke/report.json`）；`scripts/contract-live-smoke.mjs` 实时合约终端 24 项检查 / 0 失败 / 0 console error（`artifacts/contract-live/report.json`、桌面与手机截图）；`scripts/landing-motion-smoke.mjs` 落地页动效验收 17 项检查 / 0 失败 / 0 console error（`artifacts/landing-motion/report.json`，桌面、手机、主题与 reduced-motion 截图）；`scripts/chart-interaction-smoke.mjs` 图表交互验收 30 项检查 / 0 失败 / 0 console error（`artifacts/chart-interaction/report.json`，覆盖桌面与手机走势图悬停、点击固定、键盘操作和 K 线坐标标签碰撞回归）；`scripts/gate-auth-markets-smoke.mjs` 17 项通过（`artifacts/gate-auth-markets/`）。英文 i18n 桌面与 390px 手机宽度检查 8/8 通过，当时 i18n 词典共 904 条源文案 × 4 目标语言（12-25 已重建为 978 条，见下）。`chain-wallet.test.js` 使用假网关覆盖充值确认、返利幂等、提现签名/广播/确认、失败退款与权限拒绝，不触达主网；`advanced.test.js` 覆盖兑换、合约开平仓与自动结算、借币/还币、后台币种与锁仓产品 CRUD、角色权限和审计；`coin-media.test.js` 覆盖自动/上传图标、K 线参数校验、蜡烛线生成/实时更新和内置行情字段保护。
- Gate 皮肤验收（2026-12-24）：以上 58 项后端测试与全部浏览器回归在换肤后重跑通过；新截图见 `artifacts/gate-skin/`（落地页、总览、交易台、合约、钱包、登录与管理后台的桌面/手机视图）。本轮换肤未改动交易、钱包或 K 线的业务逻辑。
- Gate 登录/注册与币对行情升级（2026-12-24）：`scripts/gate-auth-markets-smoke.mjs` **17 项通过 / 0 失败 / 0 console error**（`artifacts/gate-auth-markets/`），覆盖邮箱/手机号/二维码登录、邮箱/手机号注册、密码显隐、二维码生成、登录态刷新、43 对行情列表、搜索排序、详情弹窗、桌面 1440 与手机 390 无横向溢出；英文 i18n 回归 **8 项通过 / 0 业务中文泄漏**。内置行情与 K 线仍由 Gate.io 实时数据驱动；新增 28 个币种图标已存入 `public/assets/coins/`。
- Gate 现货交易终端 + 永续合约终端升级（2026-12-25）：现货页改为顶部行情条 + 实时 K 线/实时盘口/下单三栏 + 四页签；新增 16 档盘口、点差/中间价/买卖力量、历史委托和成交记录切换；手机端修复双指缩放整个页面的问题，现双指只缩放 K 线（pinch 后蜡烛数 56→25，`visualViewport.scale` 保持 1）、单指拖动和轻触提示正常；移动端 390px 无横向溢出。合约页改为 Gate 风格顶部行情、三栏终端和当前持仓/历史仓位/资金流水/交易机器人四页签，`?tradModel=strategybot` 默认打开机器人页签；桌面 1440 与手机 390 均通过截图/交互验收（`artifacts/gate-trade-terminal/`、`artifacts/gate-futures-terminal/`）。同日重跑：`scripts/trading-smoke.mjs` 23/23、`scripts/contract-live-smoke.mjs` 24/24、`scripts/chart-interaction-smoke.mjs` 30/30、`scripts/landing-motion-smoke.mjs` 17/17、`scripts/gate-auth-markets-smoke.mjs` 17/17，均 0 console error；后端测试 58/58。
- 五语词典（2026-12-25）已按新交易台与合约台重建：`public/js/i18n-v2.js` 共 **978 条源文案 × 4 个目标语言**；英文下 trade/contracts 桌面与手机检查共 4/4、无业务中文泄漏、无横向溢出（`artifacts/gate-futures-terminal/i18n-report.json`）。
- 实时 K 线与顶部行情条（2026-12-25）：顶部旧 MARKET PULSE 接入用户提供的 CoinStats `cs-price-marquee`（官方脚本 + 白色主题参数，CSP 已允许其脚本、API 和图标来源）；现货与合约页通过 Gate.io `wss://api.gateio.ws/ws/v4/` 的 `spot.tickers` 订阅把最新价/24h 高低推送进同一根 K 线，桌面 10 秒观测到 11/7 次图例变化，手机端 WebSocket 连接同样成功；保留 REST 5 秒刷新兜底。图表提示框、时间标签、十字线在浅色主题下全部为浅色；行情条和 K 线不再依赖截图式静态展示。`artifacts/live-marquee/desktop-report.json` 18/18，`artifacts/live-marquee/contracts-mobile-report.json` 10/10（手机合约在新浏览器会话中验证双指缩放：蜡烛 56→25、`visualViewport.scale` 保持 1、页面位置不变；手机交易台 pinch 同一轮也已通过）。验收脚本位于 `.tmp/check-live-marquee.mjs`、`.tmp/check-live-marquee-mobile.mjs`、`.tmp/check-live-marquee-contract-mobile.mjs`。
- Gate 浅色皮肤全站补漏（2026-12-25）：新增 `public/styles-gate-polish.css`（在 `public/index.html` 最后加载），把用户反馈的残留深色组件统一覆盖为浅色：交易所榜（筛选 tab、榜单表格、当日快照卡）、借币统计条、锁仓 hero/档位卡/确认弹窗（含快捷金额按钮颜色与间距）、资金流水统计卡/分类筛选、资产页环形图中心、币币兑换币种选择器、深色圆形底上的透明币种图标等。手机 390px 与桌面 1440px 逐页审计：除黑色顶栏（及其选中态/语言切换控件）外，不再存在大面积深色表面或浅底深字；修复后截图与报告在 `artifacts/theme-audit/`，审计脚本为 `.tmp/audit-theme-gate.mjs`、`.tmp/audit-lockup-modal.mjs`。同一轮回归：后端 58/58，`trading-smoke` 23/23、`contract-live-smoke` 24/24、`chart-interaction-smoke` 30/30、`gate-auth-markets-smoke` 17/17、`landing-motion-smoke` 17/17，实时行情条/插针 18/18 与手机合约 10/10。
- 全站功能与页面复核（2026-12-25）：`scripts/e2e-onchain.mjs` 21 项检查通过；新增全站画廊审计，桌面 1440px 与手机 390px 各覆盖 18 个登录后页面，全部有正常 `<h1>`、无横向溢出、无破图、无 NaN/Infinity、无 console error、无失败请求（`artifacts/full-qa/`，脚本 `.tmp/qa-gallery.mjs`）。管理后台 9 个路由在 1440/390 两档均正常渲染（`artifacts/admin-fullqa/`，脚本 `.tmp/audit-admin-gate.mjs`）；手机后台宽表通过表格内部横向滚动查看，属于设计行为。小面积深色扫描发现并修复兑换方向按钮 `.swap-flip`，`THEME_MIN_AREA=300` 复查后前台剩余深色均仅为黑色顶栏、语言切换控件及选中周期按钮（设计色）。复核期间后端测试 58/58 仍通过。
- 已知：旧 `scripts/e2e.mjs` / `admin-e2e.mjs` / `e2e-funding.mjs` 保留供参考，其中导航、理财入口或资金操作假设已随新版界面改变；不要把它们当作当前回归门槛。`scripts/e2e-account.mjs` 的旧 ledger 充提界面步骤也不适用于默认 onchain 模式（该脚本前 17 项账号/团队/KYC gate 仍通过，随后在等待旧充值表单处超时）；链上钱包应使用 `scripts/e2e-onchain.mjs`。重新生成五语 Dictionary 的脚本在 `.tmp/i18n-extract-new.mjs` / `.tmp/generate-i18n-v2.mjs`，不属于运行时依赖。修改中文 UI 后需重新抽取、生成并检查新词；英文检查中只有语言选择器的原生名称是中文，其余业务文案均为英文。
- 官网安装页 / PWA（2026-12-25）：`/download` 与 `/install` 官方安装页、设备识别、按平台引导、安装提示、manifest、应用图标、Service Worker 与离线页已加入；手机 390px 宽度无横向溢出。`scripts/pwa-smoke.mjs` 最终 **44/44**，`scripts/pwa-offline-check.mjs` **4/4**（真实停本地服务验证离线页后自动恢复），截图/报告在 `artifacts/pwa/`。这是跨系统浏览器可安装的 PWA，不是可下载安装的 IPA/APK/HAP 原生包。
- 下载页英文重设计（2026-12-26）：`/download` 全英文深色高级版，保留全部安装与 PWA 能力；更新 `official.js` / manifest 英文文案，`pwa-smoke.mjs` 断言同步，桌面与三个移动 UA 均 390/1440 无横向溢出、0 console error、0 failed request，44/44；`pwa-offline-check.mjs` 4/4 仍通过。
- 在线客服（2026-12-25）：`scripts/support-api-smoke.mjs` **25/25**（注册、规则回答、转人工、管理端回复/筛选/优先级/关闭/重开/权限隔离/审计），`scripts/support-ui-smoke.mjs` **34/34**（桌面 1440 与手机 390 的用户端及后台真实点击流程、无横向溢出、四端 0 console error / 0 failed request）。报告和截图在 `artifacts/support/`（`api-report.json`、`ui-report.json` 及 `user-desktop-*.png`、`admin-desktop-*.png`、`user-mobile-support.png`、`admin-mobile-*.png`）。词典增补客服页后 `public/js/i18n-v2.js` 为 **1051 条源文案 × 4 目标语言**；英文支持页打开/等待/关闭/评分四状态无业务中文残留（`artifacts/support/i18n-report.json`）。
- 资产分析与个人收益率（2026-12-25）：新增 `server/src/analytics.js` 与 `asset_snapshots` 快照、`GET /api/analytics/overview`、`GET /api/analytics/report`；资产页新增个人收益率卡片，新增 `#/analytics` 报告页（1/7/30/90/180/360 天及自定义区间，资产走势、构成、交易/收益分析）。`server/test/analytics.test.js` 5 项通过（后端总 63/63）；`scripts/analytics-ui-smoke.mjs` **26/26**（桌面+手机、区间切换/自定义/图表/无溢出/0 console error/0 failed request）；英文检查 `artifacts/analytics/i18n-report.json` 为空 CJK；截图在 `artifacts/analytics/`。今日/区间收益率无正基数时显示 `—`，基线未建立时显示 0 并标注基准时间。
- 个人收益率与体验升级（2026-12-25）：交易台新增实时「持仓收益率」条；合约新增「未实现收益率 (ROE)」KPI 与顶部行情带指标，历史成交增加逐笔收益率列；KYC 国家/地区改为必选且不再默认中国大陆；无语言记录的新访客默认按浏览器语言进入（中文浏览器保持简体中文，非中文环境默认英文）。`scripts/returns-ui-smoke.mjs` **30/30**、`scripts/returns-mobile-contract-smoke.mjs` **8/8**、`scripts/returns-i18n-check.mjs` 在 trade/contracts/kyc 三页均无业务中文残留；报告和截图位于 `artifacts/returns/`。五语词典重建为 **1149 条源文案 × 4 目标语言**（另加 `i18n-official.js` 人工覆盖）；完整后端回归 **63/63** 通过。
- Binance 风格体验升级（2026-12-25）：顶部行情带改回 Lumen 自营 CSS 无缝横向滚动（两份等长 `.ribbon-group`、纯站内 `#/trade?symbol=…` 链接、实时价/涨跌；移除外链 CoinStats 脚本与 CSP 依赖），`scripts/binance-ui.mjs` 23/23（含移动端、两个 ticker 组、24 个站内链接、动画位移与自营小组件测试），`scripts/binance-trade.mjs` 12/12（1440 桌面订单簿 x=34/258px→K 线 x=302/792px→下单 x=1104/302px；7 个热门对；点 ETH 切换 `#/trade?symbol=ETH%2FUSDT` 后盘口/收益率同步；390 手机图表→下单→盘口，无溢出）。`artifacts/binance-redesign/` 含 `ui-report.json/trade-report.json` 及 `ticker-desktop.png`、`account-desktop-full.png`、`account-mobile.png`、`trade-terminal-desktop-full.png`、`trade-terminal-mobile.png` 等。账户通用新增 `account-performance` + 安全按钮、`data-account-ui=binance` 标记；`styles-account-binance.css` 为新页样式。五语词典新增热门/热门交易对并保持 trade/contracts/kyc 英文检查无中文残留。
- 账户体验与 i18n 打磨（2026-12-25）：新增 8 款系统头像（`public/js/avatar.js`、`public/styles-profile.css`），资料设置可选头像/显示名称并即时同步到顶栏、侧栏和个人中心；账户 hero 与顶栏头像点击进入偏好设置；个人主页不再展示「未认证/已认证」徽标（认证列表入口保留）。修复低价/中宽屏下单区空列、手机 390px 充值地址面板浅色可读，以及顶栏新增头像造成的 1440px 横向溢出。`scripts/feedback-ui-smoke.mjs` **17/17**、`scripts/feedback-i18n-check.mjs` 账户/设置/交易三页英文无业务中文残留；五语词典重建为 **1215 条源文案 × 4 目标语言**并增加人工覆盖。此轮回归：后端 **63/63**、`scripts/binance-ui.mjs` **23/23**、`scripts/binance-trade.mjs` **12/12**。截图/报告在 `artifacts/feedback-round/`。
- 专业现货下单与笔尖级打磨（2026-12-26）：交易台下单区新增「条件限价」`stop-limit`（触发价/委托价，最新价达到触发价前挂起、不冻结后按限价排队）与「只做 Maker」`postOnly`（价格可立即成交则拒绝下单并保留余额）；订单簿档位可点击填入限价；待触发/已触发/已撤销状态在委托与历史中区分。后端新增 `server/test/trading-advanced.test.js`（4 项），`npm test` 11 个测试文件共 **67/67**；`scripts/terminal-pro-smoke.mjs` **21/21**（三类型切换、post-only 拒绝/挂单/撤单、stop-limit 提交/API 字段/撤单历史、切回市价清理、桌面 1440 无溢出、手机 390 字段不越界）。五语词典更新至 **1227 条源文案 × 4 目标语言**，trade/contracts/kyc 英文检查无业务中文残留。截图与报告见 `artifacts/terminal-pro/`。
- 交易机器人与模拟策略引擎（2026-12-26）：新增 `server/src/bots.js`，内置 5 种策略（`spot_grid` 现货网格、`futures_grid` 合约网格、`futures_martingale` 合约马丁格尔、`trend_following` 趋势跟踪、`cash_carry` 期现套利）；`trading_bots` 存储本金/估值/盈亏/参数，`bot_trades` 记录逐笔模拟成交，后台 tick 按 Gate.io 实时价格触发、合约类带强平与手续费、期现套利含资金费率，停止即把当前估值退回可用 USDT 并写资金流水。`server/test/bots.test.js`（6 项，含合约网格杠杆往返盈利与暴跌强平）使后端 `npm test` 原有 **73/73**；`scripts/bots-ui-smoke.mjs` **28/28**（桌面 1440 / 手机 390，创建现货网格 100 USDT → 可用 1000→900 → 停止回到 1000，详情/参数/成交区、合约页 4 张深度链接、无横向溢出、0 console error / 0 failed request）。五语词典扩至 **1324 条源文案 × 4 个目标语言**，`scripts/bots-i18n-check.mjs` 在策略市场、我的机器人、5 种策略创建弹窗英文界面均为 0 条业务中文残留，并修复英文导航在 1440px 下的 12px 横向溢出。报告与截图见 `artifacts/bots/`，Binance 官方帮助/学院资料对机器人市场与参数设计的调研记录见 `artifacts/bots/binance-research.md`。受控模拟，不连接任何真实交易所或自动真实下单。
- Vercel 生产上线（2026-12-26）：Vercel 项目 `coupon-platform110` 改为「Vercel 静态前端 + 香港 VPS Docker 后端」，Vercel 项目内的旧抵扣券环境变量与旧部署已移除。修复回源 `X-Forwarded-Proto` 后生产同源注册、Cookie 会话、资产接口、现货交易台与 390px 手机页均通过；`scripts/vercel-production-smoke.mjs` **10/10**，报告与截图见 `artifacts/vercel-production/`。香港 VPS 上另有一个 `huiqiang` 抵扣券项目同时运行，Lumen 只管理自己的 `lumen-exchange` Compose 项目、专属数据卷与独立 Nginx vhost，两个项目的容器、端口、网络、卷与配置必须隔离；只读守卫为 `deploy/check-hk-isolation.sh`。首次上线采用的 4317→8080 公网回源后被供应商上游阻断，已在下一节更新为独立 TLS SNI 的 443 回源。
- 双项目隔离上线（2026-12-26）：Compose 显式 `name: lumen-exchange`、容器 `lumen-exchange`、独立网络 `lumen-exchange_default`、复用原卷 `lumen-exchange_lumen_data`（数据保留）。旧 `huiqiang-web`/3000 全程未重启或修改，旧域名仍 200。UFW 对 8080 的公网入站计数为 0（供应商在上游丢弃），Vercel 回源 502；因此为 Lumen 单独签发 `103-233-251-113.sslip.io` 的 Let's Encrypt 证书并新增独立 443 SNI vhost，`vercel.json` 改走该 HTTPS origin。后端测试 **74/74**；只读守卫 `bash deploy/check-hk-isolation.sh` **全部 PASS**（含 TLS origin 与旧站健康检查）。
- VIP 等级、头像入口、防篡改充值地址（2026-12-26）：新增 `server/src/vip.js`（6 档等级、30 天成交额计算、手续费与提现限额）；`orders.fee_bps` 固化成交时费率，交易台、结算、个人中心统一使用。顶栏头像改链到个人中心 `#/account`。用户详情新增「充值地址管理」及管理员改址/恢复流程；`wallet_deposit_addresses.integrity_tag` 以 HMAC + 常量时间比较保护，链上扫描前也做完整性校验。`server/test/vip.test.js` 与 `chain-wallet.test.js` 新用例使后端 **76/76**；`scripts/vip-ui-smoke.mjs` **17/17**（桌面 VIP0/VIP1、手续费、顶栏/账户头像、提现上限）、`vip-mobile-smoke.mjs` **7/7**、`vip-admin-ui-smoke.mjs` **6/6**（改址、审计、恢复系统派生地址）。五语词典重建为 **1350 条源文案 × 4 目标语言**。截图/报告见 `artifacts/vip-ui/`。
- 平台公告与客服增强（2026-12-26）：新增 `server/src/announcements.js`、`public/js/views/announcements.js`、`public/styles-announcements.css`、`public/admin-announcements.css`，以及独立客服控制台 `public/support-console.html`、`public/js/support-console.js`、`public/styles-support-console.css`。后台新增「平台公告」CRUD 与发布控制；客服新增快捷话术库、独立控制台、WebAudio 提示音、中/英/台湾国语 SpeechSynthesis 播报、历史会话自动刷新，以及可配置 OpenAI 兼容 AI 回复（未配置或失败自动回退规则）。`server/test/announcements.test.js` 与 `server/test/support-assist.test.js` 使后端 **86/86** 通过（15 个测试文件）；`scripts/announcements-ui-smoke.mjs` **15/15**、`scripts/announcements-mobile-smoke.mjs` **8/8**，覆盖公告后台新建/发布、公开公告列表与详情、独立客服控制台、语音/提示音控件、快捷话术与 AI 设置页面，0 console error。报告和截图位于 `artifacts/announcement-console/`。AI 回复默认关闭；启用后仍需管理员在控制台配置自己的兼容接口。
- 手机端看盘专项（2026-12-26）：`public/styles-mobile-pro.css` 在 ≤760px 隐藏冗余行情条/快捷条/收益率条（图表顶 y=219）并压缩报价和盘口；`public/sw.js` 升级为 v2 stale-while-revalidate 与导航超时，`api.js`/`main.js` 加请求超时以防弱网首屏空白；所有交易控件以 16px 字号避免 iOS 输入聚焦时整页放大。`public/js/pro-chart.js` 新增 VOL 开关与全屏按钮：手机竖屏/横屏均占满视口（已修掉 view 动画 transform 造成的 56px 偏移与顶栏/Dock 遮挡），支持 `screen.orientation.lock()` 和桌面原生 Fullscreen API 回退。`scripts/mobile-pro-smoke.mjs`（`npm run mobile:pro`）**10/10**，覆盖紧凑布局、16px 控件、VOL 显隐、竖屏全屏、旋转横屏和退出还原；截图在 `artifacts/mobile-pro/`。另外 `scripts/pwa-smoke.mjs` 44/44、`scripts/pwa-offline-check.mjs` 4/4、`scripts/chart-interaction-smoke.mjs` 30/30、`scripts/binance-trade.mjs` 12/12 均通过。合约统计卡下的 `.gf-quick-margin` 快捷保证金划转（输入金额 → `/contracts/transfer` → toast → 刷新）已加入桌面与手机布局。尚未用真实 Android/iOS 设备确认浏览器地址栏在全屏时的表现，终极判断仍建议真机验收。
- K 线持仓与操作叠加（2026-12-26）：`server/src/services.js` 修复现货移动平均成本把“真实 USDT 单价”再次除以 1e8 的单位错误；`public/js/pro-chart.js` 新增 `.pro-level` / `.pro-event` 图层与 tooltip 交易操作区，支持强平、止损、止盈、开仓、持仓成本线，以及开多/开空、平仓、现货买卖的 B/S 标记。`contracts.js` 的 `liquidationDistancePct` 现在按方向计算（空仓 = (强平价 − 标记价) / 标记价；多仓相反），超错方向不再显示负数。`public/js/i18n-chart-ops.js` 补齐五语叠加标签，并修复 `tidyPunctuation` 把 `0.3` / `49,040.50` 拆成带空格的数字的回归。`server/test/advanced.test.js` 新增含手续费的现货平均成本回归，`npm test` **87/87**；`scripts/chart-overlays-smoke.mjs`（`npm run chart:overlays`，复用当前已开仓/有历史成交的测试账户）**12/12**（1440px 桌面，合约历史/当前仓位、强平/止损/开仓线、悬停交易操作），英文叠加检查 `.tmp/check-overlay-i18n.mjs` 无业务中文残留，截图与报告在 `artifacts/chart-overlays/`。
- 止盈 / 止损设置体验升级（2026-12-26）：`public/js/views/contracts.js` 重做持仓保护弹窗并新增 `public/styles-protection.css`（加载于 `styles-mobile-pro.css` 之后）。调整弹窗新增标记/强平/开仓三价摘要、按强平距离自适应的稳健/均衡/进取快捷方案、TP/SL 百分比快捷按钮与单边清除、保本损、实时距离/预估 PnL/ROE，并在输入错误或止损落入强平区时行内报错、禁用保存。开仓表单的 TP/SL 也加入百分比快捷按钮和预估。`public/js/i18n-protection.js` 以最后一层五语词典修正完整句翻译。`scripts/protection-ui-smoke.mjs`（`npm run protection:ui`）**15/15**、`scripts/protection-mobile-smoke.mjs`（`npm run protection:mobile`）**6/6**、`scripts/protection-i18n-check.mjs`（`npm run protection:i18n`）**PASS cjk=0**；后端 `npm test` **87/87**。截图与报告在 `artifacts/protection-ui/`。
