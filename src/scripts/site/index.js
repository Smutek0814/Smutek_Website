// 站点外壳脚本装配：主题切换、显现动画、复制代码、灯箱、阅读进度、目录高亮、
// 访问打点、快捷键与 service worker 清理。
//
// 生命周期：打包成单个可缓存模块（不再随每页 HTML 下发），只执行一次；
// 每次 ClientRouter 换页在 astro:after-swap（新帧捕获前）用新的
// AbortController 重新绑定页面元素级监听，与原内联 data-astro-rerun 脚本
// 的时机等价。主题初始化等必须阻塞首帧的极小片段仍在 <head> 内联。
import { initMotion } from './motion.js';
import { initProgressiveBlur } from './progressive-blur.js';
import { initProjects } from './projects.js';
import { initWallpapers } from './wallpapers.js';
import { initImgFade } from './img-fade.js';
import { initThemeToggle } from './theme-toggle.js';
import { initCopyCode } from './copy-code.js';
import { initHeadingAnchors } from './anchors.js';
import { initLightbox } from './lightbox.js';
import { initProgress } from './progress.js';
import { initToc } from './toc.js';
import { initShortcuts } from './shortcuts.js';
import { initSwCleanup } from './sw-cleanup.js';
import { trackView } from './tracking.js';

let controller = null;
let activeDocument;
let navigationNode;
let navigationController;

// 可视化编辑态：整页加载时由内联引导写入。编辑态下跳过平滑滚动、GSAP 入场、
// 横轨 pin 与访问打点，避免动效改写点击目标或污染统计。
const isEditing = () => document.documentElement.hasAttribute('data-smutek-editing');

// 齐顶磨砂栏的滚动态：滚过 8px 底色变实（data-scrolled）；向下滚动时不再整条隐藏，
// 而是收成仅图标矮栏（data-compact，72px → 56px），向上滚恢复图标+文字。
// 14px 回差减少平滑滚动尾段的来回抖动；换页后自动恢复完整态，只有当前页面内的滚动才收起。
// 鼠标点击图标产生的焦点不触发展开，键盘/程序化焦点才恢复完整态；焦点不会阻断后续收起。
// 导航跨路由持久化，监听只在导航节点变化时绑一次；换页后由 initPage 重置方向基准。
const NAV_PIN_RANGE = 160;
const NAV_DELTA = 14;
let navFrame = 0;
let navLastY = 0;

const syncNav = (nav, { force = false } = {}) => {
  const y = window.scrollY;
  nav.toggleAttribute('data-scrolled', y > 8);
  if ((isEditing() && !location.pathname.startsWith('/admin/edit/')) || nav.hasAttribute('data-menu-open')) {
    // 编辑态始终保留图标与文字，方便按位置找到入口。
    nav.removeAttribute('data-compact');
    return;
  }
  if (force) {
    // 换页后回到完整态：图标栏只在当前页面的滚动过程中生效。
    nav.removeAttribute('data-compact');
    navLastY = y;
    return;
  }
  const delta = y - navLastY;
  if (Math.abs(delta) < NAV_DELTA) return;
  if (delta < 0) nav.removeAttribute('data-compact');
  else if (y > NAV_PIN_RANGE) nav.setAttribute('data-compact', '');
  navLastY = y;
};

const initNavScroll = (nav, signal) => {
  syncNav(nav, { force: true });
  const schedule = () => {
    if (navFrame) return;
    navFrame = requestAnimationFrame(() => { navFrame = 0; syncNav(nav); });
  };
  window.addEventListener('scroll', schedule, { passive: true, signal });
  // 鼠标点击导航项也会产生焦点，只有键盘或程序化焦点才恢复完整态；
  // 否则紧凑态下点图标换页会先弹回完整尺寸，再随新页面收起，看起来很卡。
  let navPointerDownAt = 0;
  nav.addEventListener('pointerdown', () => { navPointerDownAt = performance.now(); }, { signal });
  nav.addEventListener('focusin', () => {
    if (performance.now() - navPointerDownAt > 350) nav.removeAttribute('data-compact');
  }, { signal });
  nav.addEventListener('keydown', () => nav.removeAttribute('data-compact'), { signal });
  // 公告等原生弹窗打开时也钉住完整态，避免弹窗背后的导航处于无标签状态。
  window.addEventListener('smutek:modal', (event) => {
    const open = Boolean(event.detail);
    nav.toggleAttribute('data-menu-open', open);
    if (open) nav.removeAttribute('data-compact');
  }, { signal });
  signal.addEventListener('abort', () => { cancelAnimationFrame(navFrame); navFrame = 0; }, { once: true });
};

const initPage = () => {
  // after-swap 在新页面快照前准备动效，避免 page-load 才把已出现的标题
  // 再次隐藏。page-load 仍负责首次直达；同一个 body 只初始化一次。
  if (activeDocument === document.body) return;
  activeDocument = document.body;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;

  initThemeToggle(signal);
  initCopyCode(signal);
  initHeadingAnchors(signal);
  initLightbox(signal);
  initProgress(signal);
  initToc(signal);
  // 编辑态保持首屏背景与项目卡片的服务端快照：壁纸轮播会替换可编辑节点，
  // 项目目录的数据刷新会重绘卡片并丢掉 data-smutek-item 标注。
  if (!isEditing()) initWallpapers(signal);
  const nav = document.querySelector('[data-site-header]');
  if (nav !== navigationNode) {
    navigationController?.abort();
    navigationController = new AbortController();
    navigationNode = nav;
    if (nav) initNavScroll(nav, navigationController.signal);
  }
  // 换页后恢复完整态并重置方向基准。
  if (nav) syncNav(nav, { force: true });
  nav?.querySelectorAll('.atlas-nav__links a').forEach((link) => {
    const href = link.getAttribute('href');
    const active = href === '/' || href === '/admin/edit/' ? location.pathname === href : location.pathname.startsWith(href);
    if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  // 编辑态不启动 Lenis / GSAP：元素保持静态位置，点击目标才稳定。
  if (!isEditing()) initMotion(signal);
  initProgressiveBlur(signal);
  if (!isEditing()) initProjects(signal);
  initImgFade(signal);
  if (!isEditing()) trackView();
};

// 首次加载立即初始化；文档级行为只绑定一次。
// Astro emits page-load after deferred modules on both first entry and every swap.
initShortcuts();
initSwCleanup();

document.addEventListener('astro:before-swap', () => controller?.abort());
document.addEventListener('astro:after-swap', initPage);
document.addEventListener('astro:page-load', initPage);
if (location.pathname.startsWith('/admin/edit/')) initPage();
