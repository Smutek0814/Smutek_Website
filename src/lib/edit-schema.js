// 前后台共享的可编辑字段契约。
// 前台用 editAttrs() 把路径写进 data-smutek-edit，后台编辑层用同一份 schema
// 生成表单并校验路径；新增可编辑字段必须从这里声明，避免标注与表单漂移。
import { PRESENTATION_FIELDS } from './presentation.js';

const normalizeType = (type) => (Array.isArray(type) ? 'select' : type);

const presentationFields = {};
for (const [key, label, group, defaultValue, type] of PRESENTATION_FIELDS) {
  presentationFields[`presentation.${key}`] = {
    scope: 'presentation',
    key,
    group,
    label,
    type: normalizeType(type),
    options: Array.isArray(type) ? type : undefined,
    defaultValue,
    // 没有页面上对应的可见位置，只能在编辑工具栏的「站点设置」里修改。
    toolbarOnly: ['siteName', 'description', 'defaultTheme', 'wallpaperMode'].includes(key),
  };
}

const SOCIAL_FIELDS = [
  { key: 'icon', label: '图标名', type: 'text', placeholder: 'github / bilibili / rss' },
  { key: 'label', label: '显示名称', type: 'text' },
  { key: 'href', label: '链接', type: 'text' },
];

const LINK_FIELDS = [
  { key: 'icon', label: '图标名（可空）', type: 'text', placeholder: 'github / qq / wechat' },
  { key: 'label', label: '显示名称', type: 'text' },
  { key: 'href', label: '链接（可空）', type: 'text' },
];

const socials = (label, scope) => ({
  scope,
  key: 'socials',
  label,
  type: 'records',
  fields: SOCIAL_FIELDS,
});

export const EDIT_FIELDS = {
  ...presentationFields,
  'hero.backgroundUrl': { scope: 'hero', key: 'backgroundUrl', label: '首屏背景', type: 'media' },
  'hero.eyebrow': { scope: 'hero', key: 'eyebrow', label: '首屏身份小字', type: 'text', maxLength: 60 },
  'hero.title': { scope: 'hero', key: 'title', label: '首屏标题（轮换文字为空时兜底）', type: 'text', maxLength: 80, toolbarOnly: true },
  'hero.bio': { scope: 'hero', key: 'bio', label: '首屏简介', type: 'text', maxLength: 600 },
  'hero.actionLabel': { scope: 'hero', key: 'actionLabel', label: '首屏主按钮文字', type: 'text', maxLength: 20 },
  'hero.actionHref': { scope: 'hero', key: 'actionHref', label: '首屏主按钮链接', type: 'text', maxLength: 300 },
  'hero.socials': socials('首屏社交链接', 'hero'),
  'about.lead': { scope: 'about', key: 'lead', label: '关于页主句', type: 'html-limited', maxLength: 300 },
  'about.subs': { scope: 'about', key: 'subs', label: '关于页说明（每行一段）', type: 'lines' },
  'about.facts': { scope: 'about', key: 'facts', label: '关于页速览（每行一条）', type: 'lines' },
  'about.socials': socials('关于页社交链接', 'about'),
  'footer.tagline': { scope: 'footer', key: 'tagline', label: '页脚标语', type: 'text', maxLength: 60 },
  'footer.links': { scope: 'footer', key: 'links', label: '页脚链接', type: 'records', fields: LINK_FIELDS },
  'footer.copyright': { scope: 'footer', key: 'copyright', label: '页脚版权', type: 'text', maxLength: 200 },
  'footer.attribution': { scope: 'footer', key: 'attribution', label: '页脚归属文字', type: 'html-limited', maxLength: 400 },
  'friends.notice': { scope: 'friends', key: 'notice', label: '友链申请须知', type: 'text', maxLength: 1000 },
};

export const EDIT_SECTIONS = {
  'home-writing': { label: '文章区', toggle: 'presentation.showWriting', count: 'presentation.featuredLimit', countLabel: '首页精选数量（1–12）' },
  'home-status': { label: '状态区', toggle: 'presentation.showStatus' },
  'home-stats': { label: '网站统计', toggle: 'presentation.showStats' },
  'home-projects': { label: '项目区', toggle: 'presentation.showProjects', count: 'presentation.projectsLimit', countLabel: '首页项目数量（1–12）' },
  'home-quote': { label: '首页结语', toggle: 'presentation.showQuote' },
};

