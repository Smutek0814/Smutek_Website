import { createDocumentEditor } from './document-editor.js';
import { workspacePanels } from './workspace-panels.js';
// 前台可视化编辑层。只在 ?edit=1 且管理员会话有效时由 BaseLayout 引导加载。
// 页面上的可编辑位置通过 data-smutek-edit / data-smutek-item / data-smutek-section
// 标注；字段契约来自 /admin-assets/shared/edit-schema.js（与前台构建共用）。
import {
  EDIT_SECTIONS,
  EDIT_TOOLBAR_FIELDS,
  getEditField,
  getItemScope,
  splitItemKey,
} from '/admin-assets/shared/edit-schema.js';

const workspace = location.pathname.startsWith('/admin/edit/');
const workspacePath = '/admin/edit';
const canvasPath = (path) => /^\/(?:$|(?:about|archive|notes|friends|nav|projects|posts|search|tags|categories)(?:\/|$))/.test(path);
const managementRoot = () => document.querySelector('[data-workspace-section]');
const nativeManagement = () => document.querySelector('[data-workspace-native]');
const browseKey = 'smutek-workspace-browse';
const isBrowsing = () => document.documentElement.hasAttribute('data-workspace-browse');
let activity = '';

function rememberBrowse(browsing) {
  try { sessionStorage.setItem(browseKey, browsing ? '1' : '0'); } catch { /* 存储不可用仍可切换 */ }
}
function restoreBrowse() {
  try { return sessionStorage.getItem(browseKey) === '1'; } catch { return false; }
}
const state = {
  csrfToken: '',
  user: null,
  profile: null,
  panel: null,
  panelSave: null,
  panelDirty: false,
  suspended: null,
  publishing: false,
  pollTimer: 0,
  pollStartedAt: 0,
  hoverEl: null,
  hoverLabel: '',
  hoverItem: null,
  hideBarTimer: 0,
  toastTimer: 0,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, onClick, action) {
  const node = make('button', null, label);
  node.type = 'button';
  if (action) node.dataset.action = action;
  node.addEventListener('click', onClick);
  return node;
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['x-csrf-token'] = state.csrfToken;
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    signal: AbortSignal.timeout(path === '/api/build' ? 600000 : 30000),
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error || data?.message || `请求失败（${response.status}）`);
    error.status = response.status;
    throw error;
  }
  if (!data || typeof data !== 'object' || data.ok === false) {
    throw new Error(data?.message || '服务器响应异常，请刷新核对结果');
  }
  return data;
}

let toolbar;
let statusEl;
let publishBtn;
let refreshBtn;
let outline;
let outlineLabel;
let itemBar;
let itemEditBtn;
let itemDeleteBtn;
let toastEl;

function loadStyles() {
  if (document.querySelector('link[href="/admin-assets/editor/editor.css"]')) return;
  const link = document.createElement('link');
  link.id = 'smutek-editor-style';
  link.rel = 'stylesheet';
  link.href = '/admin-assets/editor/editor.css';
  document.head.append(link);
}

function setStatus(text) {
  if (workspace) {
    activity = text === '编辑模式' || text === '浏览模式' ? '' : text;
    renderWorkspaceMode();
    return;
  }
  if (statusEl) statusEl.textContent = text;
}

function toast(message, isError = false) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.toggle('is-error', Boolean(isError));
  toastEl.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 3600);
}

function markSaved(message = '已保存，发布后全站生效') {
  state.panelDirty = false;
  setStatus('已保存 · 待发布');
  if (workspace) {
    try { sessionStorage.setItem('workspace-saved', '1'); } catch { /* 保存已由服务端确认 */ }
  }
  toast(message);
}

function renderWorkspaceMode() {
  if (!statusEl) return;
  const browsing = isBrowsing();
  statusEl.textContent = browsing ? '浏览模式' : '编辑模式';
  if (activity) statusEl.title = activity;
  else statusEl.removeAttribute('title');
  const toggle = toolbar.querySelector('[data-action="browse"]');
  if (toggle) {
    toggle.textContent = browsing ? '编辑' : '浏览';
    toggle.setAttribute('aria-pressed', String(browsing));
  }
}

function buildShell() {
  toolbar = make('div', 'smutek-toolbar');
  toolbar.setAttribute('role', 'toolbar');
  const management = nativeManagement();
  toolbar.setAttribute('aria-label', management ? '工作区操作' : '可视化编辑');
  statusEl = make('span', 'smutek-toolbar__status', '编辑模式');
  statusEl.setAttribute('role', 'status');
  if (!management) toolbar.append(statusEl);
  if (!workspace) {
    toolbar.append(button('站点设置', () => openSettingsPanel(), 'settings'));
    toolbar.append(button('公告', () => openRecordList('announcements'), 'announcements'));
    publishBtn = button('发布', () => startPublish(), 'publish');
    toolbar.append(publishBtn);
  }
  refreshBtn = button('刷新查看', () => location.reload(), 'refresh');
  refreshBtn.hidden = true;
  toolbar.append(refreshBtn);
  if (workspace && !management) {
    toolbar.append(button('浏览', () => {
      if (!isBrowsing() && !managementRoot()) {
        while (state.panel) if (!closePanel()) return;
      }
      const browsing = document.documentElement.toggleAttribute('data-workspace-browse');
      rememberBrowse(browsing);
      renderWorkspaceMode();
      clearHover();
    }, 'browse'));
  }
  toolbar.append(button(workspace ? '退出登录' : '退出编辑', exitEdit, 'exit'));
  const admin = make('a', null, '后台');
  const publicPath = workspace ? location.pathname.slice(workspacePath.length) : '';
  admin.href = workspace ? (canvasPath(publicPath) ? publicPath : '/') : '/admin';
  if (workspace) admin.textContent = '查看公开页';
  admin.target = '_blank';
  admin.rel = 'noopener';
  toolbar.append(admin);
  if (management) toolbar.classList.add('workspace-native-toolbar');
  (management || document.body).append(toolbar);
  if (workspace) renderWorkspaceMode();

  outline = make('div', 'smutek-outline');
  outlineLabel = make('span', 'smutek-outline__label');
  outline.append(outlineLabel);
  document.body.append(outline);

  itemBar = make('div', 'smutek-item-bar');
  itemEditBtn = make('button', null, '编辑');
  itemEditBtn.type = 'button';
  itemEditBtn.dataset.itemAction = 'edit';
  itemDeleteBtn = make('button', null, '删除');
  itemDeleteBtn.type = 'button';
  itemDeleteBtn.dataset.itemAction = 'delete';
  itemBar.append(itemEditBtn, itemDeleteBtn);
  document.body.append(itemBar);

  toastEl = make('div', 'smutek-toast');
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  document.body.append(toastEl);

  itemEditBtn.addEventListener('click', () => {
    if (state.hoverItem) openItem(state.hoverItem.scope, state.hoverItem.id);
    clearHover();
  });
  itemDeleteBtn.addEventListener('click', () => {
    if (state.hoverItem) deleteItem(state.hoverItem.scope, state.hoverItem.id);
    clearHover();
  });
  itemBar.addEventListener('pointerenter', () => clearTimeout(state.hideBarTimer));
  itemBar.addEventListener('pointerleave', hideItemBar);
}

