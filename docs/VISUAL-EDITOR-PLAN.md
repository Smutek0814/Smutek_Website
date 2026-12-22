# 博客前台可视化编辑方案（Visual Editor）

- 日期：2026-12-10
- 状态：**已实施（2026-12-10）**，方案保留作为设计依据与后续扩展清单
- 关联文档：[导航与后台重设计方案](NAV-ADMIN-REDESIGN.md)
- 决策背景：用户希望「后台所有页面的 UI 与设计复制博客前端，点击页面实际位置即可添加、修改、删除，修改后实时同步前台」。上一轮评估结论为「可行，但不要复制 UI；应复用真前台 + 编辑层」。本文档给出可落地的完整方案。

> 行号与事实基于 2026-12-10 的工作区（含未提交改动）。实施前请以当时的 `git status` 与源码为准。

## 实施状态（2026-12-10）

已按本方案落地 MVP：

- 入口：登录后 `/?edit=1`（后台侧栏「发布 → 可视化编辑」）；未登录只显示登录提示。
- 共享契约：`src/lib/edit-schema.js` 统一字段、区块与条目定义；`src/lib/edit-attrs.js` 负责页面标注；Express 以 `/admin-assets/shared/*` 提供同一份模块。
- 编辑层：`admin/public/editor/editor.js` 提供字段面板、记录管理、区块开关、手动发布与轮询；编辑态跳过 Lenis/GSAP、壁纸轮换、项目目录刷新、公告浮层与访问打点。
- 覆盖：首页、关于、页脚、导航品牌，以及公告、友链、网址、项目记录和文章/随笔条目入口。
- 校验：`npm run check:edit-targets` 防止标注与 schema 漂移；`npm run test:visual-editor` 使用真实构建产物做端到端验收。
- 暂未纳入：自动发布、版本差异预览、媒体库内嵌选择器与拖拽排序；如需要再按后续阶段扩展。

---

## 零、结论先行

1. **形态**：不做「后台复制一份前端」。让**真前台页面本身**在管理员登录后进入「编辑模式」，点击带字段标记的元素就地编辑；公众访问时不加载任何编辑 UI。
2. **范围**：适合就地编辑的是**页面文案与集合条目**（首页、关于、页脚、导航品牌、公告、友链、网址收藏、项目卡片、文章卡片入口）。文章长文、媒体库、构建发布、评论审核、统计仍留在专业后台。
3. **实时同步**：定义为「**保存即预览 + 发布后全站生效**」。编辑者保存后当前页面立即更新；访客仍看到上一次发布版本，直到点击「发布」完成构建。不要为了「全站秒级」改成运行时读取，代价大于收益。
4. **入口**：`https://站点/?edit=1`（后台仪表盘提供「可视化编辑」按钮打开）。普通访客页面的额外成本只有一个内联引导脚本，不带参数不会加载编辑包、不产生额外请求。
5. **落地顺序**：先做「首页 + 页脚 + 公告」原型，验证交互冲突与发布链路，再逐步覆盖其余页面。原型阶段必须先修复本机 `current` 不是发布链接的问题，否则「发布」按钮必然失败。

---

## 一、现状核查（实测）

### 1.1 前台渲染与数据来源

前台是 Astro 静态构建，页面在**构建期**读取数据，产物由 nginx 直接提供。关键事实：

| 数据 | 存储 | 前台读取方式 | 来源 |
| --- | --- | --- | --- |
| 站点名称 / 作者 / 头像 / 描述 | `data/profile.json` → `presentation` | `getPresentation()`，构建期 | `src/lib/site-content.ts:101-140` |
| 首页 hero 文案 / 背景 / 社交链接 | `data/profile.json` → `hero` | `getHero()`，构建期 | `src/lib/site-content.ts:137` |
| 关于页文案 / 速览 / 社交 | `data/profile.json` → `about` | `getAbout()`，构建期 | `src/lib/site-content.ts:138` |
| 页脚标语 / 链接 / 版权 / 归属 | `data/profile.json` → `footer` | `getFooter()`，构建期 | `src/lib/site-content.ts:139` |
| 网址导航 | `data/nav.json` | `getNavCategories()`，构建期 | `src/lib/site-content.ts:204` |
| 友链（已批准） | `data/friends.json` | 构建时经 `prepare-release.mjs` 快照 | `scripts/prepare-release.mjs:23-24` |
| 公告 | `data/announcements.json` | 构建时写入发布快照，前台运行时从 `/api/public/announcements` 读**快照** | `admin/lib/routes.mjs:126-128` |
| 项目 | `data/projects.json` | 构建时快照 | `scripts/prepare-release.mjs:26` |
| 歌单 | `data/music.json` | 构建时快照 | `scripts/prepare-release.mjs:29` |
| 文章 / 随笔 | `src/content/**/*.md` | Astro 内容集合，构建期 | `admin/lib/content.mjs:19-42` |
| 评论 / 点赞 / 访问统计 | `data/comments*`、`data/stats.json` | 运行时 API，即时生效 | `admin/lib/routes.mjs:67-100`、`179-189` |

