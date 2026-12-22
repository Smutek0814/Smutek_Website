# 顶部导航 + 博客后台 重设计方案（修订版）

- 日期：2026-12-09
- 状态：**导航路线已确认（路 C），仍未改动任何代码**
- 决策过程：
  1. 初选导航玻璃 → 引入 liquid-glass kit
  2. 导航标签 → **只留中文**
  3. 后台视觉 → **编辑台方向**
  4. 用户补充 → 「如果液态玻璃不好整或者不好看，也可以改成使用模糊的顶栏，或者直接不分开了直接与页面顶部接上那种」
  5. 并列评估三条路后 → **确认走路 C：齐顶磨砂栏**
- **定案**：导航走路 C（§1.0 + §四「走路 C」）；后台走编辑台方向（§二）。路 A / 路 B 保留在文档里作备选记录，本轮不实施。

证据来源：前台 dev（:4321）实拍 + DOM/计算样式探针；后台用 `scripts/preview-admin.mjs` 隔离预览实拍（一次性凭据，未接触真实账号与数据）。截图在 `.test-tmp/nav-audit/`、`.test-tmp/admin-audit/`，均已被 `.gitignore` 忽略。

---

## 零、必须先说：核实后发现四个新事实

你在选择时没有这些信息。它们不改变「路线 B 可行」，但会改变**风险和预期**。

### 事实 1：kit 的玻璃折射的是「重建出来的页面」，不是真实像素

`dom-snapshot.ts` 头部注释原文：

> A WebGL lens cannot read the page's pixels, so glass that bends the page needs the page as a texture. This paints a **good-enough picture** of it… **It is not a browser renderer: no shadows, conic gradients, masks, rotation or ::before/::after.**

也就是说，kit 用 WebGL2 画一个位移透镜，但透镜的输入是它用 Canvas2D **临摹**出来的页面。本站导航下方有：

- `atlas.css:32` 的全屏 `feTurbulence` 噪点层
- hero 的双层渐变遮罩
- GSAP 的 `clipPath: inset()` 揭示动画和 `yPercent` 视差
- 卡片阴影

这些**都不会进入折射**。当前用的 SVG `backdrop-filter` 折射的是真实合成结果，所以不存在这个问题。

**影响**：导航停在 hero 上方时（背景是壁纸 + 渐变），临摹得比较准；滚到卡片区时，折射里的画面会和实际看到的有出入。

### 事实 2：kit 会把图片用 CORS 重新请求一遍

同一份注释：

> An image from another origin is requested again with CORS; if its server does not allow that it is left out.

本站首页开发态已经 **13.7MB / 114 请求**，其中壁纸单张 2.09MB 且已被请求两次。kit 会为纹理再请求一次。

### 事实 3：固定定位的玻璃在滚动时会反复重拍

我读了 `glass-layer.tsx:1008-1060`。kit 用页面坐标计算玻璃位移：

```js
const dx = lx - page.lx + scrollX - page.sx
const dy = ly - page.ly + scrollY - page.sy
const rides = ... Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05
const carried = rides && byScroll
```

对 `position: fixed` 的导航，`dy` 等于滚动增量，所以 `rides` 恒为 false、`carried` 恒为 false —— kit **正确识别**了「玻璃不随页面走」，因此滚动时会重新读取快照，快照余量（`slack`）用尽就重拍。

**好消息**：模型是对的，不会出现「折射往反方向滑」的错乱。
**坏消息**：滚动期间要反复重拍 DOM。当前 SVG 方案是 GPU 合成的，实测 **72fps、零长任务**。kit 的重拍成本需要实测。

### 事实 4：依赖版本

| 包 | 版本 | 备注 |
| --- | --- | --- |
| `@astrojs/react` | 7.1.9 | 额外引入 peer `oxc-transform-react >=0.145.0 <0.157.0` |
| `react` / `react-dom` | 19.3.1 | |
| `tailwindcss` / `@tailwindcss/vite` | 4.3.5 | Vite peer `^5.2 \|\| ^6 \|\| ^7 \|\| ^8`；本项目 Vite 8.2.1，兼容 |
| `@ui-sdk/core` / `@ui-sdk/react` | **0.1.0-beta.13** | kit registry 钉死 beta.13；npm 最新已是 beta.24。**beta 依赖进生产** |
| `@hugeicons/react` | 1.1.10 | 可选；也可用本站现有的 `Icon.astro` 内联 SVG |

kit 需要落地的文件（`button` + `button-group` 两个 registry item）：

```
src/components/liquid-glass/dom-snapshot.ts
src/components/liquid-glass/engine.ts
src/components/liquid-glass/glass-layer.tsx
src/components/liquid-glass/glass-button.tsx
src/components/liquid-glass/glass-button-group.tsx
src/components/liquid-glass/glass-popup.tsx
```

按 skill 规则**逐字复制，不改一个字符**。

### 我的建议：把导航的材质路线重新拿出来比

这四个事实不构成「别用 kit」，但它们让 kit 变成了一场需要先验证的赌注。而用户补了一句很关键的话：

