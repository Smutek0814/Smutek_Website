import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { setTimeout as delay } from 'node:timers/promises';
import { startPreview } from './preview-admin.mjs';

const preview = startPreview({ port: 4434, quiet: true, workspace: true });
let browser;
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await fetch(preview.url + '/admin/login').then((response) => response.ok).catch(() => false)) break;
    await delay(100);
  }
  const anonymous = await fetch(preview.url + '/admin/edit/posts/内容-1/', { redirect: 'manual' });
  assert.equal(anonymous.headers.get('location'), '/admin/login');

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(preview.url + '/admin/login');
  await page.getByLabel('用户名', { exact: true }).fill('preview');
  await page.getByLabel('密码', { exact: true }).fill('visual-preview-only');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL('**/admin/edit/');
  await page.locator('.smutek-toolbar').waitFor();
  assert.equal((await page.request.get(preview.url + '/admin/edit/')).headers()['cache-control'], 'private, no-store');
  const mode = page.locator('.smutek-toolbar__status');
  await page.getByRole('button', { name: '浏览', exact: true }).click();
  assert.equal(await mode.textContent(), '浏览模式');
  await page.getByRole('link', { name: '搜索', exact: true }).click();
  await page.waitForURL('**/admin/edit/search/');
  await page.locator('.smutek-toolbar').waitFor();
  assert.equal(await mode.textContent(), '浏览模式');
  await page.keyboard.press('Control+k');
  assert.equal(await page.locator('#search-input').evaluate((input) => input === document.activeElement), true);
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  assert.equal(await mode.textContent(), '编辑模式');

  await page.goto(preview.url + '/admin/edit/');
  await page.locator('.smutek-toolbar').waitFor();
  const heading = page.locator('[data-typewriter]');
  const first = await heading.textContent();
  await heading.click();
  const heroEditor = page.locator('.workspace-contextual');
  await heroEditor.waitFor();
  await heroEditor.getByLabel('当前轮换文字').fill('首屏本地预览');
  assert.equal(await heading.textContent(), '首屏本地预览');
  page.once('dialog', (dialog) => dialog.accept());
  await heroEditor.getByRole('button', { name: '取消', exact: true }).click();
  assert.equal(await heading.textContent(), first);

  const management = page.getByRole('navigation', { name: '后台管理' });
  const mainNavigation = page.getByRole('navigation', { name: '主导航' });
  const [pageLinks, managementLinks, search, theme] = await Promise.all([
    mainNavigation.boundingBox(), management.boundingBox(), page.getByRole('link', { name: '搜索', exact: true }).boundingBox(),
    page.locator('[data-theme-toggle]').boundingBox(),
  ]);
  assert.equal(managementLinks.y, pageLinks.y);
  assert.ok(pageLinks.x + pageLinks.width <= managementLinks.x);
  assert.ok(managementLinks.x + managementLinks.width <= search.x);
  assert.ok(theme.x + theme.width <= 1440);
  assert.equal(await management.getByRole('link').count(), 9);
  await management.getByRole('link', { name: '仪表盘', exact: true }).click();
  await page.waitForURL('**/manage/dashboard/');
  await page.getByRole('region', { name: '仪表盘' }).waitFor();
  await page.locator('#dash-trend svg').first().waitFor();
  await page.locator('#dash-server-gauges').waitFor();
  await page.locator('#dash-interval').waitFor({ state: 'attached' });
  await management.getByRole('link', { name: '站点设置', exact: true }).click();
  await page.waitForURL('**/manage/settings/');
  await page.getByRole('region', { name: '页面内容' }).waitFor();
  await page.getByRole('button', { name: '首页', exact: true }).click();
  await page.locator('#p-hero-background-url').waitFor();
  await page.getByRole('button', { name: '全站设置', exact: true }).click();
  await page.getByLabel('从媒体库选择头像').waitFor({ state: 'attached' });
  const avatar = page.locator('[data-presentation-key="avatar"]');
  const avatarField = page.locator('.management-media-field').filter({ has: avatar });
  const fileChooser = page.waitForEvent('filechooser');
  await avatarField.getByRole('button', { name: '上传图片' }).click();
  await (await fileChooser).setFiles({
    name: 'workspace-avatar.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=', 'base64'),
  });
  await page.waitForFunction(() => document.querySelector('[data-presentation-key="avatar"]').value.includes('workspace-avatar'));
  await page.reload();
  const releaseLink = management.getByRole('link', { name: '构建发布', exact: true });
  await releaseLink.click();
  await page.waitForURL('**/manage/release/');
  assert.equal(await releaseLink.getAttribute('aria-current'), 'page');
  const release = page.getByRole('region', { name: '构建发布' });
  await release.waitFor();
  const rejectBuild = async (route) => {
    const target = route.request().headers()['x-target'];
    if (!target || decodeURIComponent(Buffer.from(target, 'base64').toString()) !== '/api/build') return route.continue();
    assert.equal(route.request().postDataJSON().label, '工作区测试版本');
    await route.fulfill({ status: 500, json: { ok: false, error: '模拟本次构建失败' } });
  };
  await page.route('**/api/_', rejectBuild);
  await release.getByLabel('版本名称（可选）').fill('工作区测试版本');
  await release.getByRole('button', { name: '构建并发布' }).click();
  await release.getByText('模拟本次构建失败').waitFor();
  await page.unroute('**/api/_', rejectBuild);

  const legacy = await page.request.get(preview.url + '/admin/build', { maxRedirects: 0 });
  assert.equal(legacy.headers().location, '/admin/edit/manage/release/');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '文章归档' }).click();
  await page.waitForURL('**/admin/edit/archive/');
  assert.equal(await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '文章归档' }).getAttribute('aria-current'), 'page');
  await page.locator('.smutek-toolbar').waitFor();
  await page.goto(preview.url + '/admin/edit/manage/posts/');
  await page.getByRole('link', { name: '新建文章' }).click();
  await page.waitForURL('**/manage/posts/new/');
  await page.getByRole('region', { name: '新建文章' }).waitFor();
  await page.goto(preview.url + '/admin/edit/archive/');
  await page.locator('[data-smutek-add="posts"]').click();
  await page.waitForURL('**/admin/edit/write/posts/');
  await page.getByLabel('标题', { exact: true }).fill('待发布的测试文章');
  await page.getByLabel('路径（留空自动生成）').fill('workspace-draft');
  await page.getByLabel('正文（Markdown）').fill('## 测试章节\n\n这是尚未发布的内容。');
  const documentEditor = page.getByRole('region', { name: '文档编辑器' });
  const text = documentEditor.getByLabel('正文（Markdown）');
  await text.evaluate((input) => input.setSelectionRange(input.value.length, input.value.length));
  await documentEditor.getByRole('button', { name: '粗体', exact: true }).click();
  assert.match(await text.inputValue(), /\*\*粗体文字\*\*/);
  await documentEditor.getByRole('button', { name: '预览正文' }).click();
  await documentEditor.locator('iframe').waitFor();
  await documentEditor.getByRole('button', { name: '返回写作' }).click();
  assert.match(await page.getByLabel('正文（Markdown）').inputValue(), /尚未发布/);
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname.startsWith('/api/save/'), { timeout: 8000 }).catch(async (error) => {
    throw new Error(await page.locator('.smutek-panel__error').allTextContents() + ' ' + errors.join(' '), { cause: error });
  });
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const saveResult = await saved;
  assert.equal(saveResult.status(), 200);
  await page.waitForURL('**/posts/workspace-draft/');
  await page.getByRole('heading', { name: '待发布的测试文章', exact: true }).waitFor();
  await page.locator('h2[id="测试章节"]').waitFor();
  await page.reload();
  await page.locator('h2[id="测试章节"]').waitFor();
  assert.equal((await fetch(preview.url + '/posts/workspace-draft/')).status, 404);
  const entryUrl = preview.url + '/api/entry/posts?path=workspace-draft';
  const { entry } = await (await page.request.get(entryUrl)).json();
  const { csrfToken } = await (await page.request.get(preview.url + '/api/manage/editor/session')).json();
  const save = (body) => page.request.post(preview.url + '/api/save/posts', {
    headers: { 'x-csrf-token': csrfToken },
    data: { id: entry.id, originalId: entry.id, revision: entry.revision, fields: entry.data, body },
  });
  assert.equal((await save('另一个标签首先保存')).status(), 200);
  assert.equal((await save('过期表单不能覆盖')).status(), 409);
  await page.goto(preview.url + '/admin/edit/projects/preview/?compose=projects');
  const projectEditor = page.getByRole('region', { name: '文档编辑器' });
  await projectEditor.waitFor();
  assert.equal(await projectEditor.getByLabel('正文（Markdown）').inputValue(), '项目介绍');
  await page.goto(preview.url + '/admin/edit/write/notes/');
  await page.getByRole('region', { name: '文档编辑器' }).waitFor();
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto(preview.url + '/admin/edit/manage/announcements/');
  await page.getByRole('region', { name: '公告', exact: true }).waitFor();
  await page.getByRole('button', { name: '新建公告' }).click();
  await page.locator('#an-title').fill('工作区回归公告');
  await page.locator('#an-content').fill('检查公告创建、状态与时间字段。');
  await page.getByLabel('公告生效时间').click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '保存公告' }).click();
  await page.locator('tbody tr').filter({ hasText: '工作区回归公告' }).waitFor();
  const managementMenu = page.getByRole('button', { name: '后台管理' });
  const mobileTheme = await page.locator('[data-theme-toggle]').boundingBox();
  assert.ok(mobileTheme.x + mobileTheme.width <= 390);
  await managementMenu.focus();
  await managementMenu.press('Enter');
  await management.getByRole('link', { name: '仪表盘' }).waitFor();
  assert.equal(await management.getByRole('link').count(), 9);
  await page.keyboard.press('Escape');
  await management.getByRole('link', { name: '仪表盘' }).waitFor({ state: 'hidden' });
  await managementMenu.click();
  await management.getByRole('link', { name: '评论', exact: true }).click();
  await page.waitForURL('**/manage/comments/');
  await page.getByLabel('搜索评论').fill('不存在的评论');
  await page.getByLabel('搜索评论').press('Enter');
  await page.waitForURL('**/manage/comments/?*');
  await page.getByText('暂无评论。').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('.smutek-toolbar').waitFor();
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await page.waitForURL('**/admin/login');
  assert.deepEqual(errors, []);
  const unknown = await fetch(preview.url + '/admin/edit/nonexistent/', { redirect: 'manual' });
  assert.equal(unknown.headers.get('location'), '/admin/login');
  console.log('PASS 工作区及完整管理页面回归：图表、站点分区、公告写入、评论筛选、发布失败、草稿与窄屏');
} finally {
  await browser?.close();
  await preview.stop();
}
