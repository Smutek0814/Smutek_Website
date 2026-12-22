// 可视化编辑引导（内联、必须早于正文脚本执行）。
// 只有显式带 ?edit=1 时才标记编辑态并按需加载后台编辑包；普通访客零请求。
(() => {
  try {
    if (new URLSearchParams(location.search).get('edit') !== '1') return;
    const root = document.documentElement;
    root.setAttribute('data-smutek-editing', '');
    // 编辑包由 Express 提供；开发态由 Astro 的 /admin-assets 代理转发。
    import('/admin-assets/editor/editor.js').catch(() => {
      root.removeAttribute('data-smutek-editing');
      console.warn('[smutek] 可视化编辑包加载失败，请确认后台服务正在运行。');
    });
  } catch {
    /* 引导失败不影响正常浏览 */
  }
})();