**结论**：除评论与访问统计外，页面上能看到的文案和条目都属于「构建期快照」，保存源文件并不等于访客立即可见。

### 1.2 后台保存与发布链路

后台是 Express 应用，前台静态资源在 `current/`，后台在 `/admin`，动态接口在 `/api`（开发态由 `astro.config.mjs:40-42` 代理，生产态由 nginx 反代）。

- **会话**：`express-session`，Cookie `httpOnly + SameSite=Strict`，30 分钟滑动窗口，另有记住令牌（`admin/server.mjs:173-229`）。
- **鉴权与 CSRF**：`requireApiAuth`（`admin/server.mjs:237-240`）、`requireCsrf`（`admin/lib/auth.mjs:62-68`），写接口全部要求 `x-csrf-token` 或表单 `csrfToken`。
- **保存接口**（`/api/manage/*`，`admin/lib/routes.mjs:215-451`）：
  - `POST /api/manage/profile`：整份 `profile` 或**局部对象**均可，`saveProfile` 会用当前值补齐缺失字段（`admin/lib/site-data.mjs:128-163`）。
  - `POST /api/manage/nav`、`/friends/save`、`/friends/delete`、`/announcements/save`、`/announcements/delete`、`/projects/save`、`/projects/delete`、`/music/update` 等，均已存在。
  - 公告、友链、项目等集合的字段清洗与长度限制都在 `site-data.mjs` / `projects.mjs` 内，直接复用即可。
- **构建构建**：`buildAndPublish()` 取目录锁 → 冻结输入副本 → 子进程构建 → 原子切换 `current`（`admin/lib/build.mjs:296-392`）。构建期间，除登录/公开接口/构建自身外，**新的写入会被 409 拒绝**（`admin/server.mjs:249-255`）。
- **发布快照**：`prepare-release.mjs` 把 profile / nav / friends / announcements / projects / music / 统计固化成 `data/release-state.json`，公开 API 从 `current/_published/state.json` 读取（`admin/lib/published-state.mjs:8-24`）。
- **本机现状**：`current` 是**真实目录**而不是 junction，`publish()` 会直接抛错「current 不是发布链接」（`admin/lib/build.mjs:200-204`）。这是既有 P0-3，必须先处理，否则原型无法验证「发布」。

### 1.3 已有的共用契约与资产

- **字段契约**：`src/lib/presentation.js` 定义 `PRESENTATION_FIELDS` 与 `normalizePresentation()`；后台 `admin/lib/presentation-fields.mjs` 直接 import 同一份契约生成表单，不存在两套清单。可视化编辑应继续以它为唯一来源。
- **前后台共用样式意图**：后台已有 `editorial.css`、`palettes.css` 与前台共享 `appearance.js`（`admin/server.mjs:110-116`），说明「同一设计语言」已有基础。
- **后台启动数据**：页面通过 `window.__BOOT__` 注入 `user / csrfToken / currentRelease`（`admin/views.mjs:234`），编辑器可以沿用同一思路，但需要独立的轻量接口。
- **资源版本**：`ASSET_V = '20261209-editorial-2'`（`admin/views.mjs:66`）；新增编辑包时要有自己的缓存策略。

### 1.4 前台交互层事实（编辑模式的主要对手）

- 站点脚本单入口：`src/scripts/site/index.js`，在 `astro:after-swap` / `astro:page-load` 里重新初始化（`index.js:78-124`）。
- 平滑滚动 Lenis、GSAP 显现 / 视差 / 横轨 pin 都在 `motion.js` 内初始化；页头打字机、当前页指示、导航紧凑态也在同一层。
- 公告是原生 `<dialog>`，每次新浏览器会话自动全屏弹出（`AnnouncementBar.astro:23-146`）。
- 页面使用 `ClientRouter`（View Transitions）、导航 `transition:persist`、灯箱、播放器、磁吸按钮、倾斜卡片等。

**结论**：不要在页面运行中「热插」编辑模式去和这些动效抢事件。编辑模式应通过一次**整页加载**进入，并在初始化阶段直接跳过动画链路。

---

## 二、目标与非目标

### 目标

- 管理员在真实前台页面上看到什么，就能点什么、改什么；保存后当前页面立即呈现新值。
- 所有写入走现有后台鉴权与 CSRF；公开访客零感知、零额外资源请求。
- 编辑范围、字段约束、保存接口从同一份 schema 派生，避免「后台显示已保存、前台仍是旧值」。
- 发布仍是显式动作；失败不改变线上版本，可回滚。
- 支持键盘操作与 `prefers-reduced-motion`；移动端至少可完成文字类编辑。

### 非目标

- 不做自由拖拽布局、任意新增区块、页面搭建器。
- 不把文章 Markdown 正文改成富文本内联编辑；长文继续用现有编辑器。
- 不把评论审核、媒体库、构建发布、统计搬进前台。
- 不做多人协作、字段级合并、编辑历史（现有发布版本与备份已覆盖回滚）。
- 不为「访客秒级看到修改」改成运行时渲染。