async function exitEdit() {
  if (workspace) {
    while (state.panel) if (!closePanel()) return;
    try {
      await api('/api/logout', { method: 'POST', body: {} });
      location.assign('/admin/login');
    } catch (error) { toast(error.message, true); }
    return;
  }
  const url = new URL(location.href);
  url.searchParams.delete('edit');
  location.assign(url.pathname + url.search + url.hash);
}

function withEdit(href) {
  try {
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) return href;
    if (workspace) {
      if (canvasPath(url.pathname)) {
        return workspacePath + url.pathname + url.search + url.hash;
      }
      return href;
    }
    url.searchParams.set('edit', '1');
    return url.pathname + url.search + url.hash;
  } catch {
    return href;
  }
}

function showLoginHint() {
  if ($('.smutek-login-hint')) return;
  const hint = make('div', 'smutek-login-hint');
  hint.append(make('span', null, '登录后台后可可视化编辑'));
  const link = make('a', null, '去登录');
  link.href = '/admin/login';
  hint.append(link);
  document.body.append(hint);
}

function rewriteCanvasLink(link) {
  const href = link.getAttribute('href');
  if (!href || href.startsWith('#') || link.hasAttribute('download')) return;
  let url;
  try { url = new URL(href, location.href); } catch { return; }
  const mapped = withEdit(href);
  if (mapped !== href) {
    link.setAttribute('href', mapped);
  } else if (['https:', 'http:'].includes(url.protocol) &&
      (url.origin !== location.origin || !/^\/(?:admin|api)(?:\/|$)/.test(url.pathname))) {
    link.target = '_blank';
    link.rel = 'noopener';
  }
}

function handleClick(event) {
  const target = event.target;
  if (!(target instanceof Element) || target.closest('[data-workspace-native]')) return;
  if (target.closest('.smutek-panel, .smutek-toolbar, .smutek-item-bar, .smutek-toast, .smutek-login-hint, .smutek-section-handle')) return;
  const canvasLink = target.closest('a[href]');
  if (workspace && canvasLink) rewriteCanvasLink(canvasLink);
  if (workspace && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  if (canvasLink?.closest('.workspace-navigation')) return;

  if (workspace && document.documentElement.hasAttribute('data-workspace-browse')) {
    const href = target.closest('a[href]:not([target])')?.getAttribute('href');
    if (href && withEdit(href) !== href && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      location.assign(withEdit(href));
    }
    return;
  }
  const add = target.closest('[data-smutek-add]');
  if (add) {
    event.preventDefault();
    event.stopPropagation();
    addItem(add.getAttribute('data-smutek-add'));
    return;
  }

  // 页面内联的「管理友链 / 管理网址」入口：打开记录列表，而不是新增表单。
  const recordList = target.closest('[data-smutek-record-list]');
  if (recordList) {
    event.preventDefault();
    event.stopPropagation();
    openRecordList(recordList.getAttribute('data-smutek-record-list'));
    return;
  }

  const contentEdit = target.closest('[data-smutek-content-edit]');
  if (contentEdit) {
    event.preventDefault();
    event.stopPropagation();
    openContentAction(
      contentEdit.getAttribute('data-smutek-content-edit'),
      contentEdit.getAttribute('data-smutek-content-id') || '',
      contentEdit.getAttribute('data-smutek-content-action') || 'edit',
    );
    return;
  }

  const field = target.closest('[data-smutek-edit]');
  if (field) {
    event.preventDefault();
    event.stopPropagation();
    openField(field.getAttribute('data-smutek-edit'), field);
    return;
  }

  const item = target.closest('[data-smutek-item]');
  if (item) {
    const parsed = splitItemKey(item.getAttribute('data-smutek-item'));
    if (parsed) {
      event.preventDefault();
      event.stopPropagation();
      openItem(parsed.scope, parsed.id);
      return;
    }
  }

  const link = target.closest('a[href]');
  if (link && !link.target && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    const href = link.getAttribute('href');
    if (href && !href.startsWith('#') && !/^javascript:/i.test(href)) {
      const url = new URL(href, location.href);
      if (url.origin === location.origin) {
        event.preventDefault();
        location.assign(withEdit(href));
      }
    }
  }
}

function showOutline(element, label) {
  const rect = element.getBoundingClientRect();
  if (!element.isConnected || rect.bottom <= 0 || rect.top >= innerHeight) { clearHover(); return; }
  state.hoverEl = element;
  state.hoverLabel = label;
  outline.style.display = 'block';
  outline.style.left = `${Math.max(2, rect.left - 3)}px`;
  outline.style.top = `${Math.max(2, rect.top - 3)}px`;
  outline.style.width = `${Math.max(0, rect.width + 6)}px`;
  outline.style.height = `${Math.max(0, rect.height + 6)}px`;
  outlineLabel.textContent = '编辑 · ' + label;
  const above = rect.top > 32;
  outlineLabel.style.top = above ? '-24px' : 'auto';
  outlineLabel.style.bottom = above ? 'auto' : '-24px';
}

function hideItemBar() {
  if (itemBar) itemBar.style.display = 'none';
}

function clearHover() {
  if (outline) outline.style.display = 'none';
  hideItemBar();
  state.hoverEl = null;
  state.hoverItem = null;
}

function showItemBar(element) {
  const rect = element.getBoundingClientRect();
  itemBar.style.display = 'flex';
  itemBar.style.top = `${Math.max(6, Math.min(innerHeight - 44, rect.top + 6))}px`;
  itemBar.style.right = `${Math.max(6, innerWidth - rect.right + 6)}px`;
}

function handlePointerMove(event) {
  if (document.documentElement.hasAttribute('data-workspace-browse')) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest('.smutek-toolbar, .smutek-panel, .smutek-item-bar, .smutek-toast, .smutek-login-hint')) return;

  const field = target.closest('[data-smutek-edit]');
  if (field) {
    const meta = getEditField(field.getAttribute('data-smutek-edit'));
    showOutline(field, meta?.label || '可编辑字段');
    state.hoverItem = null;
    hideItemBar();
    return;
  }

  const item = target.closest('[data-smutek-item]');
  if (item) {
    const parsed = splitItemKey(item.getAttribute('data-smutek-item'));
    if (parsed) {
      const scope = getItemScope(parsed.scope);
      showOutline(item, scope?.label || '条目');
      state.hoverItem = { scope: parsed.scope, id: parsed.id };
      showItemBar(item);
      return;
    }
  }

  clearHover();
}