> 如果顶部导航栏的液态玻璃效果不好整或者不好看，也可以改成使用模糊的顶栏，或者直接不分开了直接与页面顶部接上那种。

这句话把第三条路打开了，而且**这条路很可能不是退路，是更好的设计**。所以先并列摆出来：

---

#### 路 C：齐顶磨砂栏（用户提出）—— **推荐**

不浮动、不圆角、不留缝。导航不再是一个浮在页面上的物件，而是页面自己的顶边。

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◐ Smutek   首页  文章归档  项目实验  日常碎片  网址收藏  友情链接  关于作者   ⌕ ◐ 探索 │  64px
├──────────────────────────────────────────────────────────────────────────────┤  1px 发丝线
│                                                                              │
│                              壁纸 / 正文                                      │
```

| 项 | 值 |
| --- | --- |
| 定位 | `position: fixed; top: 0; left: 0; right: 0`；去掉 `translateX(-50%)`、`top: 16px`、`border-radius: 999px` |
| 高度 | 64px，滚动后 56px |
| 底色 | `color-mix(in srgb, var(--bg) 78%, transparent)`，滚动后 86% |
| 模糊 | `backdrop-filter: blur(18px) saturate(1.4)` —— 唯一的材质手段，纯 CSS |
| 内容容器 | `width: min(100% - 3rem, 84rem)`，与首页区块同宽 |
| 当前页指示 | 2px 品牌色下划线，从标签底部一直走到栏底发丝线并与之相接 |
| 玻璃体数量 | **0**（栏是普通元素，链接是普通链接） |

**这条路解决什么**

1. **可读性靠结构解决，不靠参数。** 78% 底色 + 18px 模糊，下面是壁纸还是黑卡都压得住。现在的 24% + 0.8px 是在赌运气。
2. **风险 R2 / R3 / R4 / R5 / R7 全部消失。** 没有 WebGL、没有 dom-snapshot 重建、没有 CORS 重请求、没有滚动重拍、没有 beta 依赖、不必为它引入 React 19 + Tailwind v4。
3. **宽度第一次对齐。** 现状导航 `min(100% - 3rem, 89rem)` = **1335px**，首页区块 `84rem` = **1260px**，永久错开 75px。齐顶栏把内容容器改成 `84rem`，导航边缘和正文边缘第一次落在同一条线上。
4. **和站点的语言一致。** 这站是衬线大标题 + `01 / WRITING` 刊号 + 暖白/陶土两色，属于编辑版式。浮动玻璃胶囊是产品 UI 的手势，和它打架；齐顶 + 发丝线是杂志的做法，和它同频。

**这条路要付什么**

1. **全站唯一的「材质高光时刻」被拿掉。** 现有 SVG 引擎（3 通道色散 + 边缘折射）是真实折射，不是假模糊。齐顶栏没有边缘可折射，它就闲置了。
2. **轮廓变了。** 从「一个浮在页面上的物件」变成「页面的顶边」。这是审美取舍，不是对错。
3. **首页顶部 64px 压着壁纸。** 壁纸顶部一般是天空/渐变，78% 底色下没问题；但换一张顶部有主体的壁纸需要留意。

**材质挪去哪，而不是丢掉**：折射只有在小面积、浮在内容上、看得见边缘时才成立。所以留给——**探索弹窗**（模态层压在模糊背景上）、**首页身份胶囊** `.atlas-hero__identity`（浮在壁纸上）、**右下三个浮动控件**（外观 / SOUNDTRACK / 回顶）。这些位置用现有 SVG 引擎或 kit 都成立，导航不必背这个包袱。

---

#### 路 B：浮动胶囊 + liquid-glass kit（第一版方案）

保留 1335px 浮动胶囊的轮廓，用 kit 的 `GlassButtonGroup` 把 11 个玻璃体压到 2 个。材质上限最高，同时承担全部 9 条风险，需要先在分支里验证再决定是否替换。

#### 路 A：浮动胶囊 + 现有 SVG 引擎只调参数

轮廓不变，一行代码不换引擎：把 `.atlas-nav__glass` 的 24% 提到 62%、`blur(.8px)` 提到 14px、删掉 `glass-buttons.js` 里那 10 个逐按钮玻璃、中文标签 10px → 15px。1 天，零依赖风险，材质上限是「不错的磨砂」，不是「液态玻璃」。

---

#### 三条路怎么选

| | 路 A 调参 | 路 B 上 kit | 路 C 齐顶 |
| --- | --- | --- | --- |
| 工作量 | 1 天 | 3–5 天 + 依赖迁移 | 1–2 天 |
| 材质上限 | 磨砂 | 液态玻璃 | 磨砂 |
| 新增依赖 | 无 | React 19 + Tailwind v4 + `@ui-sdk/*` beta.13 | 无 |
| 引入的风险 | 无 | R1–R9 全在 | 无 |
| 导航与正文对齐 | 否（差 75px） | 否（差 75px） | 是 |
| 玻璃体数量 | 1 | 2 | 0 |
| 与编辑版式的关系 | 打架 | 打架 | 同频 |

**我的判断：走 C。** 理由不是「B 做不出来」，而是——用户嫌导航难看，根因是 11 个玻璃体互相抢、24% 透明度压不住内容、10px 中文标签、当前页看不出。这四条在 C 里是**结构上消失**的（玻璃体 0、78% 底色、15px 标签、下划线走到栏底），在 B 里是**参数上调好**的。前者不依赖任何一次验证，后者依赖 9 条风险全部不炸。

而且 B 的核心卖点——边缘折射和色散——在 1335px 横贯视口的胶囊上本来就要贴着屏幕边缘才看得见，用户实际看到的概率很低。真正读得懂折射的是探索弹窗和右下浮控，把预算花在那儿更值。

**若仍想保留胶囊轮廓**，建议走 A 而不是 B：A 能吃到同样的可读性收益，1 天，且不押注 beta 依赖。

---

## 一、导航重设计

### 1.0 路 C 的具体参数与改动清单（推荐路线）

**尺寸**

```css
.atlas-nav {
  position: fixed; inset: 0 0 auto 0;
  height: 64px; padding: 0;
  border: 0; border-bottom: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
  border-radius: 0;
  background: color-mix(in srgb, var(--bg) 78%, transparent);
  backdrop-filter: blur(18px) saturate(1.4);
  box-shadow: 0 1px 0 rgba(255,255,255,.06);   /* 代替投影：一条贴边的受光 */
  transition: height .3s, background .3s;
}
.atlas-nav[data-scrolled] { height: 56px; background: color-mix(in srgb, var(--bg) 86%, transparent); }

