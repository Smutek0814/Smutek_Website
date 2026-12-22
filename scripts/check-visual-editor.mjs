// 可视化编辑端到端验收：使用隔离后台沙箱 + 真实构建产物，
// 覆盖入口、字段保存、区块开关、项目/友链/网址记录面板与内容编辑跳转。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { startPreview } from './preview-admin.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('缺少 dist/，请先运行 npm run build 再执行 test:visual-editor');
  process.exit(1);
}
assert.match(
  fs.readFileSync(path.join(dist, 'index.html'), 'utf8'),
  /admin-assets\/editor\/editor\.js/,
  '构建产物未包含可视化编辑引导脚本',
);

const preview = startPreview({ port: 4431, quiet: true });
const output = path.resolve('.test-tmp/visual-editor');
fs.mkdirSync(output, { recursive: true });
// 用 junction 把真实构建产物挂成沙箱里的 current，后台静态服务即可提供前台页面。
fs.symlinkSync(dist, path.join(preview.sandbox, 'current'), process.platform === 'win32' ? 'junction' : 'dir');
// 项目卡片来自构建时的真实数据；给沙箱准备同 slug 的记录，才能验证「点卡片→打开原记录」。
const projectHtml = fs.readFileSync(path.join(dist, 'projects', 'index.html'), 'utf8');
const projectSlugs = [...projectHtml.matchAll(/data-smutek-item="projects:([^"]+)"/g)].map((match) => match[1]);
assert.ok(projectSlugs.length > 0, '构建产物没有项目条目');
fs.writeFileSync(
  path.join(preview.sandbox, 'data', 'projects.json'),
  JSON.stringify({
    projects: projectSlugs.map((slug, index) => ({
      id: `fixture-project-${index}`,
      slug,
      title: slug,
      subtitle: '',
      description: '可视化编辑验收项目',
      status: '已上线',
      tech: [],
      links: [],
      content: '',
      order: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })),
  }),
);
let browser;
try {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${preview.url}/admin/login`)).ok) break; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(`${preview.url}/admin/login`);
  await page.getByLabel('用户名', { exact: true }).fill('preview');
  await page.getByLabel('密码', { exact: true }).fill('visual-preview-only');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(`${preview.url}/admin`);

  // 会话接口与前台编辑入口
  const session = await page.request.get(`${preview.url}/api/manage/editor/session`);
  assert.equal(session.status(), 200);
  const sessionBody = await session.json();
  assert.equal(sessionBody.user, 'preview');
  assert.ok(sessionBody.csrfToken, '编辑器会话必须下发 CSRF token');

  await page.goto(`${preview.url}/?edit=1`);
  await page.locator('.smutek-toolbar').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-smutek-editing'), '');
  assert.ok((await page.locator('[data-smutek-edit]').count()) >= 20, '首页可编辑字段过少');
  assert.equal(await page.locator('[data-announce]').evaluate((el) => el.open), false, '编辑态不应弹出公告');

  // 字段保存：首屏简介
  await page.locator('[data-smutek-edit="hero.bio"]').click();
  const bioInput = page.locator('.smutek-panel__body input').first();
  await bioInput.waitFor();
  await bioInput.fill('可视化编辑保存的简介');
  // 拒绝放弃时保留原稿；保存尚未返回时快捷键和 Escape 不得重复提交或关闭面板。
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.locator('[data-action="settings"]').click();
  assert.equal(await bioInput.inputValue(), '可视化编辑保存的简介');
  let saves = 0;
  let resume;
  const pending = new Promise((resolve) => { resume = resolve; });
  await page.route('**/api/manage/profile', async (route) => {
    if (route.request().method() === 'POST') {
      saves++;
      await pending;
    }
    await route.continue();
  });
  await page.locator('.smutek-panel__foot').getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('.smutek-panel[inert]').waitFor();
  await page.keyboard.press('Control+s');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.smutek-panel').count(), 1);
  resume();
  await page.locator('.smutek-panel').waitFor({ state: 'detached' });
  assert.match(await page.locator('[data-smutek-edit="hero.bio"]').innerText(), /可视化编辑保存的简介/);
  const savedProfile = JSON.parse(fs.readFileSync(path.join(preview.sandbox, 'data/profile.json'), 'utf8'));
  assert.equal(savedProfile.hero.bio, '可视化编辑保存的简介');

  assert.equal(saves, 1);
  await page.unroute('**/api/manage/profile');

  // 只模拟发布响应，不触发真实构建。上次成功不能覆盖本次失败。
  let polls = 0;
  await page.route('**/api/build/status', (route) => {
    polls++;
    return route.fulfill({ json: { status: { status: 'success' } } });
  });
  await page.route('**/api/build', (route) => route.fulfill({ status: 500, json: { ok: false, message: '模拟失败' } }));
  await page.locator('[data-action="publish"]').click();
  await page.locator('.smutek-toolbar__status', { hasText: '发布未确认' }).waitFor();
  assert.equal(polls, 0);
  await page.unroute('**/api/build');
  await page.route('**/api/build', (route) => route.fulfill({ json: { ok: true, release: 'fixture' } }));
  await page.locator('[data-action="publish"]').click();
  await page.locator('.smutek-toolbar__status', { hasText: '已发布' }).waitFor();
  assert.equal(polls, 0);

  // 区块开关：关闭首页结语后再恢复
  const quoteSection = page.locator('[data-smutek-section="home-quote"]');
  await quoteSection.locator('.smutek-section-handle').click();
  const quoteToggle = page.locator('.smutek-panel__body input[type="checkbox"]').first();
  await quoteToggle.uncheck();
  await page.locator('.smutek-panel__foot').getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('.smutek-panel').waitFor({ state: 'detached' });
  assert.equal(await quoteSection.evaluate((el) => getComputedStyle(el).display), 'none');
  await quoteSection.locator('.smutek-section-handle').evaluate((el) => el.click());
  await page.locator('.smutek-panel__body input[type="checkbox"]').first().check();
  await page.locator('.smutek-panel__foot').getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('.smutek-panel').waitFor({ state: 'detached' });
  assert.notEqual(await quoteSection.evaluate((el) => getComputedStyle(el).display), 'none');

  // 内容条目：首页精选文章点开编辑面板并跳转后台编辑页
  const card = page.locator('[data-smutek-item^="posts:"]').first();
  if (await card.count()) {
    const popupPromise = context.waitForEvent('page');
    await card.click();
    const popup = await popupPromise;
    await popup.waitForLoadState();
    assert.match(popup.url(), /\/admin\/posts\/edit\?path=/);
    await popup.close();
  }

  // 项目记录：点击项目卡片打开记录表单
  await page.goto(`${preview.url}/projects/?edit=1`);
  await page.locator('.smutek-toolbar').waitFor();
  const projectCard = page.locator('[data-smutek-item^="projects:"]').first();
  await projectCard.waitFor();
  await projectCard.click();
  await page.locator('.smutek-panel').waitFor();
  assert.match(await page.locator('.smutek-panel__title').innerText(), /项目/);
  assert.equal(await page.locator('.smutek-panel__body input').first().inputValue(), projectSlugs[0]);
  await page.locator('.smutek-panel__close').click();

  // 网址记录：页面内联管理入口打开列表
  await page.goto(`${preview.url}/nav/?edit=1`);
  await page.locator('.smutek-toolbar').waitFor();
  await page.getByRole('button', { name: '管理网址', exact: true }).click();
  await page.locator('.smutek-panel').waitFor();
  assert.match(await page.locator('.smutek-panel__title').innerText(), /网址收藏管理/);
  assert.ok((await page.locator('.smutek-list__item').count()) >= 3, '网址列表应展示全部站点');
  await page.locator('.smutek-panel__close').click();

  // 友链记录与申请须知
  await page.goto(`${preview.url}/friends/?edit=1`);
  await page.locator('.smutek-toolbar').waitFor();
  await page.getByRole('button', { name: '管理友链', exact: true }).click();
  await page.locator('.smutek-panel').waitFor();
  assert.match(await page.locator('.smutek-panel__title').innerText(), /友链管理/);
  await page.locator('.smutek-panel__close').click();

  // 关于页富文本字段保存
  await page.goto(`${preview.url}/about/?edit=1`);
  await page.locator('.smutek-toolbar').waitFor();
  await page.locator('[data-smutek-edit="about.lead"]').click();
  const lead = page.locator('.smutek-panel__body textarea').first();
  await lead.waitFor();
  await lead.fill('关于页的可视化修改');
  await page.locator('.smutek-panel__foot').getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('.smutek-panel').waitFor({ state: 'detached' });
  assert.match(await page.locator('[data-smutek-edit="about.lead"]').innerHTML(), /关于页的可视化修改/);

  // 文章条目：归档页点卡片直接打开后台编辑页
  await page.goto(`${preview.url}/archive/?edit=1`);
  await page.locator('.smutek-toolbar').waitFor();
  const postPopupPromise = context.waitForEvent('page');
  await page.locator('[data-smutek-item^="posts:"]').first().click();
  const postPopup = await postPopupPromise;
  await postPopup.waitForLoadState();
  assert.match(postPopup.url(), /\/admin\/posts\/edit\?path=/);
  await postPopup.close();

  await page.screenshot({ path: path.join(output, 'editor-about.png'), fullPage: true });
  assert.deepEqual(errors, []);
  console.log('PASS 可视化编辑入口、字段保存、区块开关、项目/网址/友链记录与内容编辑跳转');
} finally {
  await browser?.close();
  await preview.stop();
}