function openPanel({ title, subtitle, build, save, actions = [], anchor, after = false, contextual = false, onClose, overlay = false, trackChanges = Boolean(save) }) {
  if (overlay && state.panel && !state.suspended) {
    if (state.panel.inert) return;
    state.suspended = { panel: state.panel, save: state.panelSave, dirty: state.panelDirty };
    state.panel.hidden = true;
    state.panel.inert = true;
  } else if (!closePanel() || state.panel && !closePanel()) return;
  const focused = document.activeElement;
  const fullPage = workspace ? managementRoot() : null;
  const panel = make(fullPage ? 'section' : 'aside', 'smutek-panel');
  panel.editorClose = onClose;
  if (fullPage) panel.classList.add('workspace-management');
  if (contextual) panel.classList.add('workspace-contextual');
  panel.returnFocus = focused;
  panel.setAttribute('role', fullPage ? 'region' : 'dialog');
  panel.setAttribute('aria-label', title);

  const head = make('div', 'smutek-panel__head');
  const titleBox = make('div');
  titleBox.append(make('h2', 'smutek-panel__title', title));
  if (subtitle) titleBox.append(make('p', 'smutek-panel__subtitle', subtitle));
  const close = make('button', 'smutek-panel__close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', '关闭编辑面板');
  close.addEventListener('click', () => closePanel());
  head.append(titleBox);
  if (!fullPage) head.append(close);

  const body = make('div', 'smutek-panel__body');
  const foot = make('div', 'smutek-panel__foot');
  const error = make('span', 'smutek-panel__error');
  const cancel = make('button', 'smutek-btn', save ? '取消' : '关闭');
  cancel.type = 'button';
  cancel.addEventListener('click', () => {
    if (closePanel() && fullPage) location.reload();
  });
  foot.append(error, ...actions);
  if (!fullPage || save) foot.append(cancel);

  let saveBtn = null;
  if (save) {
    saveBtn = make('button', 'smutek-btn smutek-btn--primary', '保存');
    saveBtn.type = 'button';
    foot.append(saveBtn);
  }

  panel.append(head, body, foot);
  if (fullPage) {
    fullPage.replaceChildren(panel);
  } else if (anchor) {
    panel.classList.add('smutek-panel--inline');
    if (after) anchor.after(panel);
    else anchor.before(panel);
  } else {
    document.body.append(panel);
  }
  build(body);

  state.panel = panel;
  if (workspace) window.dispatchEvent(new CustomEvent('smutek:modal', { detail: true }));
  state.panelDirty = false;
  body.addEventListener('input', () => {
    if (trackChanges) state.panelDirty = true;
  });
  body.addEventListener('change', () => {
    if (trackChanges) state.panelDirty = true;
  });

  if (save && saveBtn) {
    const doSave = async () => {
      if (panel.inert || panel !== state.panel) return;
      panel.inert = true;
      saveBtn.disabled = true;
      cancel.disabled = true;
      error.textContent = '';
      try {
        const result = await save();
        closePanel(true);
        if (result?.destination) location.assign(result.destination);
        else if (fullPage) location.reload();
      } catch (err) {
        error.textContent = err.message || '保存失败';
      } finally {
        panel.inert = false;
        saveBtn.disabled = false;
        cancel.disabled = false;
      }
    };
    saveBtn.addEventListener('click', doSave);
    state.panelSave = doSave;
  } else {
    state.panelSave = null;
  }

  setTimeout(() => {
    panel.querySelector('.smutek-panel__body input, .smutek-panel__body textarea, .smutek-panel__body select')?.focus();
  }, 0);
}

function closePanel(force = false) {
  if (!state.panel) return true;
  if (!force && state.panel.inert) return false;
  if (!force && state.panelDirty && !confirm('放弃未保存的修改？')) return false;
  const focused = state.panel.returnFocus;
  state.panel.editorClose?.();
  state.panel.remove();
  if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
  state.panel = null;
  state.panelSave = null;
  state.panelDirty = false;
  if (state.suspended) {
    const { panel, save, dirty } = state.suspended;
    state.suspended = null;
    state.panel = panel;
    state.panelSave = save;
    state.panelDirty = dirty;
    panel.inert = false;
    panel.hidden = false;
  } else if (workspace) {
    window.dispatchEvent(new CustomEvent('smutek:modal', { detail: false }));
  }
  return true;
}