/* 内容与正文同宽，边缘对齐 */
.atlas-nav__inner { width: min(100% - 3rem, 84rem); margin: 0 auto; height: 100%; display: flex; align-items: center; }
```

**链接与当前页**

```css
.atlas-nav__links a { font-size: 15px; font-weight: 550; padding: 0 2px; color: var(--text-muted); position: relative; }
.atlas-nav__links a:hover { color: var(--text); }
.atlas-nav__links a[aria-current='page'] { color: var(--brand); }
.atlas-nav__links a[aria-current='page']::after {
  content: ''; position: absolute; left: 0; right: 0; bottom: -22px; height: 2px;
  background: var(--brand); transform-origin: left; animation: nav-underline .35s cubic-bezier(.22,.61,.36,1);
}
@keyframes nav-underline { from { transform: scaleX(0); } to { transform: scaleX(1); } }
```

下划线落在栏底那条发丝线上（`bottom` 取负值指向栏底），于是「当前页」变成栏底线上的一小段品牌色——不需要胶囊高亮，一眼可辨。

**连带改动（齐顶会改变顶部占位，必须一起改）**

| 位置 | 现状 | 改为 |
| --- | --- | --- |
| `atlas.css:29` `html { scroll-padding-top }` | `100px` | `80px` |
| `global.css:181` `scroll-padding-top` | `6.5rem` | `5rem` |
| `global.css:1909` `scroll-margin-top` | `6.5rem` | `5rem` |
| `global.css:3060` / `3105` `scroll-margin-top` | `7rem` | `5.5rem` |
| `editorial.css:72` 标题 `scroll-margin-top` | `110px` | `84px` |
| `atlas.css:107` 移动端 `main { padding-top }` | `110px` | `76px` |
| `atlas.css:107` 移动端 `.atlas-nav` | `top: 12px; height: 62px; border-radius` 继承 | `top: 0; height: 56px; border-radius: 0; width: 100%` |
| `atlas.css:38` `.atlas-nav` | `top:16px; translateX(-50%); width:min(100%-3rem,89rem); height:70px; padding:0 22px; border-radius:999px` | 见上 |
| `glass-buttons.js` | 给 7 链接 + 3 工具逐个注入玻璃 | **整个文件停用**（`Nav.astro` 不再引用） |
| `navigation-glass.css` | 胶囊玻璃 + 逐按钮玻璃 | 只保留给探索弹窗 / 身份胶囊 / 右下浮控使用 |

`atlas.css:95-96` 的 `html[data-style='glass']` 分支里有 `--nav-bg` 覆盖，需同步改成新写法。

---

### 1.1 现状诊断（实测）

| 问题 | 实测数据 |
| --- | --- |
| 玻璃压不住内容 | `.atlas-nav__glass` 是 `rgba(255,253,249,.24)` + `blur(.8px)`；位移图中心位移为 0，只有边缘折射。y=1300 时壁纸和黑卡完全穿透导航（`nav-audit/02-home-y1300.png`） |
| 胶囊里套了 7 个小玻璃丸 | `glass-buttons.js:9` 给 7 个链接 + 3 个工具按钮**每个**注入 `.nav-button__glass` / `.nav-button__light`，克隆 10 个 SVG 滤镜、生成 10 张 canvas 位移图。实测每个链接带 `box-shadow: rgba(255,255,255,.58) 0 1px 0 0 inset` 内高光 |
| 文字兜底无效 | `navigation-glass.css:145` 是 `text-shadow: 0 1px 2px var(--surface)`——近白色、2px 偏移，对深色图完全无效 |
| 中文标签 10px | `.atlas-nav__links small` 实测 `10px / rgb(98,95,88)` |
| 当前页指示太弱 | 只改文字颜色 `rgb(169,78,50)` + 一层 `linear-gradient(135deg, rgba(255,255,255,.28), …)`；滚到 y=1300 看不出当前在哪页 |
| 胶囊横贯整页 | 实测 `1335 × 70`，左右各留 52px；边缘折射贴着视口看不到 |
| 「探索」图标读成等号 | `.atlas-menu-lines` 是 15px / 10px 两条 1px 横线 |
| 探索弹窗不属于玻璃家族 | `dialog.atlas-menu` 是纯白 `--surface` + 28px 圆角，配 14px 全屏模糊 |

**玻璃体数量：11（1 胶囊 + 7 链接 + 3 工具）→ 目标 2。**

### 1.2 设计方向：一条磨砂玻璃镇纸

> 以下 1.2–1.6 是**路 B（浮动胶囊 + kit）**的完整设计。走推荐的路 C 时只看 1.0；走这条路时 1.0 里的四条诊断同样要修（玻璃体数量、透明度、标签字号、当前页指示），但容器与轮廓保留。

**参照物**：一条磨砂玻璃镇纸压在一叠纸上。它不是窗户——有厚度、有分量，会把下面的东西压住；能隐约看到下面的色彩和运动（这是玻璃的意义），但字永远在它上面站得住。

### 1.3 结构

```
┌──────────────────────────────────────────────────────────────────────────┐
│  ◐ Smutek        [ 首页 文章归档 项目实验 日常碎片 网址收藏 友情链接 关于作者 ]   [⌕] [◐] [探索]  │
│   纯元素          一块玻璃（GlassButtonGroup，7 个纯链接）                    一块玻璃      │
└──────────────────────────────────────────────────────────────────────────┘
```

```tsx
<header className="atlas-nav" transition:persist="site-navigation">
  <a className="atlas-brand" href="/">…</a>                    {/* 纯元素，不玻璃 */}

  <GlassButtonGroup aria-label="主导航" size="md">
    {items.map((item) => (
      <GlassButtonGroupItem asChild key={item.href}>
        <a href={item.href} aria-current={current(item.href) ? 'page' : undefined}>
          {item.label}
        </a>
      </GlassButtonGroupItem>
    ))}
  </GlassButtonGroup>

  <GlassButtonGroup aria-label="工具" size="md">
    <GlassButtonGroupItem asChild>
      <a href="/search/" aria-label="搜索" aria-keyshortcuts="/ Meta+K"><Icon name="search" /></a>
    </GlassButtonGroupItem>
    <GlassButtonGroupItem aria-label="切换主题" onClick={toggleTheme}><Icon name="sun" /></GlassButtonGroupItem>
    <GlassButtonGroupItem aria-label="探索" onClick={openMenu}>探索</GlassButtonGroupItem>
  </GlassButtonGroup>
