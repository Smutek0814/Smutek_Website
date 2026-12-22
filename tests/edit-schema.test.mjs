import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EDIT_FIELDS,
  EDIT_ITEM_SCOPES,
  EDIT_SECTIONS,
  EDIT_TOOLBAR_FIELDS,
  getEditField,
  getItemScope,
  splitItemKey,
} from '../src/lib/edit-schema.js';
import { PRESENTATION_FIELDS } from '../src/lib/presentation.js';

const TYPES = new Set(['text', 'textarea', 'lines', 'number', 'boolean', 'select', 'datetime', 'media', 'records', 'html-limited']);

test('字段路径与 scope/key 一致，类型都在编辑层支持范围内', () => {
  for (const [path, field] of Object.entries(EDIT_FIELDS)) {
    assert.equal(path, `${field.scope}.${field.key}`, `${path} 的 scope/key 不自洽`);
    assert.ok(TYPES.has(field.type), `${path} 使用了未知类型 ${field.type}`);
    assert.ok(field.label, `${path} 缺少表单标题`);
  }
});

test('所有 presentation 字段都进入共享 schema', () => {
  for (const [key] of PRESENTATION_FIELDS) {
    assert.ok(EDIT_FIELDS[`presentation.${key}`], `presentation.${key} 未声明`);
  }
});

test('工具栏字段必须存在', () => {
  for (const path of EDIT_TOOLBAR_FIELDS) {
    assert.ok(getEditField(path), `${path} 不存在`);
  }
});

test('分区开关与数量都引用可编辑的 presentation 字段', () => {
  for (const [id, config] of Object.entries(EDIT_SECTIONS)) {
    assert.ok(config.label, `${id} 缺少名称`);
    if (config.toggle) {
      const field = getEditField(config.toggle);
      assert.ok(field, `${id} 的开关字段不存在`);
      assert.equal(field.type, 'boolean', `${id} 的开关必须是布尔字段`);
    }
    if (config.count) {
      const field = getEditField(config.count);
      assert.ok(field, `${id} 的数量字段不存在`);
      assert.equal(field.type, 'number', `${id} 的数量必须是数字字段`);
    }
  }
});

test('内容条目与记录条目的保存契约完整', () => {
  for (const [scopeName, scope] of Object.entries(EDIT_ITEM_SCOPES)) {
    assert.ok(scope.label, `${scopeName} 缺少名称`);
    if (scope.kind === 'content') {
      assert.ok(scope.newHref, `${scopeName} 缺少新建入口`);
      assert.equal(typeof scope.editHref, 'function', `${scopeName} 缺少编辑入口`);
      assert.ok(scope.collection, `${scopeName} 缺少集合名`);
    } else {
      assert.equal(scope.kind, 'record', `${scopeName} 类型未知`);
      assert.ok(scope.api?.list, `${scopeName} 缺少列表接口`);
      assert.ok(scope.api?.save, `${scopeName} 缺少保存接口`);
      if (scopeName !== 'nav') assert.ok(scope.api?.remove, `${scopeName} 缺少删除接口`);
      assert.ok(Array.isArray(scope.fields) && scope.fields.length, `${scopeName} 缺少表单字段`);
    }
  }
});

test('条目键解析容错', () => {
  assert.deepEqual(splitItemKey('projects:preview'), { scope: 'projects', id: 'preview' });
  assert.deepEqual(splitItemKey('nav:https://example.com/a:b'), { scope: 'nav', id: 'https://example.com/a:b' });
  assert.equal(splitItemKey('broken'), null);
  assert.equal(splitItemKey(''), null);
  assert.equal(getItemScope('posts'), EDIT_ITEM_SCOPES.posts);
  assert.equal(getItemScope('missing'), null);
});