---

## 三、总体架构

```
┌────────────────────────────── 管理员浏览器 ──────────────────────────────┐
│  /?edit=1                                                                 │
│  BaseLayout 内联 bootstrap（< 1KB）                                        │
│    ├─ 检测 ?edit=1 → 设置 html[data-smutek-editing]（早于所有站点脚本）      │
│    ├─ 动态 import /admin-assets/editor/editor.js                           │
│    └─ 未登录 → 401 → 移除编辑态，页面保持普通浏览                           │
│  editor.js                                                                 │
│    ├─ GET /api/manage/editor/session → user + csrfToken + 发布状态          │
│    ├─ 悬浮高亮 + 点击 [data-smutek-edit] → 侧栏 / 底部抽屉表单               │
│    ├─ POST 现有 /api/manage/*（局部对象）→ 服务端 normalize → data/*.json   │
│    ├─ 乐观更新当前 DOM；标记「待发布」                                      │
│    └─ POST /api/build → 轮询 /api/build/status → 成功后提示刷新             │
└──────────────────────────────────────────────────────────────────────────┘
                                   │
┌────────────────────────────── 后台 Express ──────────────────────────────┐
│  /api/manage/editor/session（新增，requireApiAuth）                       │
│  /api/manage/profile|nav|friends|announcements|projects|music（复用）      │
│  /api/build + /api/build/status（复用）                                    │
└──────────────────────────────────────────────────────────────────────────┘
                                   │
                    data/*.json、src/content/**.md
                                   │
                    prepare-release → Astro build → releases/<ts> → current
                                   │
┌────────────────────────────── 访客浏览器 ────────────────────────────────┐
│  静态页面；无 ?edit=1 → 不加载编辑器、不请求 session、不显示任何标记        │
└──────────────────────────────────────────────────────────────────────────┘
```

**入口选择说明**

| 方案 | 做法 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- | --- |
| A（推荐）`?edit=1` | 真前台页面内联引导 + 按需加载编辑包 | 真页面、真样式；访客零成本；静态托管可用 | 编辑态整页加载；需禁用动效 | 采用 |
| B 后台内嵌预览 | `/admin/preview/*` 由 Express 读取 `current/` 并注入编辑脚本 | 公开页面零改动 | 链接前缀改写、开发态与线上差异、iframe/通信复杂 | 备选 |
| C 复制前端 UI | 后台另写一套相同页面 | 不改前台 | 两套 UI 必然漂移，维护成本翻倍 | 否决 |

---

## 四、编辑模式设计

### 4.1 入口与鉴权

1. 后台仪表盘增加主操作：「可视化编辑」→ 新标签打开 `/?edit=1`。
2. 页面内联 bootstrap 只做三件事：
   - `location.search` 含 `edit=1` 时给 `<html>` 加 `data-smutek-editing`；
   - `import('/admin-assets/editor/editor.js')`；
   - 失败时静默移除编辑态。
3. `editor.js` 启动后调用 `GET /api/manage/editor/session`：
   - 200：`{ user, csrfToken, release: { name, label, builtAt }, building }`
   - 401：移除 `data-smutek-editing`，不显示任何编辑 UI；保留一个可关闭的「登录后可编辑」提示（仅在显式 `?edit=1` 时出现）。
4. 保存时若 401：面板保留输入，提示「登录已过期」，提供跳转后台登录的链接；登录后回到原页面。
5. 不把用户信息或 CSRF 写进 HTML；只在 session 响应里返回。

**开发态补充**：`astro.config.mjs` 的 Vite 代理目前只转发 `/api`（`astro.config.mjs:40-42`）。需要新增 `'/admin-assets': http://localhost:${ADMIN_PORT || 4000}`，否则 4321 上的编辑包加载不到。生产态 nginx 已反代 `/admin-assets`。

### 4.2 进入编辑态时跳过动画

- 在站点脚本初始化前就设置 `data-smutek-editing`，`src/scripts/site/index.js` 的 `initPage()` 检测到该属性时：
  - 跳过 `initMotion`（Lenis、GSAP 显现、视差、横轨 pin、打字机）；
  - 跳过磁吸 / 倾斜 / spotlight；
  - 保留主题、图片、播放器、评论、目录等只读功能。
- 编辑态内的页面跳转使用整页加载（capture 阶段拦截同源链接，自动追加 `edit=1`），避免 View Transitions 与持久化导航把编辑态状态带乱。
- 退出编辑态 = 导航到不带 `edit=1` 的同一地址。
- 这样不需要在运行中的页面上热切 Lenis / GSAP，冲突面最小。

### 4.3 可编辑标注协议

所有可编辑位置通过 HTML 属性标注，值是 schema 路径：

```html
<p data-smutek-edit="presentation.heroKicker">THE LITTLE THINGS, KEPT.</p>
<p data-smutek-edit="hero.bio">这里记录…</p>
<div data-smutek-edit="presentation.heroWords" data-smutek-edit-type="lines">…</div>
<article data-smutek-item="posts:20261024-my-post">…</article>
```