// 站点设置面板：只放没有页面落点或需要集中修改的字段。
export const EDIT_TOOLBAR_FIELDS = [
  'presentation.siteName',
  'presentation.description',
  'presentation.author',
  'presentation.avatar',
  'presentation.defaultTheme',
  'presentation.wallpaperMode',
];

export const EDIT_ITEM_SCOPES = {
  posts: {
    label: '文章',
    kind: 'content',
    collection: 'posts',
    newHref: '/admin/posts/new',
    editHref: (id) => `/admin/posts/edit?path=${encodeURIComponent(id)}`,
  },
  notes: {
    label: '随笔',
    kind: 'content',
    collection: 'notes',
    newHref: '/admin/notes/new',
    editHref: (id) => `/admin/notes/edit?path=${encodeURIComponent(id)}`,
  },
  announcements: {
    label: '公告',
    kind: 'record',
    api: {
      list: '/api/manage/announcements',
      save: '/api/manage/announcements/save',
      remove: '/api/manage/announcements/delete',
    },
    fields: [
      { key: 'title', label: '标题', type: 'text' },
      { key: 'content', label: '内容', type: 'textarea' },
      { key: 'link', label: '详情链接（可空）', type: 'text' },
      { key: 'enabled', label: '启用', type: 'boolean' },
      { key: 'startAt', label: '开始时间（可空）', type: 'datetime' },
      { key: 'endAt', label: '结束时间（可空）', type: 'datetime' },
    ],
  },
  friends: {
    label: '友链',
    kind: 'record',
    api: {
      list: '/api/manage/friends',
      save: '/api/manage/friends/save',
      remove: '/api/manage/friends/delete',
      review: '/api/manage/friends/review',
    },
    fields: [
      { key: 'name', label: '站点名称', type: 'text' },
      { key: 'url', label: '站点链接', type: 'text' },
      { key: 'avatar', label: '头像链接', type: 'text' },
      { key: 'desc', label: '简介', type: 'text' },
      { key: 'email', label: '邮箱', type: 'text' },
    ],
    listFrom: (data) => data.items || [],
    saveBody: (item) => item,
    newItem: () => ({ name: '', url: '', avatar: '', desc: '', email: '', status: 'approved' }),
  },
  nav: {
    label: '网址收藏',
    kind: 'record',
    api: {
      list: '/api/manage/nav',
      save: '/api/manage/nav',
    },
    fields: [
      { key: 'name', label: '站点名称', type: 'text' },
      { key: 'url', label: '链接', type: 'text' },
      { key: 'desc', label: '简介', type: 'text' },
      { key: 'icon', label: '图标地址（可空）', type: 'text' },
    ],
    listFrom: (data) => (data.nav?.categories || []).flatMap((category) => category.links || []),
    newItem: () => ({ name: '', url: '', desc: '', icon: '' }),
  },
  projects: {
    label: '项目',
    kind: 'record',
    api: {
      list: '/api/manage/projects',
      save: '/api/manage/projects/save',
      remove: '/api/manage/projects/delete',
    },
    fields: [
      { key: 'title', label: '项目名称', type: 'text' },
      { key: 'slug', label: '路径（可空）', type: 'text' },
      { key: 'subtitle', label: '副标题', type: 'text' },
      { key: 'description', label: '简介', type: 'textarea' },
      { key: 'cover', label: '封面地址', type: 'text' },
      { key: 'status', label: '状态', type: 'text' },
      { key: 'tech', label: '技术栈（每行一条）', type: 'lines' },
      { key: 'links', label: '链接', type: 'records', fields: [{ key: 'label', label: '名称', type: 'text' }, { key: 'url', label: '链接', type: 'text' }] },
      { key: 'featured', label: '首页推荐', type: 'boolean' },
      { key: 'order', label: '排序（越大越靠前）', type: 'number' },
      { key: 'content', label: '项目正文（Markdown）', type: 'textarea' },
    ],
    listFrom: (data) => data.items || [],
    saveBody: (item) => item,
    newItem: () => ({ title: '', slug: '', subtitle: '', description: '', cover: '', status: '已上线', tech: [], links: [], featured: false, order: 0, content: '' }),
  },
};

export function getEditField(path) {
  return EDIT_FIELDS[path] || null;
}

export function isEditablePath(path) {
  return Boolean(EDIT_FIELDS[path]);
}

export function getItemScope(scope) {
  return EDIT_ITEM_SCOPES[scope] || null;
}

export function splitItemKey(value) {
  const raw = String(value || '');
  const index = raw.indexOf(':');
  if (index < 0) return null;
  return { scope: raw.slice(0, index), id: raw.slice(index + 1) };
}
