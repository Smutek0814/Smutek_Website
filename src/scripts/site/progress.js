// 阅读进度条（文章页顶部）与「回到顶部」按钮。
export function initProgress(signal) {
  const bar = document.querySelector('[data-reading-progress]');
  const article = document.querySelector('.article');
  const toTop = document.querySelector('[data-to-top]');
  let frame = 0;

  const update = () => {
    frame = 0;
    const scrollY = window.scrollY;

    // 进度线挂在导航底边：文章页按正文区间算（进正文前为 0），
    // 其他页退化成整页滚动进度，长期列表页也能看出还剩多少。
    if (bar) {
      const pageTotal = document.documentElement.scrollHeight - window.innerHeight;
      const start = article ? article.offsetTop : 0;
      const total = article ? article.offsetHeight - window.innerHeight : pageTotal;
      const progress = total > 0 ? (scrollY - start) / total : 0;
      bar.style.transform = `scaleX(${Math.min(1, Math.max(0, progress))})`;
    }

    if (toTop) {
      toTop.classList.toggle('is-visible', scrollY > 600);
    }
  };

  const onScroll = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };

  signal.addEventListener('abort', () => window.cancelAnimationFrame(frame), { once: true });
  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('resize', onScroll, { passive: true, signal });
  update();

  toTop?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, { signal });
}