- Astro 组件里用辅助函数生成属性，避免手写字符串：`editAttrs('hero.bio')`。
- 同一字段可以出现在多个位置（例如头像在导航、首页、关于页、页脚）；所有位置都标同一个路径，保存后统一更新。
- 集合条目用 `data-smutek-item="<scope>:<id>"` 标记整张卡片；编辑态下卡片右上角出现「编辑 / 删除」，列表尾部出现「新增」幽灵卡。
- 非文本字段用 section 句柄（小节右上角的「⋯」）承载：显示/隐藏区块、数量上限、背景来源等，仍然贴在页面实际位置。

### 4.4 编辑层 UI

- **悬浮高亮**：一个 `position: fixed` 的描边矩形 + 字段名小标签，跟随目标元素的 `getBoundingClientRect()`，在滚动 / 缩放时用 rAF 更新。不改目标元素的样式，避免与 transform / tilt 打架。
- **编辑面板**：桌面右侧固定栏（约 380px），移动端底部抽屉（`max-height: 70dvh`）。样式直接使用站点 CSS 变量（`--surface`、`--brand`、`--border`、`--font-display`），保证与前台同一语言。
- **控件类型**（由 schema 决定）：
  - `text`：单行 / 多行输入；
  - `lines`：按行拆分的 `textarea`；
  - `media`：URL 输入 + 预览 + 「媒体库」入口（复用后台 `picker.js` 或先做纯 URL）；
  - `boolean`：开关；
  - `select`：下拉；
  - `records`：可增删排序的条目编辑（社交链接、页脚链接、导航链接）；
  - `html-limited`：关于页 lead / 页脚 attribution，输入后显示纯文本预览，保存后以服务端净化结果为准。
- **保存态**：面板底部显示「保存中 / 已保存 / 保存失败」。保存成功后：
  - 文本类字段直接更新当前 DOM（`textContent`）；
  - 图片类更新 `src`；
  - 数组 / 结构变化（显隐、数量、排序）提示「刷新后查看完整效果」，或自动整页刷新。
- **工具栏**：底部居中的固定胶囊（避开右下播放器与回顶按钮）：
  - 左：`编辑模式` 状态点 + 「已保存 / 待发布」；
  - 中：「发布」「查看发布日志」；
  - 右：「刷新」「退出编辑」「打开后台」。
  - 层级需高于噪点层（z-index 80）但不遮挡系统弹窗。
- **键盘与无障碍**：面板用 `role="dialog"` + 焦点圈定；`Esc` 关闭；保存用 `Ctrl/⌘+S`；状态用 `aria-live="polite"`；高亮框不进入 tab 序列。

### 4.5 公告的特殊处理

公告是运行时 `<dialog>`，会在新会话自动全屏弹出（`AnnouncementBar.astro:102-114`）。编辑态下：

- 设置 `data-smutek-editing` 后，公告组件**跳过自动弹出**，避免挡住编辑；
- 工具栏增加「公告」按钮，打开编辑面板内的公告列表（新增 / 编辑 / 删除 / 启用 / 时间范围）；
- 面板提供「预览公告」按钮，临时按访客方式打开 dialog；dialog 内每条公告在编辑态下显示「编辑」入口。

这样既保留「在实际位置编辑」的直觉，又不让自动弹窗破坏编辑流程。

---

## 五、字段与页面适配清单

### 5.1 首页

| 位置 | schema 路径 | 数据源 | 控件 | 保存接口 | 发布后生效 |
| --- | --- | --- | --- | --- | --- |
| 首屏身份行 | `presentation.heroIdentity` | profile.presentation | text | `/api/manage/profile` | 是 |
| 首屏英文眉标 | `presentation.heroKicker` | 同上 | text | 同上 | 是 |
| 首屏打字轮换 | `presentation.heroWords` | 同上 | lines | 同上 | 是 |
| 首屏简介 | `hero.bio` | profile.hero | text | 同上 | 是 |
| 首屏背景 | `hero.backgroundUrl` | profile.hero | media | 同上 | 是 |
| 首屏主按钮 | `hero.actionLabel` / `hero.actionHref` | profile.hero | text | 同上 | 是 |
| 首屏关于按钮 | `presentation.heroAboutLabel` | profile.presentation | text | 同上 | 是 |
| 首屏社交链接 | `hero.socials` | profile.hero | records | 同上 | 是 |
| 滚动提示 | `presentation.scrollLabel` | profile.presentation | text | 同上 | 是 |
| 文章区标题 / 说明 / 按钮 | `presentation.writingTitle` / `writingBody` / `writingLinkLabel` | 同上 | text | 同上 | 是 |
| 状态区标题 / 说明 / 按钮 | `presentation.statusTitle` / `statusBody` / `statusLinkLabel` | 同上 | text | 同上 | 是 |
| 状态卡主句 / 轮换词 | `presentation.statusHeading` / `statusWords` | 同上 | text / lines | 同上 | 是 |
| 项目入口卡 / 收藏入口卡 | `presentation.projectCardTitle` / `projectCardBody` / `bookmarkCardTitle` / `bookmarkCardBody` | 同上 | text | 同上 | 是 |
| 项目区标题 / 说明 / 按钮 | `presentation.projectsTitle` / `projectsBody` / `projectsLinkLabel` | 同上 | text | 同上 | 是 |
| 首页结语 / 副标题 | `presentation.quoteText` / `quoteSignature` | 同上 | text | 同上 | 是 |
| 区块显隐 | `presentation.showWriting` / `showStatus` / `showStats` / `showProjects` / `showQuote` | 同上 | boolean（section 句柄） | 同上 | 是 |
| 数量上限 | `presentation.featuredLimit` / `projectsLimit` | 同上 | number（section 句柄） | 同上 | 是 |
| 文章卡片 | `posts:<id>` | `src/content/posts` | 编辑 / 删除 / 新增 | `/admin/posts/edit` 跳转 + `/api/delete/posts` | 是 |
| 项目卡片 | `projects:<id>` | `data/projects.json` | 编辑 / 删除 / 新增 | `/api/manage/projects/save` / `delete` | 是 |