function toLocalDateTime(value) {
  const stamp = Number(value);
  if (!stamp) return '';
  const date = new Date(stamp);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalDateTime(value) {
  if (!value) return 0;
  const stamp = new Date(value).getTime();
  return Number.isFinite(stamp) ? stamp : 0;
}

function fieldControl(field, value, onChange) {
  if (field.type === 'records') return recordsControl(field, value, onChange);

  const wrap = make('label', 'smutek-field');
  wrap.append(make('span', null, field.label || field.key));

  if (field.type === 'boolean') {
    const row = make('span');
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.gap = '8px';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(value);
    input.addEventListener('change', () => onChange(input.checked));
    row.append(input, make('span', null, '启用'));
    wrap.append(row);
    return wrap;
  }

  if (field.type === 'select') {
    const select = document.createElement('select');
    for (const option of field.options || []) {
      const node = document.createElement('option');
      node.value = option;
      node.textContent = option;
      select.append(node);
    }
    select.value = String(value ?? '');
    select.addEventListener('change', () => onChange(select.value));
    wrap.append(select);
    return wrap;
  }

  if (field.type === 'number') {
    const input = document.createElement('input');
    input.type = 'number';
    input.value = Number(value) || 0;
    input.addEventListener('input', () => onChange(Number(input.value) || 0));
    wrap.append(input);
    return wrap;
  }

  if (field.type === 'datetime') {
    const input = document.createElement('input');
    input.type = 'datetime-local';
    input.value = toLocalDateTime(value);
    input.addEventListener('change', () => onChange(fromLocalDateTime(input.value)));
    wrap.append(input);
    return wrap;
  }

  if (field.type === 'lines') {
    const input = document.createElement('textarea');
    input.value = (Array.isArray(value) ? value : []).join('\n');
    input.addEventListener('input', () => {
      onChange(input.value.split('\n').map((line) => line.trim()).filter(Boolean));
    });
    wrap.append(input);
    return wrap;
  }

  if (field.type === 'textarea' || field.type === 'html-limited') {
    const input = document.createElement('textarea');
    input.value = String(value ?? '');
    input.addEventListener('input', () => onChange(input.value));
    wrap.append(input);
    if (field.type === 'html-limited') {
      wrap.append(make('p', 'smutek-field__hint', '支持少量 HTML（a / em / strong），保存时由服务端净化。'));
    }
    return wrap;
  }

  if (field.type === 'media') {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = String(value ?? '');
    input.placeholder = '/uploads/… 或 https://…';
    const preview = document.createElement('img');
    preview.alt = '';
    preview.style.maxWidth = '100%';
    preview.style.maxHeight = '120px';
    preview.style.borderRadius = '8px';
    preview.style.objectFit = 'cover';
    const updatePreview = () => {
      if (input.value.trim()) {
        preview.src = workspace ? mediaPreviewUrl(input.value.trim()) : input.value.trim();
        preview.style.display = 'block';
      } else {
        preview.style.display = 'none';
      }
    };
    input.addEventListener('input', () => {
      onChange(input.value.trim());
      updatePreview();
    });
    updatePreview();
    wrap.append(input, preview);
    if (workspace) {
      const picker = make('div', 'smutek-list');
      const choose = (url) => {
        input.value = url;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        picker.replaceChildren();
      };
      const pick = button('从媒体库选择', async () => {
        try {
          const { items } = await api('/api/media');
          picker.replaceChildren(...items.map((item) => button(item.name, () => choose(item.url))));
        } catch (error) { toast(error.message, true); }
      });
      const file = make('input');
      file.type = 'file';
      file.accept = 'image/*';
      file.setAttribute('aria-label', '上传新图片');
      file.addEventListener('change', async () => {
        try { if (file.files[0]) choose((await upload('/api/upload', file.files[0])).url); }
        catch (error) { toast(error.message, true); }
      });
      const group = make('div');
      group.append(wrap, pick, file, picker);
      return group;
    }
    return wrap;
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.value = String(value ?? '');
  if (field.placeholder) input.placeholder = field.placeholder;
  if (field.maxLength) input.maxLength = field.maxLength;
  input.addEventListener('input', () => onChange(input.value));
  wrap.append(input);
  return wrap;
}

function recordsControl(field, value, onChange) {
  const wrap = make('div', 'smutek-records');
  const rows = Array.isArray(value) ? value.map((item) => ({ ...item })) : [];
  const list = make('div', 'smutek-records');

  const emit = () => {
    onChange(rows.map((row) => ({ ...row })));
    wrap.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const render = () => {
    list.replaceChildren();
    rows.forEach((row, index) => {
      const card = make('div', 'smutek-record');
      for (const sub of field.fields || []) {
        const line = make('div', 'smutek-record__row');
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = sub.label || sub.key;
        input.value = String(row[sub.key] ?? '');
        input.addEventListener('input', () => {
          row[sub.key] = input.value;
          emit();
        });
        line.append(input);
        card.append(line);
      }
      const tools = make('div', 'smutek-record__tools');
      const up = make('button', null, '↑');
      up.type = 'button';
      up.disabled = index === 0;
      up.setAttribute('aria-label', '上移');
      up.addEventListener('click', () => {
        [rows[index - 1], rows[index]] = [rows[index], rows[index - 1]];
        emit();
        render();
      });
      const down = make('button', null, '↓');
      down.type = 'button';
      down.disabled = index === rows.length - 1;
      down.setAttribute('aria-label', '下移');
      down.addEventListener('click', () => {
        [rows[index + 1], rows[index]] = [rows[index], rows[index + 1]];
        emit();
        render();
      });
      const remove = make('button', null, '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', '删除条目');
      remove.addEventListener('click', () => {
        rows.splice(index, 1);
        emit();
        render();
      });
      tools.append(up, down, remove);
      card.append(tools);
      list.append(card);
    });
    if (!rows.length) list.append(make('p', 'smutek-field__hint', '暂无条目。'));
  };
  render();

  const add = make('button', 'smutek-btn', '+ 添加');
  add.type = 'button';
  add.addEventListener('click', () => {
    const blank = {};
    for (const sub of field.fields || []) blank[sub.key] = '';
    rows.push(blank);
    emit();
    render();
  });
  wrap.append(list, add);
  return wrap;
}

function getProfileValue(scope, key) {
  if (!state.profile) return '';
  if (scope === 'presentation') return state.profile.presentation?.[key] ?? '';
  return state.profile?.[scope]?.[key] ?? '';
}

async function ensureProfile() {
  if (state.profile) return true;
  try {
    const data = await api('/api/manage/profile');
    state.profile = data.profile;
    return true;
  } catch (error) {
    toast(error.message, true);
    return false;
  }
}

function applyField(field, value) {
  const path = `${field.scope}.${field.key}`;
  const nodes = $$(`[data-smutek-edit="${path}"]`);
  if (field.type === 'text' || field.type === 'html-limited') {
    nodes.forEach((node) => {
      // html-limited 已在服务端按白名单净化，可安全写回富文本。
      if (field.type === 'html-limited') node.innerHTML = String(value ?? '');
      else node.textContent = String(value ?? '');
    });
    return;
  }
  if (field.type === 'lines') {
    // 多段/多条字段在页面上是一组同级节点，逐节点覆写会把多段内容压成一段，
    // 这里只提示保存成功，刷新后由模板按新数据重新渲染。
    if (path === 'about.subs' || path === 'about.facts') {
      toast('已保存，刷新页面后查看效果');
      return;
    }
    const text = Array.isArray(value) ? value.join('\n') : String(value ?? '');
    nodes.forEach((node) => {
      node.textContent = text;
    });
    if (path === 'presentation.heroWords') {
      const target = $('[data-typewriter]');
      if (target) {
        target.setAttribute('data-type-words', JSON.stringify(value));
        target.textContent = Array.isArray(value) && value.length ? value[0] : '';
      }
    }
    if (path === 'presentation.statusWords') {
      const target = $('[data-rotate-text]');
      if (target) {
        target.setAttribute('data-rotate-words', JSON.stringify(value));
        target.textContent = Array.isArray(value) && value.length ? value[0] : '';
      }
    }
    return;
  }
  if (field.type === 'media') {
    nodes.forEach((node) => {
      if (node.tagName === 'IMG' || node.tagName === 'VIDEO' || node.tagName === 'SOURCE') {
        node.setAttribute('src', String(value || ''));
      }
    });
    if (path === 'hero.backgroundUrl') {
      const media = $('[data-hero-media]');
      if (media) media.setAttribute('src', String(value || ''));
    }
    return;
  }
  if (path === 'hero.actionHref') {
    nodes.forEach((node) => {
      const anchor = node.tagName === 'A' ? node : node.closest('a');
      if (anchor) anchor.setAttribute('href', String(value || ''));
    });
    return;
  }
  toast('已保存；该字段需要刷新后查看完整效果');
}

async function openField(path, target) {
  if (path === 'friends.notice') {
    await openFriendNotice();
    return;
  }
  const field = getEditField(path);
  if (!field) return;
  if (!(await ensureProfile())) return;
  const initial = getProfileValue(field.scope, field.key);
  if (workspace && path === 'presentation.heroWords' && target?.matches('[data-typewriter]')) {
    openHeroWords(field, target, initial);
    return;
  }
  let value = initial;
  const anchor = workspace && target?.closest('main') && ['text', 'lines', 'html-limited'].includes(field.type)
    ? target.closest('h1, h2, h3, p')
    : null;
  openPanel({
    title: field.label,
    subtitle: workspace ? undefined : path,
    anchor,
    after: Boolean(anchor),
    contextual: Boolean(anchor),
    build: (body) => {
      body.append(fieldControl(field, initial, (next) => {
        value = next;
      }));
    },
    save: async () => {
      const result = await api('/api/manage/profile', {
        method: 'POST',
        body: { profile: { [field.scope]: { [field.key]: value } } },
      });
      if (result?.profile) state.profile = result.profile;
      // 以服务端规范化/净化后的值回写页面，避免把未净化的原始输入直接塞进 innerHTML。
      const saved =
        result?.profile?.[field.scope]?.[field.key] ?? result?.profile?.presentation?.[field.key] ?? value;
      applyField(field, saved);
      markSaved();
      if (workspace && field.type === 'media') decorateWorkspaceImages();
    },
  });
}

function openHeroWords(field, target, initial) {
  const heading = target.closest('h1');
  if (!heading) return;
  const original = target.textContent;
  const originalLabel = heading.getAttribute('aria-label');
  const rows = Array.isArray(initial) && initial.length ? [...initial] : [''];
  let index = 0;
  let committed = false;
  const show = (value) => {
    target.textContent = value;
    heading.setAttribute('aria-label', value);
  };
  const restore = () => {
    if (committed) return;
    target.textContent = original;
    if (originalLabel === null) heading.removeAttribute('aria-label');
    else heading.setAttribute('aria-label', originalLabel);
  };

  openPanel({
    title: '首屏轮换文字',
    anchor: heading,
    after: true,
    contextual: true,
    onClose: restore,
    build(body) {
      const position = make('span', 'workspace-hero-words__position');
      const fieldInput = make('input');
      fieldInput.type = 'text';
      fieldInput.setAttribute('aria-label', '当前轮换文字');
      fieldInput.placeholder = '留空时使用默认文字';
      const previous = button('上一条', () => { index--; refresh(); });
      const next = button('下一条', () => { index++; refresh(); });
      const add = button('新增一条', () => {
        rows.push('');
        index = rows.length - 1;
        changed();
        fieldInput.focus();
      });
      const remove = button('移除这条', () => {
        rows.splice(index, 1);
        if (!rows.length) rows.push('');
        index = Math.min(index, rows.length - 1);
        changed();
      });
      function refresh() {
        position.textContent = (index + 1) + ' / ' + rows.length;
        previous.disabled = index === 0;
        next.disabled = index >= rows.length - 1;
        fieldInput.value = rows[index];
        show(rows[index] || original);
      }
      function changed() {
        refresh();
        fieldInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      fieldInput.addEventListener('input', () => {
        rows[index] = fieldInput.value;
        show(fieldInput.value || original);
      });
      const controls = make('div', 'workspace-hero-words__controls');
      controls.append(previous, position, next, add, remove);
      body.append(fieldInput, controls);
      refresh();
    },
    save: async () => {
      const value = rows.map((row) => row.trim()).filter(Boolean);
      const result = await api('/api/manage/profile', {
        method: 'POST', body: { profile: { [field.scope]: { [field.key]: value } } },
      });
      state.profile = result.profile;
      const saved = result.profile.presentation.heroWords;
      target.setAttribute('data-type-words', JSON.stringify(saved));
      show(saved[0] || result.profile.presentation.author || original);
      committed = true;
      markSaved();
    },
  });
}

async function openFriendNotice() {
  try {
    const data = await api('/api/manage/friends');
    let value = data.notice || '';
    const field = getEditField('friends.notice');
    openPanel({
      title: field.label,
      subtitle: 'friends.notice',
      build: (body) => {
        body.append(fieldControl(field, value, (next) => {
          value = next;
        }));
      },
      save: async () => {
        await api('/api/manage/friends/notice', { method: 'POST', body: { notice: value } });
        const text = document.getElementById('friend-notice-text');
        if (text) text.textContent = value;
        const box = document.getElementById('friend-notice');
        if (box && value) box.hidden = false;
        markSaved();
      },
    });
  } catch (error) {
    toast(error.message, true);
  }
}

async function openSettingsPanel() {
  if (!(await ensureProfile())) {
    const loading = managementRoot()?.querySelector('[data-workspace-loading]');
    if (loading) loading.textContent = '站点配置未加载，请刷新后重试。';
    return;
  }
  const values = {};
  for (const path of EDIT_TOOLBAR_FIELDS) {
    const field = getEditField(path);
    values[path] = getProfileValue(field.scope, field.key);
  }
  openPanel({
    title: '站点设置',
    subtitle: '没有页面落点的全局字段',
    build: (body) => {
      for (const path of EDIT_TOOLBAR_FIELDS) {
        const field = getEditField(path);
        body.append(fieldControl(field, values[path], (next) => {
          values[path] = next;
        }));
      }
    },
    save: async () => {
      const patch = {};
      for (const path of EDIT_TOOLBAR_FIELDS) {
        const field = getEditField(path);
        patch[field.scope] = patch[field.scope] || {};
        patch[field.scope][field.key] = values[path];
      }
      const result = await api('/api/manage/profile', { method: 'POST', body: { profile: patch } });
      if (result?.profile) state.profile = result.profile;
      for (const path of EDIT_TOOLBAR_FIELDS) {
        const field = getEditField(path);
        if (field.type === 'text' || field.type === 'media') {
          const saved =
            result?.profile?.[field.scope]?.[field.key] ?? result?.profile?.presentation?.[field.key] ?? values[path];
          applyField(field, saved);
        }
      }
      markSaved();
    },
  });
}

async function openSectionPanel(section) {
  if (!(await ensureProfile())) return;
  const id = section.getAttribute('data-smutek-section');
  const config = EDIT_SECTIONS[id];
  if (!config) return;
  const toggleField = config.toggle ? getEditField(config.toggle) : null;
  const countField = config.count ? getEditField(config.count) : null;
  const values = {};
  if (toggleField) values.toggle = Boolean(getProfileValue('presentation', toggleField.key));
  if (countField) values.count = Number(getProfileValue('presentation', countField.key)) || 1;

  openPanel({
    title: config.label,
    subtitle: '区块设置',
    build: (body) => {
      if (toggleField) {
        body.append(fieldControl({ ...toggleField, label: '显示此区块' }, values.toggle, (next) => {
          values.toggle = next;
        }));
      }
      if (countField) {
        body.append(fieldControl({ ...countField, label: config.countLabel || '数量' }, values.count, (next) => {
          values.count = next;
        }));
      }
    },
    save: async () => {
      const presentation = {};
      if (toggleField) presentation[toggleField.key] = Boolean(values.toggle);
      if (countField) presentation[countField.key] = Number(values.count) || 1;
      const result = await api('/api/manage/profile', { method: 'POST', body: { profile: { presentation } } });
      if (result?.profile) state.profile = result.profile;
      if (toggleField) section.style.display = values.toggle ? '' : 'none';
      markSaved();
    },
  });
}

function decorateSections(root = document) {
  for (const section of $$('[data-smutek-section]', root)) {
    if (section.querySelector(':scope > .smutek-section-handle')) continue;
    const handle = make('button', 'smutek-section-handle', '⋯ 区块');
    handle.type = 'button';
    handle.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openSectionPanel(section);
    });
    section.append(handle);
  }
}

function recordId(scopeName, item) {
  if (scopeName === 'nav') return String(item.url || '');
  // 项目对内使用 slug（页面 URL 与 DOM 标注都按 slug），保存时值里仍带真实 id。
  if (scopeName === 'projects') return String(item.slug || item.id || '');
  return String(item.id || '');
}

function recordLabel(scopeName, item) {
  if (scopeName === 'announcements') return String(item.title || item.content || '未命名公告').slice(0, 40);
  if (scopeName === 'friends') return String(item.name || item.url || '未命名友链');
  if (scopeName === 'nav') return String(item.name || item.url || '未命名站点');
  if (scopeName === 'projects') return String(item.title || item.slug || '未命名项目');
  return String(item.id || '条目');
}

function openItem(scopeName, id) {
  const scope = getItemScope(scopeName);
  if (!scope) return;
  if (scope.kind === 'content') {
    openContentAction(scopeName, id, 'edit');
    return;
  }
  if (workspace && scopeName === 'projects' && id && !location.pathname.startsWith(workspacePath + '/projects/' + encodeURIComponent(id) + '/')) {
    location.assign(workspacePath + '/projects/' + encodeURIComponent(id) + '/?compose=projects');
    return;
  }
  openRecordEditor(scopeName, id);
}

function openContentAction(scopeName, id, action) {
  const scope = getItemScope(scopeName);
  if (!scope || scope.kind !== 'content') {
    if (scope && id) openItem(scopeName, id);
    else if (scope) addItem(scopeName);
    return;
  }
  if (workspace && (action === 'new' || action === 'edit')) {
    if (scopeName === 'posts' && id && !location.pathname.startsWith(workspacePath + '/posts/')) {
      location.assign(workspacePath + '/posts/' + id.split('/').map(encodeURIComponent).join('/') + '/?compose=posts');
      return;
    }
    if (!id) location.assign(workspacePath + '/write/' + scopeName + '/');
    else openEntryEditor(scopeName, id);
    return;
  }
  if (action === 'new') {
    window.open(scope.newHref, '_blank', 'noopener');
    return;
  }
  if (action === 'edit') {
    window.open(id ? scope.editHref(id) : scope.newHref, '_blank', 'noopener');
    return;
  }
  if (action === 'delete') {
    if (!id) return;
    if (!confirm(`删除「${id}」？内容会移入回收站。`)) return;
    api(`/api/delete/${scope.collection}`, { method: 'POST', body: { id } })
      .then(() => {
        removeItemElement(scopeName, id);
        setStatus('已删除 · 待发布');
        toast('已移入回收站，发布后全站生效');
      })
      .catch((error) => toast(error.message, true));
  }
}

function addItem(scopeName) {
  const scope = getItemScope(scopeName);
  if (!scope) return;
  if (scope.kind === 'content') {
    if (workspace) location.assign(workspacePath + '/write/' + scopeName + '/');
    else window.open(scope.newHref, '_blank', 'noopener');
    return;
  }
  if (workspace && scopeName === 'projects') location.assign(workspacePath + '/write/projects/');
  else openRecordEditor(scopeName, '');
}

function removeItemElement(scopeName, id) {
  for (const node of $$('[data-smutek-item]')) {
    if (node.getAttribute('data-smutek-item') === `${scopeName}:${id}`) node.remove();
  }
}

function deleteItem(scopeName, id) {
  const scope = getItemScope(scopeName);
  if (!scope) return;
  if (scope.kind === 'content') {
    openContentAction(scopeName, id, 'delete');
    return;
  }
  deleteRecord(scopeName, id);
}

function deleteRecord(scopeName, id) {
  const scope = getItemScope(scopeName);
  if (!scope) return;
  if (!confirm(`删除「${id}」？`)) return;
  const panel = state.panel;
  const done = () => {
    removeItemElement(scopeName, id);
    if (panel === state.panel) closePanel();
    setStatus('已删除 · 待发布');
    toast('已删除，发布后全站生效');
  };
  if (scopeName === 'nav') {
    api(scope.api.list)
      .then((data) => {
        const links = (scope.listFrom ? scope.listFrom(data) : []).filter((item) => item.url !== id);
        return api(scope.api.save, { method: 'POST', body: { nav: { categories: [{ id: 'all', name: '全部网站', links }] } } });
      })
      .then(done)
      .catch((error) => toast(error.message, true));
    return;
  }
  // 删除接口按真实 id 操作，而项目在页面上以 slug 标识，先换算回内部 id。
  const resolveId =
    scopeName === 'projects'
      ? api(scope.api.list).then((data) => {
          const items = scope.listFrom ? scope.listFrom(data) : data.items || [];
          const hit = items.find((item) => recordId(scopeName, item) === id);
          if (!hit?.id) throw Error('项目已变更，请刷新后重试');
          return hit.id;
        })
      : Promise.resolve(id);
  resolveId
    .then((removeId) => api(scope.api.remove, { method: 'POST', body: { id: removeId } }))
    .then(done)
    .catch((error) => toast(error.message, true));
}

async function openRecordList(scopeName) {
  const scope = getItemScope(scopeName);
  if (!scope || scope.kind !== 'record') return;
  try {
    const data = await api(scope.api.list);
    const items = scope.listFrom ? scope.listFrom(data) : data.items || [];
    openPanel({
      title: `${scope.label}管理`,
      subtitle: scope.api.list,
      build: (body) => {
        const add = make('button', 'smutek-btn', '+ 新增');
        add.type = 'button';
        add.style.marginBottom = '12px';
        add.addEventListener('click', () => {
          closePanel(true);
          openRecordEditor(scopeName, '');
        });
        body.append(add);
        if (!items.length) {
          body.append(make('p', 'smutek-field__hint', '暂无条目。'));
          return;
        }
        const list = make('div', 'smutek-list');
        for (const item of items) {
          const id = recordId(scopeName, item);
          const row = make('div', 'smutek-list__item');
          row.append(make('strong', null, recordLabel(scopeName, item)));
          if (scopeName === 'friends') row.append(make('small', null, item.status || ''));
          const edit = make('button', null, '编辑');
          edit.type = 'button';
          edit.addEventListener('click', () => {
            closePanel(true);
            openRecordEditor(scopeName, id);
          });
          const remove = make('button', null, '删除');
          remove.type = 'button';
          remove.addEventListener('click', () => deleteRecord(scopeName, id));
          row.append(edit, remove);
          list.append(row);
        }
        body.append(list);
      },
    });
  } catch (error) {
    toast(error.message, true);
  }
}

async function openRecordEditor(scopeName, id) {
  const scope = getItemScope(scopeName);
  if (!scope) return;
  if (scope.kind === 'content') {
    openContentAction(scopeName, id, id ? 'edit' : 'new');
    return;
  }

  let items = [];
  let original = null;
  try {
    if (scope.api?.list) {
      const data = await api(scope.api.list);
      items = scope.listFrom ? scope.listFrom(data) : data.items || [];
      original = id ? items.find((item) => recordId(scopeName, item) === id) || null : null;
    }
  } catch (error) {
    toast(error.message, true);
    return;
  }

  if (id && !original) {
    toast('记录已变更，请刷新后重试', true);
    return;
  }
  const values = { ...(scope.newItem ? scope.newItem() : {}), ...(original || {}) };

  const actions = [];
  if (scopeName === 'friends' && original && scope.api.review) {
    const approve = make('button', 'smutek-btn', '通过');
    approve.type = 'button';
    approve.addEventListener('click', () => reviewFriend(original.id, 'approved'));
    const reject = make('button', 'smutek-btn', '拒绝');
    reject.type = 'button';
    reject.addEventListener('click', () => reviewFriend(original.id, 'rejected'));
    actions.push(approve, reject);
  }

  const anchor = workspace && scopeName === 'projects' && location.pathname.startsWith(workspacePath + '/projects/')
    ? document.querySelector('.post-content') : null;
  openPanel({
    anchor,
    onClose: () => { if (anchor) anchor.hidden = false; },
    title: original ? `编辑${scope.label}` : `新增${scope.label}`,
    subtitle: workspace ? undefined : scope.label,
    build: (body) => {
      if (anchor) anchor.hidden = true;
      for (const field of scope.fields || []) {
        const onChange = (next) => { values[field.key] = next; };
        if (workspace && scopeName === 'projects' && field.key === 'content') {
          body.append(createDocumentEditor({ make, button, value: values[field.key], onChange, api, upload, toast }));
        } else {
          body.append(fieldControl(field, values[field.key], onChange));
        }
      }
    },
    actions,
    save: async () => {
      if (scopeName === 'nav') {
        const next = items.map((item) => ({ ...item }));
        const index = original ? next.findIndex((item) => item.url === original.url) : -1;
        const entry = { name: values.name || '', url: values.url || '', desc: values.desc || '', icon: values.icon || '' };
        if (!entry.name.trim() || !entry.url.trim()) throw Error('请填写名称和网址');
        if (index >= 0) next[index] = entry;
        else next.push(entry);
        await api(scope.api.save, { method: 'POST', body: { nav: { categories: [{ id: 'all', name: '全部网站', links: next }] } } });
      } else if (scopeName === 'announcements') {
        await api(scope.api.save, {
          method: 'POST',
          body: {
            ...values,
            startAt: Number(values.startAt) || 0,
            endAt: Number(values.endAt) || 0,
          },
        });
      } else {
        const result = await api(scope.api.save, { method: 'POST', body: values });
        if (workspace && scopeName === 'projects' && result.project?.slug) {
          markSaved();
          return { destination: workspacePath + '/projects/' + encodeURIComponent(result.project.slug) + '/' };
        }
      }
      markSaved();
      if (workspace) location.reload();
    },
  });
}

function reviewFriend(id, status) {
  const scope = getItemScope('friends');
  const panel = state.panel;
  api(scope.api.review, { method: 'POST', body: { id, status } })
    .then(() => {
      if (panel === state.panel) closePanel();
      toast(status === 'approved' ? '已通过，发布后展示' : '已拒绝，发布后同步');
      setStatus('已审核 · 待发布');
    })
    .catch((error) => toast(error.message, true));
}

function startPublish(label = '') {
  if (state.publishing) return;
  if (state.panelDirty || state.panel?.inert) return toast('请先完成保存或取消修改', true);
  state.publishing = true;
  publishBtn.disabled = true;
  setStatus('正在发布…');
  // 发布接口等待构建结束。失败后读取全局状态可能误用上一次成功记录。
  return api('/api/build', { method: 'POST', body: { label } })
    .then((result) => {
      if (result.ok !== true || !result.release) throw Error('发布结果不完整，请到后台核对');
      finishPublish(`已发布 · ${result.label || result.release}`, false);
    })
    .catch((error) => finishPublish(error.message || '请到后台核对发布结果', true));
}

function pollBuild() {
  clearTimeout(state.pollTimer);
  if (!state.pollStartedAt) state.pollStartedAt = Date.now();
  const tick = async () => {
    try {
      const data = await api('/api/build/status');
      if (data.building) {
        setStatus('正在构建…');
        if (Date.now() - state.pollStartedAt < 10 * 60 * 1000) {
          state.pollTimer = setTimeout(tick, 2000);
        } else {
          finishPublish('构建超时，请到后台查看', true);
        }
        return;
      }
      const last = data.status || {};
      if (last.status === 'success') finishPublish(`已发布 · ${last.label || last.release || ''}`, false);
      else if (last.status === 'failed') finishPublish('发布失败，线上版本未改变', true);
      else finishPublish('无法确认发布结果，请到后台核对', true);
    } catch (error) {
      finishPublish(`状态查询失败：${error.message}`, true);
    }
  };
  state.pollTimer = setTimeout(tick, 1200);
}

function finishPublish(message, isError) {
  state.publishing = false;
  state.pollStartedAt = 0;
  if (publishBtn) publishBtn.disabled = false;
  setStatus(isError ? '发布未确认' : '已发布');
  toast(message, isError);
  refreshBtn.hidden = false;
}

function bindEvents() {
  document.addEventListener('click', handleClick, true);
  document.addEventListener('pointermove', handlePointerMove, { passive: true });
  window.addEventListener('scroll', () => {
    if (state.hoverEl) showOutline(state.hoverEl, state.hoverLabel);
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (state.hoverEl) showOutline(state.hoverEl, state.hoverLabel);
  }, { passive: true });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.panel) {
      event.preventDefault();
      closePanel();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && state.panelSave) {
      event.preventDefault();
      state.panelSave();
    }
  });
  window.addEventListener('beforeunload', (event) => {
    if (hasUnsavedEdits()) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

async function upload(path, file) {
  const response = await fetch(path + '?filename=' + encodeURIComponent(file.name), {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-csrf-token': state.csrfToken },
    body: file, signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (!response.ok || data.ok === false) throw Error(data.error || '上传失败');
  return data;
}

function hasUnsavedEdits() {
  return state.panelDirty || Boolean(state.suspended?.dirty);
}

function mediaPreviewUrl(url) {
  return url.replace(/^\/uploads\/([^/?#]+)$/, '/api/media/preview/$1');
}

function decorateWorkspaceImages() {
  for (const media of document.querySelectorAll('main img[src^="/uploads/"], header img[src^="/uploads/"], main video[src^="/uploads/"]')) {
    const source = media.getAttribute('src');
    media.setAttribute('src', mediaPreviewUrl(source));
  }
}

const panels = workspacePanels({ api, openPanel, fieldControl, make, button, markSaved, toast, upload, hasUnsavedEdits });
const openEntryEditor = panels.entry;

function initWorkspaceControls() {
  decorateWorkspaceImages();
  document.querySelectorAll('main a[href], header a[href], footer a[href]').forEach((link) => {
    if (!link.closest('[data-workspace-native]')) rewriteCanvasLink(link);
  });
  const route = location.pathname.slice(workspacePath.length).replace(/\/$/, '');
  const main = document.querySelector('main');
  if (nativeManagement()) return;
  const section = make('div', 'smutek-workspace-tools');
  if (route === '/archive' || route === '/notes') {
    const collection = route === '/archive' ? 'posts' : 'notes';
    section.append(button('回收站', () => panels.trash(collection)));
    const manage = make('a', 'smutek-btn', route === '/archive' ? '全部文章与草稿' : '全部随笔与草稿');
    manage.href = workspacePath + '/manage/' + collection + '/';
    section.append(manage);
  }
  if (route.startsWith('/posts/') || route === '/notes' || route === '/friends' || route === '/about') {
    section.append(button('管理评论', () => panels.comments(route + '/')));
  }
  if (section.childElementCount) main?.prepend(section);
  const params = new URLSearchParams(location.search);
  const compose = params.get('compose');
  const panel = managementRoot()?.dataset.workspaceSection || params.get('panel');
  const available = { dashboard: panels.dashboard, release: panels.release, music: panels.music,
    comments: () => panels.comments(), commentSettings: panels.commentSettings, settings: () => openSettingsPanel(), media: panels.media, announcements: () => openRecordList('announcements') };
  if (panel === 'write-projects') {
    openRecordEditor('projects', '');
  } else if (compose === 'projects' && route.startsWith('/projects/')) {
    try { openRecordEditor('projects', decodeURIComponent(route.slice('/projects/'.length))); }
    catch (error) { toast(error.message, true); }
  } else if (panel === 'write-posts' || panel === 'write-notes') {
    openEntryEditor(panel.slice(6), '');
  } else if (compose === 'posts' || compose === 'notes') {
    let id = params.get('id') || '';
    if (route.startsWith('/posts/')) {
      try { id = decodeURIComponent(route.slice('/posts/'.length)); } catch { /* 路径由服务器校验 */ }
    }
    openEntryEditor(compose, id);
  } else if (Object.hasOwn(available, panel)) available[panel]();
}

async function init() {
  try {
    const session = await api('/api/manage/editor/session');
    if (!session?.csrfToken) throw new Error('未登录');
    if (!workspace && session.workspace) {
      const url = new URL(location.href);
      url.searchParams.delete('edit');
      location.replace(workspacePath + (canvasPath(url.pathname) ? url.pathname : '/') + url.search + url.hash);
      return;
    }
    state.csrfToken = session.csrfToken;
    state.user = session.user;
    loadStyles();
    if (workspace) document.documentElement.toggleAttribute('data-workspace-browse', restoreBrowse());
    buildShell();
    try {
      const data = await api('/api/manage/profile');
      state.profile = data.profile;
    } catch {
      state.profile = null;
    }
    decorateSections();
    bindEvents();
    if (workspace) initWorkspaceControls();
    if (session.building) {
      state.publishing = true;
      if (publishBtn) publishBtn.disabled = true;
      setStatus('正在构建…');
      pollBuild();
    } else {
      let saved = false;
      try { saved = workspace && sessionStorage.getItem('workspace-saved') === '1'; } catch { /* 使用当前模式 */ }
      setStatus(saved ? '已保存 · 待发布' : '编辑模式');
    }
  } catch (error) {
    if (workspace) {
      if (error.status === 401 || error.status === 403) {
        location.replace('/admin/login');
        return;
      }
      const target = managementRoot() ?? document.querySelector('main');
      const message = make('p', 'workspace-load-error', '工作区加载失败，请刷新后重试。');
      message.setAttribute('role', 'alert');
      target?.prepend(message);
      return;
    }
    document.documentElement.removeAttribute('data-smutek-editing');
    showLoginHint();
  }
}

init();
