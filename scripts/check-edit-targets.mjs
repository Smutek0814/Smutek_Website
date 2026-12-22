// 校验构建产物与共享编辑契约是否漂移：
// 1. 页面上出现的 data-smutek-* 路径必须已在 schema 注册；
// 2. 除工具栏字段、分区开关与数据缺席的整块分区外，每个字段至少有一个真实落点；
// 3. 每个可管理分区、每个条目 scope 都能在产物里找到。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EDIT_FIELDS,
  EDIT_ITEM_SCOPES,
  EDIT_SECTIONS,
  EDIT_TOOLBAR_FIELDS,
  splitItemKey,
} from '../src/lib/edit-schema.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
if (!fs.existsSync(dist)) {
  console.error('缺少 dist/，请先运行 npm run build 再执行 check:edit-targets');
  process.exit(1);
}

const SECTION_CONTROLS = new Set([
  'presentation.featuredLimit',
  'presentation.projectsLimit',
  'presentation.showWriting',
  'presentation.showStatus',
  'presentation.showStats',
  'presentation.showProjects',
  'presentation.showQuote',
]);

// 整块分区会随内容数据缺席（例如没有推荐项目时首页不渲染项目区），
// 缺席时其正文里的字段自然没有落点；分区存在时仍要求全部标注。
const SECTION_FIELDS = {
  'home-writing': ['presentation.writingTitle', 'presentation.writingBody', 'presentation.writingLinkLabel'],
  'home-status': ['presentation.statusTitle', 'presentation.statusBody', 'presentation.statusLinkLabel'],
  'home-projects': ['presentation.projectsTitle', 'presentation.projectsBody', 'presentation.projectsLinkLabel'],
  'home-quote': ['presentation.quoteText', 'presentation.quoteSignature'],
};
// 公告浮层完全由运行时接口生成，构建产物里没有可标注节点，入口在编辑工具栏。
const RUNTIME_ITEM_SCOPES = new Set(['announcements']);

const htmlFiles = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(target);
    else if (entry.name.endsWith('.html')) htmlFiles.push(target);
  }
};
walk(dist);
// 首页项目区只在存在「推荐项目」时渲染；没有推荐项目时整块分区缺席是正常的。
const hasProjectSlices = htmlFiles.some((file) =>
  fs.readFileSync(file, 'utf8').includes('atlas-project-slice'),
);

// 空站仍须提供新增入口。有真实条目时继续要求对应编辑标注。
const addEntries = new Set();
const populated = new Set();
const seenFields = new Map();
const seenSections = new Set();
const seenItems = new Set();
const seenEntryPoints = new Set();
const errors = [];
let bootstrapCount = 0;

for (const file of htmlFiles) {
  const html = fs.readFileSync(file, 'utf8');
  const relative = path.relative(dist, file);
  for (const match of html.matchAll(/data-smutek-add="([^"]+)"/g)) addEntries.add(match[1]);
  if (html.includes('class="spring-writing-card"') || relative.startsWith('posts' + path.sep)) populated.add('posts');
  if (html.includes('class="note"')) populated.add('notes');
  if (relative.startsWith('projects' + path.sep) && relative !== path.join('projects', 'index.html')) populated.add('projects');
  if (html.includes('/admin-assets/editor/editor.js') && html.includes('data-smutek-editing')) bootstrapCount += 1;
  for (const match of html.matchAll(/data-smutek-edit="([^"]+)"/g)) {
    const target = match[1];
    if (!EDIT_FIELDS[target]) errors.push(`${relative}: 未注册字段 ${target}`);
    seenFields.set(target, (seenFields.get(target) || 0) + 1);
  }
  for (const match of html.matchAll(/data-smutek-section="([^"]+)"/g)) {
    const id = match[1];
    if (!EDIT_SECTIONS[id]) errors.push(`${relative}: 未注册分区 ${id}`);
    seenSections.add(id);
  }
  for (const match of html.matchAll(/data-smutek-item="([^"]+)"/g)) {
    const parsed = splitItemKey(match[1]);
    if (!parsed) {
      errors.push(`${relative}: 条目键格式错误 ${match[1]}`);
      continue;
    }
    if (!EDIT_ITEM_SCOPES[parsed.scope]) errors.push(`${relative}: 未注册条目类型 ${parsed.scope}`);
    seenItems.add(parsed.scope);
  }
  for (const match of html.matchAll(/data-smutek-record-list="([^"]+)"/g)) {
    const scope = match[1];
    if (EDIT_ITEM_SCOPES[scope]?.kind !== 'record') errors.push(`${relative}: 记录管理入口 ${scope} 无效`);
    seenEntryPoints.add(scope);
  }
}

const exempt = new Set(
  Object.entries(EDIT_FIELDS)
    .filter(([, field]) => field.toolbarOnly)
    .map(([target]) => target),
);
for (const target of EDIT_TOOLBAR_FIELDS) exempt.add(target);
for (const target of SECTION_CONTROLS) exempt.add(target);
for (const [id, fields] of Object.entries(SECTION_FIELDS)) {
  if (!seenSections.has(id)) for (const target of fields) exempt.add(target);
}

// 首屏背景及关于页列表只在实际渲染时才有可编辑节点。
const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const about = fs.readFileSync(path.join(dist, 'about', 'index.html'), 'utf8');
if (!home.includes('data-hero-media')) exempt.add('hero.backgroundUrl');
if (!about.includes('class="about__sub"')) exempt.add('about.subs');
if ([...about.matchAll(/class="about__fact"/g)].length === 2) exempt.add('about.facts');

const missingFields = Object.keys(EDIT_FIELDS).filter((target) => !exempt.has(target) && !seenFields.has(target));
for (const target of missingFields) errors.push(`字段 ${target} 没有页面落点`);
for (const id of Object.keys(EDIT_SECTIONS)) {
  if (seenSections.has(id)) continue;
  if (id === 'home-projects' && !hasProjectSlices) continue;
  errors.push(`分区 ${id} 没有页面落点`);
}
for (const scopeName of Object.keys(EDIT_ITEM_SCOPES)) {
  if (RUNTIME_ITEM_SCOPES.has(scopeName)) continue;
  if (['posts', 'notes', 'projects'].includes(scopeName) && !populated.has(scopeName) && addEntries.has(scopeName)) {
    seenEntryPoints.add(scopeName);
  }
  if (!seenItems.has(scopeName) && !seenEntryPoints.has(scopeName)) {
    errors.push(`条目类型 ${scopeName} 没有页面落点或管理入口`);
  }
}
if (!bootstrapCount) errors.push('构建产物缺少可视化编辑引导脚本');

if (errors.length) {
  console.error(`编辑落点校验失败（${errors.length} 项）：`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(
  `编辑落点校验通过：${htmlFiles.length} 个页面，${seenFields.size} 个字段，` +
    `${seenSections.size} 个分区，${new Set([...seenItems, ...seenEntryPoints]).size} 类条目，引导脚本 ${bootstrapCount} 处。`,
);