### 5.2 导航与页脚

| 位置 | schema 路径 | 数据源 | 控件 | 保存接口 |
| --- | --- | --- | --- | --- |
| 导航品牌副标题 | `presentation.brandCaption` | profile.presentation | text | `/api/manage/profile` |
| 导航头像 / 昵称 | `presentation.avatar` / `presentation.author` | profile.presentation | media / text | 同上 |
| 页脚主句 | `presentation.footerQuote` | profile.presentation | text | 同上 |
| 页脚标语 | `footer.tagline` | profile.footer | text | 同上 |
| 页脚链接 | `footer.links` | profile.footer | records | 同上 |
| 版权 / 归属 | `footer.copyright` / `footer.attribution` | profile.footer | text / html-limited | 同上 |

导航的 7 个页面入口是固定路由（`Nav.astro:6-14`），不支持增删；只允许改品牌信息。

### 5.3 关于页

| 位置 | schema 路径 | 控件 | 说明 |
| --- | --- | --- | --- |
| 主句 | `about.lead` | html-limited | 允许 `em` / `strong`，保存时沿用现有白名单 |
| 两段说明 | `about.subs` | lines | 每行一段 |
| 速览条目 | `about.facts` | records | 字符串数组 |
| 社交链接 | `about.socials` | records | icon / label / href |
| 拼贴区固定文案 | 暂不标注 | — | 「与代码对话，把日子写成故事。」等为写死文案，若要可编辑需先加字段 |

### 5.4 公告

| 位置 | schema | 控件 | 保存接口 |
| --- | --- | --- | --- |
| 公告条目 | `announcements:<id>` | 标题 / 内容 / 链接 / 启用 / 起止时间 | `/api/manage/announcements/save`、`delete` |

### 5.5 友链、网址收藏、项目、文章 / 随笔

| 页面 | 就地操作 | 接口 |
| --- | --- | --- |
| 友链页 | 申请须知就地改；已批准友链卡片编辑 / 删除 / 新增；待审队列仍回后台 | `/api/manage/friends/notice`、`save`、`delete`、`review` |
| 网址收藏页 | 每个站点卡片编辑 / 删除；页尾新增卡片；分类名就地改 | `/api/manage/nav`（整份保存，客户端合并） |
| 项目页 | 项目卡片编辑 / 删除 / 新增；详情页浮动「编辑项目」 | `/api/manage/projects/save`、`delete` |
| 文章 / 随笔列表 | 卡片悬浮「编辑 / 删除」；列表头「新建」；打开现有后台编辑器 | `/admin/posts/edit`、`/api/delete/:collection` |
| 文章 / 随笔详情 | 浮动「编辑本文」；后续可加封面 / 描述快速改 | 同上 |

### 5.6 明确保留在后台

登录、仪表盘、文章编辑器、媒体库、构建发布与回滚、评论审核与设置、站点统计、歌单管理。这些是操作型界面，前台化收益低、误操作风险高。

---

## 六、保存与发布

### 6.1 保存接口

**不新增写接口**。现有 `saveProfile` 对局部对象天然友好：缺失字段会用当前值补齐（`admin/lib/site-data.mjs:130-160`），`normalizePresentation` 也接受当前值作为兜底（`src/lib/presentation.js:47-60`）。因此：

- 文案 / 链接 / 显隐：`POST /api/manage/profile`，只传被修改的 scope 与字段。
- 公告：`POST /api/manage/announcements/save`。
- 友链：`POST /api/manage/friends/save`。
- 导航：`GET /api/manage/nav` 取当前值 → 合并 → `POST /api/manage/nav`（整份保存）。
- 项目 / 音乐：复用各自 save / update 接口。

新增接口只有一个：

```
GET /api/manage/editor/session
→ 200 { user, csrfToken, release: { name, label, builtAt }, building }
→ 401 { error }
```