</header>
```

这正是 kit 自己的规则「**The group is the glass, its items are plain**」——一块玻璃体，7 个纯链接。玻璃体 11 → 2。

### 1.4 具体参数

**材质**

- 主导航组用 `material="clear"`（它下面始终有壁纸或正文可折射，符合 kit 的「Give clear glass something to bend」）。
- 工具组用 `material="clear"`，与主导航同族。
- 玻璃本体之外，**保留一层 CSS 兜底**（kit 自己会做无 WebGL2 回退，但回退后的观感需要实测）：

```css
.atlas-nav {
  background: color-mix(in srgb, var(--surface) 62%, transparent);
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.5),
    0 1px 2px rgba(20,20,19,.06),
    0 16px 40px -20px rgba(20,20,19,.28);
}
```

双层阴影（环境影 + 透射影），符合设计规范。

**文字兜底改成真正的光晕**（补上事实 1 造成的对比度缺口）

```css
.atlas-nav :is(a, button) {
  text-shadow: 0 0 12px color-mix(in srgb, var(--surface) 85%, transparent);
}
```

**标签：只留中文**（按你的决定）

- 7 项：`首页 / 文章归档 / 项目实验 / 日常碎片 / 网址收藏 / 友情链接 / 关于作者`
- 字号 15px，字重 550，单行。4 字中文宽度均匀，比现在的中英双行窄得多。
- 英文移入 `title` 与 `aria-label`；完整双语保留在「探索」弹窗里（那里本来就有 `Home / 首页`）。
- 移除 `.atlas-nav__links small` 的 10px 样式。

**当前页指示**

kit 的 `GlassButtonGroupItem` 不提供选中态，需要自己加。用一条线而不是一个容器：

```css
.atlas-nav__link[aria-current='page'] {
  color: var(--brand);
  font-weight: 600;
}
.atlas-nav__link[aria-current='page']::after {
  content: ''; position: absolute; left: 12px; right: 12px; bottom: 2px;
  height: 2px; border-radius: 2px; background: var(--brand);
  transform: scaleX(1); transform-origin: center;
  transition: transform .45s cubic-bezier(.16,1,.3,1);
}
.atlas-nav__link::after { transform: scaleX(0); }
```

**尺寸**

| | 现在 | 改成 |
| --- | --- | --- |
| 宽度 | `min(100% - 3rem, 89rem)` = 1335px | `min(100% - 3rem, 74rem)` = 1184px |
| 高度 | 70px | 64px |
| 控件行高 | 无统一 | **40px**（`size="md"`，kit 规定一行一个高度） |
| 滚动后 | 无变化 | 收到 56px，底色升到 `.78`，阴影加深 |

**「探索」图标**：两条等长横线 → 三条不等长（15 / 11 / 15px），或文字 + 右下小箭头。现在那个 `=` 会被读成等号。

**探索弹窗**：底色改用同参数玻璃（更实：`.86`），遮罩从 `blur(14px)` 降到 `blur(6px)` + `rgba(20,20,19,.35)`；7 项在 2 列网格里最后一项跨两列，消除右下空洞。

**移动端**：结构不变（头像 + 品牌 + 搜索 / 主题 / 探索），「探索」文字保留——它是移动端唯一完整入口。`GlassButtonGroup` 在 390px 下需要实测是否放得下 7 个中文标签；放不下就退化成「品牌 + 工具组」，完整导航进弹窗。

### 1.5 工程接入

**Tailwind v4：只导入 theme + utilities，不导入 preflight**

```css
/* src/styles/tailwind.css */
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities);
```

理由：Tailwind 的 preflight 会重置 `h1-h6` / `button` / `a` / `ul` / `img` 等元素，而本站有 9 个样式表、1900+ 行全局 CSS 依赖浏览器默认样式。**导入 preflight 会打穿整个前台。** kit 的组件自带完整类名，理论上不依赖 preflight；导航岛内补一个极小的作用域 reset 即可。

**Astro 配置**

```js
// astro.config.mjs
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
});
```

**`transition:persist` 与 `aria-current`**

导航是 `transition:persist`，React 岛屿在换页时**不会重新渲染**，所以 `aria-current` 必须命令式更新——沿用现有的 `src/scripts/site/index.js:57` 做法，在 `astro:page-load` 里同步。

**图标**：kit 不带图标。用本站现有的 `Icon.astro` 内联 SVG 集合（`search` / `sun` / `moon` / `monitor` / `arrow-up-right` 等），不引入 `@hugeicons`，少一个依赖。

### 1.6 导航改动清单

| 文件 | 改动 |
| --- | --- |
| `package.json` | 新增 `@astrojs/react` `react` `react-dom` `tailwindcss` `@tailwindcss/vite` `@ui-sdk/core@0.1.0-beta.13` `@ui-sdk/react@0.1.0-beta.13` |
| `astro.config.mjs` | 加 `react()` 集成 + `tailwindcss()` Vite 插件 |
| `src/styles/tailwind.css` | 新建，只导入 theme + utilities |
| `src/components/liquid-glass/*` | 6 个 kit 文件，**逐字复制** |
| `src/components/Nav.tsx` | 新建，React 岛屿，结构见 §1.3 |
| `src/components/Nav.astro` | 改为薄壳，挂载岛屿 + `transition:persist` |
| `src/scripts/site/glass-buttons.js` | **删除**（kit 接管玻璃按钮） |
| `src/scripts/site/glass-textures.js` | **删除**（kit 接管位移图） |
| `src/lib/liquid-glass.js` | 复核是否还有其他调用方，无则删除 |
| `src/components/Nav.astro:35-47` | SVG 滤镜定义删除（kit 用 WebGL2） |
| `src/styles/navigation-glass.css` | 保留 CSS 兜底与光晕；去掉 `.nav-button__*` 规则 |
| `src/styles/atlas.css:38-52` | 宽高、滚动态、标签字号、当前页下划线、探索图标 |
| `src/scripts/site/index.js:57` | 确认 `aria-current` 同步在新结构下仍生效 |

---

## 二、博客后台重设计（编辑台方向，纯 CSS）

后台是 Express 服务端模板字符串（`admin/views.mjs` 84KB），没有组件体系。要用 kit 必须整体重写成 React SPA，是数周级工程。**本轮后台只做 CSS 与布局，不引入 React。**

### 2.1 现状诊断（实测）

| 问题 | 证据 |
| --- | --- |
| 和前台是两套设计语言 | 前台有衬线大标题、`01 / WRITING` 刊号、陶土单强调色；后台是通用 SaaS 仪表盘 |
| 顶栏中间 500px 是空的 | `views.mjs:175` 有 `<div class="spacer"></div>` |
| 仪表盘 6 张等大卡，5 张是 0 | 权重完全平均，没有主次；趋势图是 340px 高的空盒子 |
| `—` 趋势指示读成下划线 | DOM 实测：`.stat__row` 里 `.stat__value` 后紧跟 `<span class="delta delta--flat">—</span>`，视觉上就是 `3,420_` |
| 移动端按钮文字被折断 | 390px 下「写文/章」「去发/布」「看评/论」「看网/站」（`admin-audit/16-dashboard-mobile.png`） |
| 编辑器右侧 10+ 字段一路到底 | 无分组；SEO / AI 摘要 / 主色调与标题、日期平级 |
| 登录页左侧空旷 | 3D 球体孤悬中间；品牌副标题 `写作 · 记录 · 分享` 对比度极低 |
| 整体对比度偏低 | 卡片边框极淡，与背景几乎融合 |

### 2.2 设计方向：一张杂志编辑台

前台已经在用刊号语言，后台应该延续它。编辑台：左边稿件抽屉（内容），中间稿纸（工作区），右边批注（设置）；有明确的「当前稿件」和「待办」。

### 2.3 具体方案

**A. 统一到前台语言**

- 页面标题 `h1` 换衬线（`--font-display`）。
- 每页加**刊号**：标题上方小号等宽陶土色 `01 / DASHBOARD`、`02 / WRITING`…，呼应前台 `01 / WRITING`。
- 陶土色**只用于「当前」和「主操作」**（现在用得太散）。
- 卡片底色对齐前台暖白 `#FAF9F5`，边框 `rgba(20,20,19,.10)` → `.14`。

**B. 顶栏：把空隙填上真正有用的东西**

```
[☰] 博客后台 › 仪表盘  ● 准备就绪   [写文章]   [⌕ 搜索 Ctrl K] [◐] [P preview ⌄]
                                      ↑ 页面级主操作，就地
```

- 删掉 `.spacer`，中间放页面级主操作（仪表盘=「写文章」，列表页=「新建」，构建页=「构建并发布」）。
- 「准备就绪」从独立胶囊改成 6px 圆点 + 文字。
- 命令面板缩短为 `⌕ 搜索 Ctrl K`。
- 顶栏高度 68px → 56px。

**C. 侧边栏：去掉分组文字，用分隔线 + 序号**

- 13 项保留，5 个分组标签（内容 / 页面 / 互动 / 数据 / 发布）改成 **1px 分隔线**分 5 段。
- 每项加序号 `01`–`13`（等宽 11px，`opacity .4`），呼应前台刊号。
- 当前项：从「桃色底 + 橙字」改成**左侧 3px 陶土竖线 + 文字加粗**，底色只留极淡暖色。
- 折叠态保留 48px，图标居中，序号隐藏。
- 底部「个人内容工作室 ◇」删掉（纯装饰）。

**D. 仪表盘：做出主次**

```
┌──────────────────────────────┬────────┬────────┬────────┐
│  总访问量  3,420              │ 今日 0 │ 近7天 0 │ 近30天 0│
│  ▁▂▃▅▆▇  趋势线               │        │        │        │
└──────────────────────────────┴────────┴────────┴────────┘
┌────────────────────────────────────────────────────────┐
│  待办：待审评论 3 · 草稿 2 · 上次构建 2 小时前          │
└────────────────────────────────────────────────────────┘
```

- 主卡大号衬线数字 + 趋势线，占 2 倍宽；3 张次卡小号。
- 「发布状态」4 个按钮改成 **1 个主按钮 + 3 个文字链接**，横向一行。
- 内存告警从全宽红条改成一行紧凑提示（图标 + 文字 + 右侧「查看」）。
- 趋势图空态：1px 基线 + 居中一行小字，高度 340px → 180px。

**E. 数字与趋势指示**

- `.delta--flat` 的 `—` 移到数字**右上角**做小号徽标，或值为 0 时不渲染。现在它读成下划线。
- 数字保持 `ui-monospace` + `tabular-nums`。

**F. 编辑器：右侧设置分组 + 折叠**

1. **发布**（状态 / 日期 / 分类 / 标签）—— 默认展开
2. **SEO**（描述 / 关键词 / 封面 / 优先级）—— 默认收起
3. **高级**（AI 摘要 / 主色调 / 作者 / slug）—— 默认收起

标题输入提到最上方，全宽，28px 衬线；工具栏 `sticky` 固定在编辑区顶部。

**G. 登录页：把左侧填实**

- 品牌副标题 `写作 · 记录 · 分享` 对比度提到可读。
- 3D 球体下移缩小，作为背景而非主体。
- 左侧加一行真实信息（最近构建时间 / 文章数 / 待审评论数）。
- 右侧登录卡去掉「专注创作，余下的交给这里。」装饰语。

**H. 移动端**

- 4 个操作按钮：`white-space: nowrap` + 横向滚动，或 2×2 网格。**绝不允许断词**。
- 顶栏：面包屑只留当前页名，命令面板收成图标。
- 侧边栏：抽屉式，从左滑入，带遮罩。

### 2.4 后台改动清单

| 文件 | 改动 |
| --- | --- |
| `admin/views.mjs:96-131` | `NAV_GROUPS` 去掉 `label` 改分隔线；每项加序号 |
| `admin/views.mjs:171-180` | 顶栏删 `.spacer`，加页面级主操作；保存状态改圆点 |
| `admin/views.mjs:243-408` | 仪表盘骨架改「1 主 + 3 次 + 1 列表」 |
| `admin/views.mjs:472-590` | 编辑器右侧设置分 3 组 + 折叠 |
| `admin/views.mjs:209-214` | 登录页左侧补真实信息 |
| `admin/public/pearl.css` | 刊号、衬线标题、序号、分隔线、当前项竖线、对比度 |
| `admin/public/admin.css` | 卡片边框、顶栏高度、按钮 `nowrap`、移动端抽屉 |
| `admin/public/editorial.css` | 复核现有覆盖项，避免与新方向冲突 |

---

## 三、风险清单与验证方式

| # | 风险 | 验证方式 | 兜底 |
| --- | --- | --- | --- |
| R1 | Tailwind preflight 打穿 9 个现有样式表 | 只导入 `theme.css` + `utilities.css`；跑 `npm run verify` | 出现问题就退回只导入 utilities |
| R2 | WebGL2 首帧前是纯 CSS 外观，可能闪烁 | 逐页截图对比首帧与稳定态 | 加 CSS 兜底底色，或用 `client:idle` 延后挂载 |
| R3 | `dom-snapshot` 看不到噪点层、渐变遮罩、clip-path、阴影 | 滚动到卡片区截图，看折射里的画面与实际是否对得上 | 文字光晕兜底；必要时导航下加一层实底 |
| R4 | 固定玻璃滚动时反复重拍，帧率可能掉 | `probe-scroll.mjs` 复测（当前基线 72fps、零长任务） | 掉到 60 以下就考虑给导航加 `live={false}` 或减少重拍 |
| R5 | UI SDK 是 beta.13（npm 最新 beta.24） | 锁定版本；`npm audit` | 出问题可退回路线 A |
| R6 | `GlassButtonGroup` 只有一个 tab 停 + 方向键 | 键盘走查：Tab 序列、方向键、Enter | 站点主导航用 roving tabindex 是可接受模式，但需确认 |
| R7 | 图片被 CORS 重新请求，首页已 13.7MB | `probe-res.mjs` 复测请求数与体积 | 同步做 P0-2（壁纸转 WebP/AVIF） |
| R8 | `transition:persist` 下岛屿不重渲染，`aria-current` 会失效 | 换页后检查当前页指示 | 沿用 `index.js:57` 的命令式同步 |
| R9 | 7 个中文标签在 390px 下可能放不下 | 移动端截图 | 移动端退化成「品牌 + 工具组」，完整导航进弹窗 |

**验证优先原则**：路线 B 在分支里做完 R2 / R3 / R4 / R6 / R9 五项实测，用同一套截图和帧率探针与现状并排对比。**不比现状好就不替换**——路线 A（只调参数，1 天）随时可回退。

---

## 四、实施顺序（确认后）

### 走推荐的路 C：齐顶磨砂栏

**阶段 1 · 导航（约 1.5 天，零依赖）**

1. `.atlas-nav` 改齐顶：去掉 `top: 16px` / `translateX(-50%)` / `border-radius: 999px` / `padding: 0 22px`，改 `inset: 0 0 auto 0` + `height: 64px` + 底边发丝线
2. 拆出 `.atlas-nav__inner`，`width: min(100% - 3rem, 84rem)`，与正文同宽
3. 底色 24% → 78%，`blur(.8px)` → `blur(18px) saturate(1.4)`；滚动态 56px / 86%
4. 中文标签 10px → 15px / 550；删掉双行标签里的英文 `small`
5. 当前页指示换成落到底边发丝线的 2px 品牌色下划线
6. 停用 `glass-buttons.js`（7 链接 + 3 工具的逐个玻璃），`navigation-glass.css` 收缩到只服务探索弹窗 / 身份胶囊 / 右下浮控
7. 改 6 处顶部占位：`atlas.css:29` `scroll-padding-top`、`global.css:181 / 1909 / 3060 / 3105`、`editorial.css:72`、移动端 `main { padding-top }`
8. 探索图标两条横线改成真正的菜单图标（现在读成 `=`）
9. 移动端 `.atlas-nav` 同步齐顶（`top: 0; width: 100%; height: 56px; border-radius: 0`）
10. `html[data-style='glass']` 分支的 `--nav-bg` 同步
11. 跑 `npm run verify`

**材质回收（可选，约 0.5 天）**：把现有 SVG 引擎（3 通道色散）重新指给探索弹窗和右下三个浮控——导航不用玻璃了，但站点仍留一处真折射。

**阶段 2 · 后台骨架（约 2 天）**

12. 顶栏重排 + 侧边栏分隔线与序号
13. 刊号与衬线标题
14. 仪表盘主次重排
15. `—` 趋势指示修正
16. 移动端按钮 `nowrap`

**阶段 3 · 后台页面（约 2~3 天）**

17. 编辑器设置分组
18. 登录页左侧填实
19. 卡片对比度统一

### 走备选的路 B：浮动胶囊 + kit

**阶段 0 · 依赖与验证（约 1 天）**

1. 装依赖、配 Tailwind（只 theme + utilities）、复制 6 个 kit 文件
2. 做一个最小导航岛，验证 R1（样式表没被打穿）、R2（首帧闪烁）、R6（键盘）
3. 跑 `npm run verify`

**阶段 1 · 导航（约 2 天）**

4. 完整导航结构：品牌 + 主导航组 + 工具组
5. 中文标签、当前页下划线、光晕兜底、双层阴影
6. 收窄 + 滚动态 + 探索图标 + 弹窗玻璃化
7. 删 `glass-buttons.js` / `glass-textures.js` / SVG 滤镜定义
8. `aria-current` 命令式同步
9. R3 / R4 / R9 实测并与现状对比 —— **这是 go / no-go 点**

**阶段 2、3** 与路 C 的阶段 2、3 相同。

**全程回归**：`npm run test:admin-ui`（后台视觉与交互）、`npm run verify`（lint + test + astro check + build）。

---

## 五、明确不改的东西

- 前台 `01 / WRITING` 刊号体系、衬线大标题、陶土单强调色
- 导航的 `transition:persist` 与 View Transitions 集成
- 现有的 reduced-motion / reduced-transparency 降级链（走路 B 时 kit 自带降级，但 CSS 兜底要保留）
- 探索弹窗的 01–07 编号网格（保留，只调材质和末项跨列）
- **现有 SVG 折射引擎（`#smutek-nav-refraction`，3 通道色散）不删**——走路 C 时它从导航退下来，改指探索弹窗、首页身份胶囊、右下三个浮控
- **后台的功能、路由、数据结构——只改视觉与布局，不动逻辑**
- 后台本轮**不引入 React**，继续用 Express 模板字符串 + CSS

---

## 六、实施后的追加调整（2026-12-09）

方案落地后按使用反馈补了几处，与上文数值不同时以本节为准：

- **高度加高**：静止 64px→**72px**，滚动收缩 56px→**64px**，≤767px 56px→**60px**（移动端 `main` 顶部留白 76px→84px）。头像同步 38px→40px。
- **导航人性化交互**（`src/scripts/site/index.js` + `progress.js`）：
  - 下滑收起、上滑回弹，顶部 160px 内常驻，6px 回差防抖；
  - 焦点进入导航、探索弹窗打开时强制展开，`prefers-reduced-motion` 下不做方向性收起；
  - 导航底边 2px 陶土色进度线：文章页读正文进度、其它页读整页滚动（原 `global.css` 的 `.reading-progress` 已并入导航，避免 3px 进度条从半透明导航顶边透出）；
  - 链接悬停/聚焦铺哑光下划线；≤1023px 收起标签后用当前页名补位；主题与探索按钮补 `title` 提示。

---

## 七、导航图标与滚动紧凑态（2026-12-10）

用户要求：为 7 个页面按钮加 [Lucide](https://lucide.dev) 图标；静止时图标与名称全显；把原来的「整条导航隐藏」改为滚动时缩减高度、平滑切换成仅图标。本节替换第六节中的方向性收起方案。

- **图标**：7 个导航项统一换成 Lucide v1.89.0 官方路径（house / archive / layers / bookmark / compass / heart / smile），内联进 `src/components/Icon.astro`，不新增运行时依赖。「关于作者」使用独立的 `smile-face`，避免影响随笔心情图标的 smile 家族。
- **结构**：`.atlas-nav__links a` = `.atlas-nav__icon`（SVG）+ `.atlas-nav__label`（文字）；`title` 改为「中文 · English」，`aria-label` 保留中文名。
- **滚动**：`data-hidden` 整条隐藏下线，改为 `data-compact`——向下滚过顶部 160px 后高度 72→56px，标签用 max-width / margin / opacity 平滑收起只剩图标，链接间距 24→30px；向上滚恢复图标+文字。`data-scrolled` 只负责底色变实。
- **换页自动展开**：紧凑态点击页面后，新页面的 `syncNav(force)` 清除 `data-compact`，图标与文字立即恢复；鼠标点击留下的焦点不再锁住状态，换页后仍可继续通过滚动收起、展开、再收起。
- **当前页指示**：紧凑态沿用原来的品牌色横线，缩短到 22px、上移到距下沿 8px，不再贴着页面边界；展开态仍为贴底 2px 下划线。
- **动效**：高度、链接间距与标签过渡统一为 300–340ms，使用轻微回弹的 `cubic-bezier(.3,1.18,.6,1)`；图标用 `cubic-bezier(.34,1.56,.64,1)` 做 1.06 倍微缩放，标签上移 4px 后淡出，回弹不过量。减少动效时全部取消过渡。
- **窄屏**：≤1023px 收掉文字标签、保留 7 个图标入口；≤767px 隐藏品牌文字、图标间距收到 2px，390px 下仍与头像、搜索、主题按钮同排且无横向溢出；≤380px 再收紧内边距与点击宽度。
- **精简**：前台只保留「暖白陶土」风格与原始配色，移除外观控制台、五种风格与「探索」按钮/弹窗；后台站点默认项只保留明暗主题，后台个人配色仍可独立选择。
- **回归**：`check-liquid-glass.mjs` 覆盖紧凑态、自动展开后再次收起、焦点豁免、减少动效、7 个窄屏图标入口；`check-palette-ui.mjs` 验证前台固定外观与旧偏好被忽略；`check-public-ui.mjs` 与 `check-ui-polish.mjs` 验证控制台和探索菜单已下线。
