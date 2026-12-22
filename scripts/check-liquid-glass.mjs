// 导航磨砂栏回归（原「液态玻璃」脚本）：路 C 定案后导航是整条贴顶磨砂栏，
// 不再做浮动胶囊与逐按钮折射，所以这里改为断言新的材质与几何契约：
// 贴顶满宽、内层与正文同宽、滚动收紧 72→56、纯中文标签、当前页下划线、
// 窄屏保留 7 个图标入口，以及液态玻璃确实已完全下线。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';

const port = 4343, base = `http://127.0.0.1:${port}`;
await new Promise((resolve, reject) => {
  const probe = net.createServer(); probe.once('error', reject);
  probe.listen(port, '127.0.0.1', () => probe.close(resolve));
});
const server = spawn(process.execPath, ['node_modules/astro/bin/astro.mjs', 'dev', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock'], {
  stdio: 'ignore', windowsHide: true, env: { ...process.env, ASTRO_DEV_BACKGROUND: '1' },
});
const out = path.resolve('docs/assets/spring-ui');
let browser;
const errors = [];
try {
  fs.mkdirSync(out, { recursive: true });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    if (i === 99) throw Error('导航回归预览未启动');
    await delay(150);
  }
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await context.addInitScript(() => sessionStorage.setItem('blog-api-down-at', String(Date.now())));
  await context.route('**/api/**', (route) => route.fulfill({ status: 503, body: 'Isolated UI test' }));
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/archive/`);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);

  // 材质：贴顶满宽、无圆角、只有底边一条发丝线，底色来自 --bg 的 color-mix。
  const nav = page.locator('.atlas-nav');
  const box = await nav.boundingBox();
  assert.equal(Math.round(box.y), 0, '导航必须贴住视口顶部，不再留 16px 浮动缝');
  assert.equal(Math.round(box.x), 0, '导航必须满宽，不能是居中胶囊');
  assert.equal(Math.round(box.width), 1440);
  assert.equal(Math.round(box.height), 72, '静止态导航高度 72px');
  const material = await nav.evaluate((el) => { const s = getComputedStyle(el); return { radius: s.borderTopLeftRadius, border: s.borderBottomWidth + ' ' + s.borderBottomStyle, filter: s.backdropFilter || s.webkitBackdropFilter, background: s.backgroundColor }; });
  // Chrome 把 color-mix 序列化成 color(srgb r g b / a) 或 rgba()，两种都要认。
  const alphaOf = (value) => {
    const modern = value.match(/\/\s*([\d.]+)\s*\)/);
    const legacy = value.match(/rgba\([^)]*,\s*([\d.]+)\s*\)/);
    return modern ? Number(modern[1]) : legacy ? Number(legacy[1]) : 1;
  };
  const idleAlpha = alphaOf(material.background);
  assert.equal(material.radius, '0px', '齐顶栏不应有圆角');
  assert.equal(material.border, '1px solid', '只用底边发丝线，竖直角由内容对齐承担');
  assert.match(material.filter, /blur\(18px\)/, '背景需要 blur(18px) 的磨砂，而不是纯色');
  assert.ok(idleAlpha > 0 && idleAlpha < 0.9, `静止态底色应是偏透的 78%（当前 ${material.background}）`);
  console.log('✓ 导航贴顶满宽、无圆角、单条底边发丝线与磨砂底');

  // 内层与正文同宽：第 1.0 节的核心修正是把 89rem 的错位收回 84rem。
  const inner = await page.locator('.atlas-nav__inner').boundingBox();
  const mainBox = await page.locator('main').boundingBox();
  assert.equal(Math.round(inner.x), Math.round(mainBox.x), '导航内层左缘必须与正文左缘对齐');
  assert.equal(Math.round(inner.width), Math.round(mainBox.width), '导航内层宽度必须与正文同宽（84rem）');
  console.log('✓ 导航内层与正文同宽对齐');

  // 链接：Lucide 图标 + 纯中文标签，英文退到 title，当前页贴底 2px 下划线。
  const links = page.locator('.atlas-nav__links a');
  assert.equal(await links.count(), 7, '主导航 7 项');
  const linkText = await links.allInnerTexts();
  assert.ok(linkText.every((text) => !/[A-Za-z]/.test(text)), '导航标签只保留中文，不再小字标英文');
  assert.ok(linkText.every((text) => text.trim().length > 0));
  const icons = page.locator('.atlas-nav__links a svg.atlas-nav__icon');
  assert.equal(await icons.count(), 7, '7 个页面按钮都要有图标');
  const iconWidths = await icons.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().width)));
  assert.ok(iconWidths.every((width) => width >= 16), `图标应可见（实测宽度 ${iconWidths.join('/')}）`);
  const titles = await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('title')));
  assert.deepEqual(titles, ['首页 · Home', '文章归档 · Writing', '项目实验 · Projects', '日常碎片 · Notes', '网址收藏 · Bookmarks', '友情链接 · Friends', '关于作者 · About'], 'title 用「中文 · 英文」');
  const active = page.locator('.atlas-nav__links a[aria-current="page"]');
  assert.equal(await active.count(), 1, '同一时刻只有一个当前页');
  assert.equal(await active.getAttribute('href'), '/archive/');
  const underline = await active.evaluate((el) => { const s = getComputedStyle(el, '::after'); return { height: s.height, left: s.left, right: s.right, bottom: s.bottom, background: s.backgroundColor, animation: s.animationName }; });
  assert.equal(underline.height, '2px', '当前页下划线 2px');
  assert.equal(underline.bottom, '0px', '下划线必须贴住导航底边，收缩高度时也不掉出去');
  assert.equal(underline.animation, 'nav-underline');
  console.log('✓ 纯中文标签 + 英文进 title + 当前页贴底下划线');

  // 液态玻璃必须完全下线：没有 data-liquid-ready、没有背景玻璃层、没有逐按钮玻璃面。
  assert.equal(await nav.getAttribute('data-liquid-ready'), null, '不再初始化液态玻璃材质');
  assert.equal(await page.locator('.atlas-nav__glass, .atlas-nav__light').count(), 0, '导航内的玻璃背景层应已删除');
  assert.equal(await page.locator('.nav-button__glass, .nav-button__light').count(), 0, '不再给 7 个链接 + 3 个工具按钮注入玻璃面');
  assert.equal(await page.locator('#smutek-nav-refraction').count(), 1, '折射滤镜定义保留，供后续材质回收');
  console.log('✓ 液态玻璃已下线，折射滤镜定义按方案保留');

  // 滚动紧凑态：向下滚动进入 data-compact，高度 72→56，标签平滑收起、只留图标，底色变实。
  const labelState = () => page.evaluate(() => {
    const label = document.querySelector('.atlas-nav__label');
    const style = getComputedStyle(label);
    return { opacity: Number(style.opacity), maxWidth: style.maxWidth };
  });
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 56);
  assert.equal(await nav.getAttribute('data-compact'), '', '向下滚动应进入紧凑态');
  assert.equal(await nav.getAttribute('data-scrolled'), '');
  assert.equal((await labelState()).opacity, 0, '紧凑态文字标签应隐藏');
  const scrolledAlpha = alphaOf(await nav.evaluate((el) => getComputedStyle(el).backgroundColor));
  assert.ok(scrolledAlpha > idleAlpha, `滚动后底色应更实（${idleAlpha} → ${scrolledAlpha}）`);
  await page.screenshot({ path: path.join(out, 'nav-compact.png') });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 72);
  assert.equal(await nav.getAttribute('data-compact'), null, '回到顶部后必须退出紧凑态');
  assert.equal(await nav.getAttribute('data-scrolled'), null, '回到顶部后底色恢复偏透');
  assert.equal((await labelState()).opacity, 1, '回顶后文字标签应恢复');
  console.log('✓ 向下滚动 72px→56px 收成仅图标，回顶恢复图标+文字');

  // 方向性：向下滚动收成紧凑态，向上滚动恢复完整态，顶部 160px 内常驻完整态。
  const navState = () => nav.evaluate((el) => ({
    compact: el.hasAttribute('data-compact'),
    height: Math.round(el.getBoundingClientRect().height),
    top: Math.round(el.getBoundingClientRect().top),
  }));
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 56);
  assert.deepEqual(await navState(), { compact: true, height: 56, top: 0 }, '向下滚动只缩短高度，整条导航仍钉在顶部');
  await page.evaluate(() => window.scrollTo(0, 700));
  await page.waitForFunction(() => !document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 72);
  assert.equal((await navState()).height, 72, '向上滚动恢复 72px 完整态');
  await page.evaluate(() => window.scrollTo(0, 120));
  await page.waitForFunction(() => !document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  console.log('✓ 向下收缩 / 向上恢复 / 顶部常驻');

  // 紧凑态细节：间距拉大、当前页横线缩短并上移；点击图标换页后自动回到完整态，
  // 且换页后滚动方向切换仍然有效（此前点击残留的焦点会锁死状态，无法再收起）。
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.atlas-nav__links')).gap === '30px');
  const compactGap = await page.locator('.atlas-nav__links').evaluate((el) => getComputedStyle(el).gap);
  assert.equal(compactGap, '30px', '紧凑态图标间距应加大到 30px');
  const mark = await page.locator('.atlas-nav__links a[aria-current="page"]').evaluate((el) => {
    const style = getComputedStyle(el, '::after');
    return { radius: style.borderTopLeftRadius, width: style.width, height: style.height, bottom: style.bottom };
  });
  assert.equal(mark.width, '22px', '紧凑态当前页横线缩短到 22px');
  assert.equal(mark.height, '2px', '紧凑态当前页横线保持 2px');
  assert.equal(mark.bottom, '8px', '紧凑态横线上移 8px，不再贴着页面下沿');
  assert.notEqual(mark.radius, '50%', '紧凑态回到横线，不再用圆形底衬');
  await page.locator('.atlas-nav__links a[href="/projects/"]').click();
  await page.waitForURL(`${base}/projects/`);
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 72);
  assert.equal(await page.locator('.atlas-nav').getAttribute('data-compact'), null, '点击图标换页后应自动退出紧凑态');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.atlas-nav__label')).opacity === '1');
  assert.equal(await page.locator('.atlas-nav__label').first().evaluate((el) => getComputedStyle(el).opacity), '1', '换页后图标与文字全部恢复');
  // 回归：换页回到完整态后再次滚动，仍需能收起、展开、再收起。
  // 项目页内容较短，滚不到收起阈值，这里换到长页「文章归档」验证。
  await page.locator('.atlas-nav__links a[href="/archive/"]').click();
  await page.waitForURL(`${base}/archive/`);
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 72);
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await page.evaluate(() => window.scrollTo(0, 1000));
  await page.waitForTimeout(120);
  assert.equal(await page.locator('.atlas-nav').getAttribute('data-compact'), '', '换页后继续下滚仍保持紧凑');
  await page.evaluate(() => window.scrollTo(0, 700));
  await page.waitForFunction(() => !document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 72);
  assert.equal((await navState()).height, 72, '换页后向上滚仍能恢复完整态');
  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 56);
  console.log('✓ 紧凑态间距 30px、横线上移至 8px、换页自动展开且可再次收起');

  // 键盘焦点进入导航时恢复完整态，不让焦点停在无标签的图标上。
  await page.evaluate(() => window.scrollTo(0, 1000));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await page.evaluate(() => document.querySelector('.atlas-nav__links a')?.focus());
  await page.waitForFunction(() => !document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.atlas-nav__label')).opacity === '1');
  assert.equal(await page.locator('.atlas-nav__label').first().evaluate((el) => getComputedStyle(el).opacity), '1', '焦点进入导航时标签必须可见');
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());

  // 减少动态效果时仍保留紧凑态（不隐藏整条导航），但所有过渡立即完成。
  // 新开一页在 reduce 下直接加载，避免中途切换导致固定横轨退出、滚动距离变化。
  const reducedPage = await context.newPage();
  reducedPage.on('pageerror', (error) => errors.push(error.message));
  await reducedPage.emulateMedia({ reducedMotion: 'reduce' });
  await reducedPage.goto(base);
  await reducedPage.waitForLoadState('networkidle');
  await reducedPage.evaluate(() => window.scrollTo(0, 900));
  await reducedPage.waitForFunction(() => document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await reducedPage.evaluate(() => window.scrollTo(0, 400));
  await reducedPage.waitForFunction(() => !document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  await reducedPage.evaluate(() => window.scrollTo(0, 900));
  await reducedPage.waitForFunction(() => document.querySelector('.atlas-nav').hasAttribute('data-compact'));
  const noMotion = await reducedPage.locator('.atlas-nav').evaluate((el) => ({
    nav: getComputedStyle(el).transitionDuration,
    label: getComputedStyle(el.querySelector('.atlas-nav__label')).transitionDuration,
  }));
  assert.ok(noMotion.nav.split(',').every((value) => value.trim() === '0s'), '减少动效时导航不做高度过渡');
  assert.ok(noMotion.label.split(',').every((value) => value.trim() === '0s'), '减少动效时标签不做收起过渡');
  await reducedPage.close();
  console.log('✓ 焦点豁免 + 减少动效下无过渡切换');

  // 底边进度线：挂在导航内部（随导航一起收起），压在底边发丝线上。
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => document.querySelector('.atlas-nav').getBoundingClientRect().height === 72);
  const edge = await page.evaluate(() => {
    const bar = document.querySelector('[data-reading-progress]');
    const nav = document.querySelector('.atlas-nav');
    return { parent: bar.parentElement.className, gap: Math.round(bar.getBoundingClientRect().bottom - nav.getBoundingClientRect().bottom) };
  });
  assert.equal(edge.parent, 'atlas-nav', '进度线应是导航的子元素');
  assert.ok(Math.abs(edge.gap - 1) <= 1, `进度线要贴住导航下沿（实测差 ${edge.gap}px）`);
  await page.evaluate(() => window.scrollTo(0, Math.round(document.documentElement.scrollHeight * 0.4)));
  await page.waitForTimeout(250);
  const scale = await page.evaluate(() => new DOMMatrixReadOnly(getComputedStyle(document.querySelector('[data-reading-progress]')).transform).a);
  assert.ok(scale > 0.05 && scale < 0.95, `进度线应随滚动增长（实测 scaleX=${scale}）`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  console.log('✓ 底边进度线贴下沿、随滚动增长');

  // 探索入口已移除：工具栏只剩搜索与明暗主题，7 个页面入口直接留在导航里。
  assert.equal(await page.locator('[data-menu-toggle], #site-menu, .atlas-menu').count(), 0, '探索按钮与弹窗应已删除');
  assert.equal(await page.locator('.atlas-nav__tools > *').count(), 2, '工具栏只保留搜索和主题切换');

  // 宽屏与窄屏都不允许横向溢出；≤1023px 收掉文字标签、保留 7 个图标入口。
  for (const width of [1200, 1100, 1024, 900, 767, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(200);
    const narrow = await page.locator('.atlas-nav').boundingBox();
    assert.equal(Math.round(narrow.x), 0, `${width}px 导航必须贴左`);
    assert.equal(Math.round(narrow.width), width, `${width}px 导航必须满宽`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    assert.equal(overflow, false, `${width}px 不应出现横向溢出`);
    assert.equal(await page.locator('.atlas-nav__links').isVisible(), true, `${width}px 仍应显示 7 个图标入口`);
    const labelsShown = await page.locator('.atlas-nav__label').first().evaluate((el) => getComputedStyle(el).display !== 'none');
    if (width <= 1023) assert.equal(labelsShown, false, `${width}px 应只显示图标`);
    else assert.equal(labelsShown, true, `${width}px 应显示图标与文字`);
    const toolsBox = await page.locator('.atlas-nav__tools').boundingBox();
    assert.ok(toolsBox.x + toolsBox.width <= width + 1, `${width}px 工具栏不能被视口裁切`);
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(out, 'nav-bar-mobile.png') });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(out, 'nav-bar.png') });
  console.log('✓ 探索入口已移除，窄屏保留 7 个图标入口且无横向溢出');

  assert.deepEqual(errors, []);
  console.log('✓ 导航磨砂栏全量回归通过');
} finally {
  await browser?.close();
  server.kill();
}