放在 `manageRouter` 内（`admin/lib/routes.mjs:215` 之后），自动获得 `requireApiAuth`；`Cache-Control: no-store`。返回的 `csrfToken` 来自 `req.session.csrfToken`（登录时由 `ensureCsrf` 创建）。

**字段白名单**：客户端只能提交 schema 中声明的路径。服务端最终以 `saveProfile` / `saveX` 的清洗与长度限制为准，不信任客户端。未知字段直接丢弃或报 400。

### 6.2 发布语义

| 动作 | 当前编辑者看到 | 访客看到 |
| --- | --- | --- |
| 保存 | 当前页面 DOM 立即更新 | 旧版本 |
| 点击发布 | 工具栏显示「构建中」 | 旧版本 |
| 构建成功 | 提示「已发布，刷新查看」 | 新版本 |
| 构建失败 | 错误 + 日志链接 | 旧版本（`current` 不动） |

- 发布复用 `POST /api/build` 与 `GET /api/build/status`；编辑器不要重复触发（构建锁会返回 409）。
- 发布成功后当前页面仍是旧 DOM，需刷新一次；提供「立即刷新」按钮。
- 构建期间后台写入会被 409 拒绝（`admin/server.mjs:249-255`）。因此 **MVP 用「手动发布」**，避免编辑过程中自动构建导致保存失败。
- 自动发布作为后续可选项：编辑器停止输入 N 秒（建议 60–120s）且无构建时触发；工具栏显示倒计时；保存撞上构建时把请求排队重试。实现前需要评估构建 + 备份耗时与写入锁的交互。

### 6.3 失败与并发

- 保存失败：面板保持打开，显示服务端错误；不更新 DOM。
- 发布失败：`current` 保持旧版本；工具栏显示失败原因，链接到 `/admin/build` 查看完整日志。
- 多标签页：单管理员场景，按「后保存者覆盖」处理；后续可在 profile 顶层的 `updatedAt` 上做乐观并发提示。
- 构建期间保存：显示「正在发布，完成后可继续编辑」，并提供「排队重试」入口（MVP 可先只提示）。

---

## 七、编辑层与前台交互的冲突清单

| 冲突 | 处理 |
| --- | --- |
| Lenis 平滑滚动干扰 `scrollIntoView` / 高亮定位 | 编辑态不初始化 Lenis |
| GSAP 显现把元素置为透明 / 位移 | 编辑态跳过 `initMotion`，元素按静态 CSS 显示 |
| 横轨 pin 让卡片位置变化 | 编辑态不 pin；轨道退化为可横向滚动 |
| 磁吸 / 倾斜改变点击目标位置 | 编辑态不绑定 `data-magnetic` / `data-tilt` |
| View Transitions 跨页保存编辑态 | 编辑态内整页跳转，自动追加 `edit=1` |
| 公告自动全屏弹窗 | 编辑态跳过自动弹出，改由工具栏打开 |
| 灯箱 / 播放器 / 评论抢点击 | 只拦截 `[data-smutek-edit]` 与 `[data-smutek-item]`；其余交互保持原样 |
| 导航紧凑态 | 编辑态强制展开导航，避免标签隐藏后无法定位 |
| 噪点层 / 浮控 z-index | 工具栏与面板使用独立层级（建议 90 / 91），高于噪点 80，低于系统弹窗 |
| `prefers-reduced-motion` | 编辑态天然无动画；面板过渡也遵循该偏好 |

---

## 八、安全设计

- **鉴权**：编辑器只调用 `/api/manage/*`，全部经 `requireApiAuth`；写操作再经 `requireCsrf`。
- **入口**：编辑包是公开静态资源，但不含任何数据或密钥；未登录 session 检查 401，UI 不激活。
- **XSS**：
  - 面板回填一律 `textContent` / `value`；
  - 富文本字段只显示纯文本预览，保存后用**服务端净化后的返回值**更新页面；
  - 不把用户输入拼进 `innerHTML`。
- **图片 / 链接**：复用 `normalizeMediaUrl` 与各 `saveX` 内的 URL 校验；拒绝 `javascript:`。
- **CSRF token**：只从 session 接口返回，存内存；不写 localStorage。
- **Cookie**：沿用 `httpOnly + SameSite=Strict`；生产环境必须有 `SESSION_SECRET` 与 `COOKIE_SECURE=true`。
- **构建权限**：发布按钮只在编辑态工具栏出现；公开页面无任何构建入口。
- **CSP**：现有 report-only 策略已允许同源脚本；编辑包与样式都从 `/admin-assets` 同源加载，不需要放宽。
- **速率**：单管理员场景不额外限流；保存接口仍受构建锁约束。

---

## 九、测试与回归

### 9.1 单元测试

- `tests/editor-schema.test.mjs`：schema 路径白名单、类型、长度、默认值；确保所有 `presentation.*` 键都从 `PRESENTATION_FIELDS` 派生而不是手写。
- `tests/editor-merge.test.mjs`：局部 profile 保存不丢字段；`hero.socials` / `footer.links` 的增删排序；非法路径被拒绝。

### 9.2 覆盖率脚本（防漂移的核心）

