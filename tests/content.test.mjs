import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createFixture } from './helpers/fixture.mjs';

test('保存提交失败时原文不变，改路径的源文件仍可读，临时文件被清理', async (t) => {
  const fixture = createFixture(t);
  const content = await fixture.importModule('content.mjs');
  content.saveEntry('posts', '原文', { title: '原文' }, '必须保留的正文');
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (String(to).endsWith('.md')) throw new Error('模拟提交失败');
    return rename(from, to);
  });
  assert.throws(() => content.saveEntry('posts', '原文', { title: '改写' }, '新正文', '原文'), /模拟提交失败/);
  assert.throws(() => content.saveEntry('posts', '新路径', { title: '改名' }, '新正文', '原文'), /模拟提交失败/);
  assert.equal(content.getEntry('posts', '原文').body.trim(), '必须保留的正文');
  assert.equal(content.getEntry('posts', '新路径'), null);
  assert.deepEqual(fs.readdirSync(path.join(fixture.root, 'src', 'content', 'posts')), ['原文.md']);
});

test('中文路径保存、编辑时保留未暴露的 frontmatter 字段', async (t) => {
  const fixture = createFixture(t);
  const content = await fixture.importModule('content.mjs');
  const saved = content.saveEntry('posts', '技术/中文标题', { title: '中文标题', date: '2026-10-11', draft: true }, '# 初稿');
  fs.writeFileSync(saved.filePath, saved.raw.replace('title:', 'custom_field: preserved\ntitle:'));
  const edited = content.saveEntry('posts', saved.id, { title: '更新标题', draft: false }, '更新正文', saved.id);
  assert.equal(edited.id, '技术/中文标题');
  assert.equal(edited.data.custom_field, 'preserved');
  assert.equal(edited.data.draft, undefined);
  assert.equal(edited.body.trim(), '更新正文');
});

test('新建或重命名冲突不覆盖已有文章', async (t) => {
  const fixture = createFixture(t);
  const content = await fixture.importModule('content.mjs');
  content.saveEntry('posts', '甲', { title: '甲' }, '甲的正文');
  content.saveEntry('posts', '乙', { title: '乙' }, '乙的正文');
  assert.throws(() => content.saveEntry('posts', '甲', { title: '覆盖' }, '错误正文'), /已存在/);
  assert.throws(() => content.saveEntry('posts', '乙', {}, '错误正文', '甲'), /已被占用/);
  assert.equal(content.getEntry('posts', '甲').body.trim(), '甲的正文');
  assert.equal(content.getEntry('posts', '乙').body.trim(), '乙的正文');
});

test('回收站能恢复中文路径和正文，路径穿越被拒绝', async (t) => {
  const fixture = createFixture(t);
  const content = await fixture.importModule('content.mjs');
  content.saveEntry('posts', '技术/恢复测试', { title: '恢复测试' }, '保留正文');
  content.deleteEntry('posts', '技术/恢复测试');
  assert.equal(content.getEntry('posts', '技术/恢复测试'), null);
  const [trash] = content.listTrash('posts');
  content.restoreTrash('posts', trash.file);
  assert.equal(content.getEntry('posts', '技术/恢复测试').body.trim(), '保留正文');
  assert.equal(content.listTrash('posts').length, 0);
  assert.throws(() => content.getEntry('posts', '../../package'), /非法/);
});

test('随笔缺失、清空或无效日历日期不能落盘，编辑未提交日期时保留旧值', async (t) => {
  const fixture = createFixture(t);
  const content = await fixture.importModule('content.mjs');
  for (const date of [undefined, '', null, 'not-a-date', '2026-02-30', '2026-2-30', '2026/02/30', '2026-13-01']) {
    assert.throws(() => content.saveEntry('notes', '日期校验', { title: '虚构随笔', date }, '正文'), /日期/);
    assert.equal(content.getEntry('notes', '日期校验'), null);
  }
  content.saveEntry('notes', '日期校验', { date: '2024-02-29 12:30' }, '原文');
  content.saveEntry('notes', '日期校验', { title: '改标题' }, '新文', '日期校验');
  const before = content.getEntry('notes', '日期校验');
  assert.equal(before.data.date, '2024-02-29 12:30');
  assert.throws(() => content.saveEntry('notes', '日期校验', { date: '' }, '错误内容', '日期校验'), /日期/);
  assert.equal(content.getEntry('notes', '日期校验').raw, before.raw);
  assert.doesNotThrow(() => content.saveEntry('posts', '无日期文章', { title: '可选日期' }, '正文'));
});

test('无效集合与非法路径使用 400 输入异常，不伪装为服务器故障', async (t) => {
  const content = await createFixture(t).importModule('content.mjs');
  for (const [collection, id] of [['posts', '../../.env'], ['posts', ''], ['unknown', 'entry']]) {
    assert.throws(() => content.getEntry(collection, id), (error) => error.status === 400);
  }
});

test('等价原路径编辑不误删正文，旧编辑页不能复活已删除的内容', async (t) => {
  const content = await createFixture(t).importModule('content.mjs');
  content.saveEntry('posts', '文章', { title: '文章' }, '旧正文');
  content.saveEntry('posts', '文章', {}, '已更新', '文章.md');
  assert.equal(content.getEntry('posts', '文章').body.trim(), '已更新');
  content.deleteEntry('posts', '文章');
  for (const id of ['文章', '改名']) {
    assert.throws(() => content.saveEntry('posts', id, { title: '文章' }, '过期正文', '文章'), /原内容不存在/);
    assert.equal(content.getEntry('posts', id), null);
  }
});

test('同毫秒回收同一路径保留两个版本，跨盘删除失败不产生重复副本', async (t) => {
  const content = await createFixture(t).importModule('content.mjs');
  t.mock.method(Date, 'now', () => 123456);
  for (const body of ['一', '二']) {
    content.saveEntry('posts', '文章', { title: '文章' }, body);
    content.deleteEntry('posts', '文章');
  }
  assert.equal(content.listTrash('posts').length, 2);
  const entry = content.saveEntry('posts', '文章', { title: '文章' }, '三');
  const unlink = fs.unlinkSync;
  t.mock.method(fs, 'unlinkSync', (file) => {
    if (file === entry.filePath) throw Error('无法移除原件');
    return unlink(file);
  });
  assert.throws(() => content.saveEntry('posts', '新名', {}, '四', '文章'), /无法移除原件/);
  assert.equal(content.getEntry('posts', '新名'), null);
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(Error('跨盘'), { code: 'EXDEV' }); });
  assert.throws(() => content.deleteEntry('posts', '文章'), /无法移除原件/);
  assert.equal(content.listTrash('posts').length, 2);
  assert.equal(content.getEntry('posts', '文章').body.trim(), '三');
});