- `scripts/check-edit-targets.mjs`：
  1. 构建站点后扫描 `dist/**/*.html` 中的 `data-smutek-edit` / `data-smutek-item`；
  2. 与 schema 做双向比对；
  3. 允许一份「仅工具栏字段」白名单（如 `siteName` / `description`）；
  4. 任何一个标注找不到 schema、或 schema 中的可编辑字段在页面上找不到标注，都失败。
- 建议把该脚本挂到 `npm run check:dist` 或 `verify` 的末尾。

### 9.3 浏览器回归

- `scripts/check-visual-editor.mjs`（沿用 `scripts/preview-admin.mjs` 的隔离预览模式）：
  1. 未登录访问 `/?edit=1`：无编辑 UI、无控制台错误；
  2. 普通访问 `/?`：不加载 `editor.js`，不请求 `/api/manage/editor/session`；
  3. 登录后 `/?edit=1`：工具栏出现；hover 高亮；点击首页文案打开面板；
  4. 修改并保存：DOM 更新；刷新后值仍在；
  5. 未发布时普通窗口看不到新值；发布成功后可见（可用 fixture 构建）；
  6. 401：保存时提示重新登录；
  7. 390px：面板为底部抽屉，可保存文字；
  8. 页面 HTML 中不含用户数据或 CSRF。
- 现有回归照常：`npm run verify`、`test:admin-ui`、`test:admin-interactions`、`test:public-ui`、`test:reading-ui`、`test:refinement-ui`、`test:palette-ui`、`test:liquid-glass`。

### 9.4 手工验收清单

- [ ] 首页改 6 个以上不同字段并发布，普通窗口全部正确；
- [ ] 公告新增 / 编辑 / 删除 / 停用，编辑态与访客态都正确；
- [ ] 页脚链接增删排序；
- [ ] 移动端文字编辑与保存；
- [ ] 构建失败（临时制造语法错误）时线上版本不变；
- [ ] 退出登录后刷新 `?edit=1`，编辑 UI 消失。

---

## 十、实施计划

### 阶段 0：前置与契约（约 0.5–1 天）

1. **修复本机 `current`**：把真实目录迁移为一个指向最新 release 的 junction（或给 `publish()` 增加「目录自动转换为链接」的迁移分支）。这是既有 P0-3，不修复则原型无法验证发布。
2. 新建 `src/lib/edit-schema.mjs`：
   - 从 `PRESENTATION_FIELDS` 派生 `presentation.*`；
   - 补充 `hero.*`、`about.*`、`footer.*` 与集合 scope；
   - 导出 `EDIT_FIELDS`、`getFieldMeta(path)`、`isEditablePath(path)`。
3. 新建 `src/lib/edit-attrs.js`：`editAttrs(path, type?)` → `{ 'data-smutek-edit': path, ... }`。
4. 在 `src/scripts/site/index.js` 增加编辑态判断（此阶段不改变行为，仅留钩子）。

### 阶段 1：首页 + 页脚 + 公告原型（约 3–5 天）

1. `BaseLayout.astro` 增加内联 bootstrap；`astro.config.mjs` 增加 `/admin-assets` 开发代理。
2. 新建 `admin/lib/editor.mjs` + `GET /api/manage/editor/session`。
3. 新建 `admin/public/editor/editor.js`、`editor.css`：
   - session、工具栏、高亮框、面板、保存态、发布轮询；
   - `text` / `lines` / `boolean` / `select` / `media`（URL 版）控件。
4. 标注首页（`index.astro`）、页脚（`Footer.astro`）、导航品牌（`Nav.astro`）、公告（`AnnouncementBar.astro`）。
5. 公告编辑面板 + 编辑态跳过自动弹窗。
6. 手动发布按钮与状态轮询；发布后刷新提示。
7. `scripts/check-visual-editor.mjs`、`scripts/check-edit-targets.mjs`；加入 `package.json`。
8. 回归：`npm run verify` + 现有 UI 套件；确认普通页面 HTML 无编辑痕迹。

**原型验收**：登录后台 → 点「可视化编辑」→ 在首页点击任意文案修改 → 保存后页面立即变化 → 发布 → 普通窗口看到新值。若这一条链路跑不通，不进入阶段 2。

### 阶段 2：站点级文案与配置（约 5–7 天）

- 关于页（lead / subs / facts / socials；视需要把拼贴文案提成字段）。
- 页脚 links records、版权 / 归属。
- 首页区块句柄：显隐、数量；站点信息面板（siteName / description / defaultTheme / wallpaperMode）。
- 媒体库选择器接入（复用 `admin/public/picker.js`）。
- 导航品牌头像 / 昵称 / 副标题。
- 移动端底部抽屉与键盘路径。

### 阶段 3：集合类就地增删改（约 7–10 天）

- 友链页：notice、已批准条目编辑 / 删除 / 新增。
- 网址收藏页：链接卡片增删改、分类名。
- 项目页：卡片增删改；详情页「编辑项目」。
- 文章 / 随笔卡片：编辑 / 删除 / 新建入口，跳现有编辑器；详情页「编辑本文」。
- 文章封面 / 描述的快速编辑（frontmatter），视收益决定。
- 可选自动发布（防抖 + 排队 + 构建锁交互）。

### 阶段 4：加固与收口（约 2–3 天）

- 无障碍走查、焦点圈定、快捷键。
- 文档：`docs/CONFIGURATION.md` 增加可视化编辑章节，`docs/DEVELOPMENT.md` 增加字段标注规范。
- `CHANGELOG.md`、README 最近更新。
- 性能与缓存检查：发布后的 HTML 缓存头、编辑包缓存版本。

---

## 十一、风险清单

| # | 风险 | 影响 | 缓解 |
| --- | --- | --- | --- |
| R1 | 本机 `current` 是真实目录 | 发布必失败，原型无法验收 | 阶段 0 先修成 junction；保留备份 |
| R2 | 构建期间写入 409 | 自动发布时保存失败 | MVP 手动发布；后续排队重试 |
| R3 | 构建 + 备份耗时 | 用户以为「没反应」 | 工具栏实时状态；失败日志入口；手动发布 |
| R4 | 字段标注与 schema 漂移 | 点击无反应或保存错字段 | `check-edit-targets.mjs` 双向校验并进 CI |
| R5 | 动画 / 平滑滚动抢事件 | 高亮错位、点击穿透 | 编辑态整页加载并跳过 motion |
| R6 | 乐观更新与服务端不一致 | 页面显示与源数据不同 | 以服务端返回值为准；结构变化提示刷新 |
| R7 | 公告自动弹窗挡编辑 | 无法开始编辑 | 编辑态跳过自动弹出，改工具栏入口 |
| R8 | 富文本字段 XSS | 保存的标记被执行 | 只用服务端净化结果；客户端纯文本预览 |
| R9 | session 过期 | 保存失败、输入丢失 | 面板保留输入 + 登录链接；CSRF 由 session 接口刷新 |
| R10 | 发布后浏览器缓存旧 HTML | 用户看不到新版本 | 检查 nginx 缓存头；发布后带版本参数刷新 |
| R11 | 多标签同时编辑 | 后保存覆盖先保存 | 单管理员可接受；后续加 `updatedAt` 提示 |
| R12 | 移动端点击目标小 | 难以编辑 | 阶段 2 做底部抽屉；先桌面 |
| R13 | 编辑包公开可访问 | 信息暴露 | 包内无数据；所有数据接口鉴权 |
| R14 | Windows 原子切换空窗 | 极短时间 404 | 既有机制；不在本方案内改动 |

---

## 十二、明确不做

- 拖拽排序 / 自由布局 / 任意新增区块。
- 文章 Markdown 正文的内联富文本编辑。
- 评论审核、媒体库、构建发布、统计的前台化。
- 运行时 SSR 或「所有访客秒级看到修改」。
- 多人协作、字段级冲突合并、编辑历史时间线。
- 为所有访客页面注入编辑脚本或提前加载编辑包。

---

## 十三、待确认

1. 原型范围是否就按「首页 + 页脚 + 公告」执行？
2. 是否接受 `?edit=1` 作为编辑入口（后台仪表盘提供按钮），还是更想要后台内嵌预览页？
3. 发布是「手动点按钮」优先，还是一开始就要「停止输入后自动发布」？
4. 是否同意阶段 0 先修复 `current` 发布链接（会动到本机发布目录结构，需要先备份）？

---

## 附录：关键源码索引

| 主题 | 位置 |
| --- | --- |
| 前台布局与脚本入口 | `src/layouts/BaseLayout.astro:133-165` |
| 首页文案与区块 | `src/pages/index.astro:22-63` |
| 导航品牌与固定入口 | `src/components/Nav.astro:6-37` |
| 页脚 | `src/components/Footer.astro:19-77` |
| 公告运行时逻辑 | `src/components/AnnouncementBar.astro:23-146` |
| 前台站点脚本生命周期 | `src/scripts/site/index.js:78-124` |
| 前后台共用字段契约 | `src/lib/presentation.js:1-60` |
| 后台表单生成 | `admin/lib/presentation-fields.mjs:1-45` |
| 站点数据保存 | `admin/lib/site-data.mjs:128-163`（profile）、`342-385`（公告） |
| 管理接口 | `admin/lib/routes.mjs:215-451` |
| 会话与 CSRF | `admin/server.mjs:173-255`、`admin/lib/auth.mjs:62-68` |
| 构建发布 | `admin/lib/build.mjs:296-392` |
| 发布输入快照 | `admin/lib/release-input.mjs:8-27`、`scripts/prepare-release.mjs:19-35` |
| 公开快照读取 | `admin/lib/published-state.mjs:8-24` |
| 构建期间写入拒绝 | `admin/server.mjs:249-255` |
| 后台静态资源与版本 | `admin/server.mjs:118-121`、`admin/views.mjs:66` |
| 后台隔离预览测试 | `scripts/preview-admin.mjs`、`scripts/check-admin-ui.mjs` |
