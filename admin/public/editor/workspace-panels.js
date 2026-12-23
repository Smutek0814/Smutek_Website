import { createDocumentEditor } from './document-editor.js';

const encodeEntry = (id) => id.split('/').map(encodeURIComponent).join('/');
const asList = (value) => Array.isArray(value) ? value.join(', ') : String(value ?? '');

export function workspacePanels({ api, openPanel, fieldControl, make, button, markSaved, toast, upload, hasUnsavedEdits }) {
  const run = (action) => async (...args) => {
    try { await action(...args); }
    catch (error) {
      const loading = document.querySelector('[data-workspace-loading]');
      if (loading) {
        loading.setAttribute('role', 'alert');
        loading.textContent = error.message || '管理页面加载失败，请刷新后重试。';
      }
      toast(error.message, true);
    }
  };
  const addRow = (parent, title, ...actions) => {
    const row = make('div', 'smutek-list__item');
    row.append(make('strong', null, title), ...actions);
    parent.append(row);
    return row;
  };
  const control = (body, values, field) => {
    body.append(fieldControl(field, values[field.key], (value) => { values[field.key] = value; }));
  };
  const date = (value) => value ? new Date(value).toLocaleString('zh-CN') : '暂无';

  const dashboard = run(async () => {
    const data = await api('/api/manage/dashboard?fast=1');
    openPanel({
      title: '仪表盘',
      overlay: true,
      build(body) {
        const { content, visits, build } = data;
        addRow(body, `访问总量 ${visits.total ?? 0}`);
        addRow(body, `文章 ${content.posts.total} 篇 · 草稿 ${content.posts.drafts} 篇`);
        addRow(body, `随笔 ${content.notes.total} 条 · 草稿 ${content.notes.drafts} 条`);
        addRow(body, `当前发布 ${build.label || build.release || '暂无'} · ${date(build.finishedAt)}`);
        body.append(make('h3', null, '最近文章'));
        for (const post of content.posts.latest) {
          const link = make('a', null, post.title);
          link.href = '/admin/edit/posts/' + encodeEntry(post.id) + '/';
          body.append(link);
        }
        const series = visits.days ?? visits.trend ?? [];
        if (Array.isArray(series) && series.length) {
          body.append(make('h3', null, '访问趋势'));
          for (const day of series.slice(-7)) addRow(body, `${day.date || day.day} · ${day.pv ?? day.count ?? 0} 次`);
        }
        body.append(button('全站评论', () => comments()), button('站点设置', siteMeta));
      },
    });
  });

  const release = run(async () => {
    const initial = await api('/api/build/status');
    openPanel({
      title: '构建发布',
      overlay: true,
      build(body) {
        const status = make('p', null, '');
        status.setAttribute('role', 'status');
        const outcome = make('p', null, '');
        outcome.setAttribute('role', 'status');
        const values = { label: '' };
        const history = make('div', 'smutek-list');
        const log = make('pre', 'smutek-workspace-log');
        const publish = button('发布当前保存内容', run(async () => {
          if (publish.disabled) return;
          if (hasUnsavedEdits()) throw Error('请先保存或取消当前编辑');
          publish.disabled = true;
          rollback.disabled = true;
          outcome.textContent = '正在构建本次发布…';
          try {
            const result = await api('/api/build', { method: 'POST', body: { label: values.label } });
            try { sessionStorage.removeItem('workspace-saved'); } catch { /* 发布结果仍由服务端确认 */ }
            outcome.textContent = `本次已发布 ${result.label || result.release}`;
          } catch (error) {
            outcome.textContent = error.message;
          } finally {
            const current = await api('/api/build/status');
            display(current);
          }
        }));
        const rollback = button('回滚至上一版本', run(async () => {
          if (!confirm('将公开站点回滚至上一版本？')) return;
          rollback.disabled = true;
          publish.disabled = true;
          try { await api('/api/build/rollback', { method: 'POST', body: {} }); }
          finally { display(await api('/api/build/status')); }
        }));
        const display = (data) => {
          status.textContent = data.building ? '正在构建…' : `当前版本 ${data.currentLabel || data.current || '暂无'} · ${data.status?.status || '尚未构建'}`;
          publish.disabled = data.building;
          rollback.disabled = data.building || (data.releases ?? []).findIndex((item) => item.current) >= (data.releases ?? []).length - 1 || !data.current;
          log.textContent = data.status?.log || '暂无日志';
          history.replaceChildren();
          for (const item of data.releases ?? []) addRow(history, item.label || item.name, make('small', null, item.current ? '当前版本' : item.name));
        };
        body.append(status, outcome);
        control(body, values, { key: 'label', type: 'text', label: '版本名称（可空）' });
        body.append(publish, rollback, button('刷新构建状态', run(async () => display(await api('/api/build/status')))), button('备份设置', backup), make('h3', null, '版本记录'), history, make('h3', null, '构建日志'), log);
        display(initial);
        const followBuild = async () => {
          if (!body.isConnected) return;
          try {
            const snapshot = await api('/api/build/status');
            if (!body.isConnected) return;
            display(snapshot);
            if (snapshot.building) setTimeout(followBuild, 1500);
          } catch (error) { if (body.isConnected) status.textContent = error.message; }
        };
        if (initial.building) setTimeout(followBuild, 1500);
      },
    });
  });

  const backup = run(async () => {
    const current = await api('/api/backup/config');
    const values = { remoteUrl: current.remoteUrl ?? '' };
    openPanel({ title: '备份设置', build(body) {
      control(body, values, { key: 'remoteUrl', type: 'text', label: '备份仓库地址' });
    }, save: () => api('/api/backup/config', { method: 'POST', body: values }) });
  });

  const siteMeta = run(async () => {
    const { meta } = await api('/api/manage/site-meta');
    openPanel({ title: '站点数据设置', build(body) {
      control(body, meta, { key: 'since', type: 'text', label: '开站日期（YYYY-MM-DD）' });
    }, save: async () => { await api('/api/manage/site-meta', { method: 'POST', body: meta }); markSaved(); } });
  });

  const entry = run(async (collection, id) => {
    const original = id ? (await api('/api/entry/' + collection + '?path=' + encodeURIComponent(id))).entry : null;
    const values = { ...original?.data, id: original?.id ?? '', body: original?.body ?? '', draft: original ? Boolean(original.data.draft) : true };
    const isPost = collection === 'posts';
    const fields = [
      { key: 'title', label: '标题', type: 'text' },
      { key: 'id', label: '路径（留空自动生成）', type: 'text' },
      { key: 'date', label: '日期（YYYY-MM-DD，可带时间）', type: 'text' },
      ...(isPost ? [
        { key: 'updated', label: '最后更新日期', type: 'text' },
        { key: 'description', label: '摘要', type: 'textarea' },
        { key: 'cover', label: '封面地址', type: 'media' },
        { key: 'categories', label: '分类（用逗号分隔）', type: 'text' },
      ] : [{ key: 'mood', label: '心情', type: 'text' }]),
      { key: 'tags', label: '标签（用逗号分隔）', type: 'text' },
      { key: 'draft', label: '草稿', type: 'boolean' },
    ];
    for (const key of ['categories', 'tags']) values[key] = asList(values[key]);
    const note = !isPost && id ? Array.from(document.querySelectorAll('[data-smutek-item]')).find((node) => node.dataset.smutekItem === `notes:${id}`) : null;
    const anchor = isPost && location.pathname.startsWith('/admin/edit/posts/') ? document.querySelector('.post-content') : note?.querySelector('.post-content');
    openPanel({
      title: (id ? '编辑' : '新增') + (isPost ? '文章' : '随笔'),
      anchor,
      onClose: () => { if (anchor) anchor.hidden = false; },
      build(body) {
        if (anchor) anchor.hidden = true;
        control(body, values, fields[0]);
        body.append(createDocumentEditor({
          make, button, api, upload, toast, value: values.body, onChange: (value) => { values.body = value; },
        }));
        const metadata = make('details');
        metadata.append(make('summary', null, '标题、路径及草稿设置'));
        metadata.open = !original;
        for (const field of fields.slice(1)) control(metadata, values, field);
        body.append(metadata);
      },
      save: async () => {
        const { id: proposedId, body, ...meta } = values;
        const fields = { ...meta };
        for (const key of ['categories', 'tags']) fields[key] = String(meta[key] ?? '').split(/[,，]/).map((part) => part.trim()).filter(Boolean);
        const saved = await api('/api/save/' + collection, {
          method: 'POST', body: { id: proposedId, originalId: original?.id, fields, body, revision: original?.revision },
        });
        markSaved();
        return { destination: isPost ? '/admin/edit/posts/' + encodeEntry(saved.id) + '/' : '/admin/edit/notes/' };
      },
    });
  });

  const trash = run(async (collection) => {
    const { items } = await api('/api/trash/' + collection);
    openPanel({
      title: '回收站',
      build(body) {
        if (!items.length) body.append(make('p', null, '回收站为空'));
        for (const item of items) addRow(body, item.title || item.id, button('恢复', run(async () => {
          await api('/api/trash/restore', { method: 'POST', body: { collection, file: item.file } });
          markSaved();
          location.reload();
        })));
      },
    });
  });

  const media = run(async () => {
    const { items } = await api('/api/media');
    openPanel({ title: '媒体', build(body) {
      const file = make('input');
      file.type = 'file';
      file.accept = 'image/*';
      file.setAttribute('aria-label', '上传图片');
      body.append(file, button('上传', run(async () => {
        if (!file.files[0]) return;
        await upload('/api/upload', file.files[0]);
        markSaved();
        location.reload();
      })));
      for (const item of items) {
        const name = item.name;
        const link = make('a', null, '查看');
        link.href = '/api/media/preview/' + encodeURIComponent(name);
        link.target = '_blank';
        link.rel = 'noopener';
        addRow(body, name, link, button('复制地址', run(async () => {
          await navigator.clipboard.writeText(item.url);
          toast('已复制');
        })), button('查看引用', run(async () => {
          const result = await api('/api/media/references?name=' + encodeURIComponent(name));
          openPanel({ title: '媒体引用', build(panel) {
            const refs = result.references ?? result.items ?? [];
            for (const ref of refs) addRow(panel, ref.title || ref.path || ref.scope);
            if (!refs.length) panel.append(make('p', null, '没有找到引用'));
          } });
        })), button('删除', run(async () => {
          if (!confirm('删除该源媒体？')) return;
          await api('/api/media/delete', { method: 'POST', body: { name } });
          markSaved();
          media();
        })));
      }
    } });
  });

  const music = run(async () => {
    const { tracks } = await api('/api/manage/music');
    openPanel({ title: '歌单管理', build(body) {
      const file = make('input');
      file.type = 'file';
      file.accept = 'audio/*';
      file.setAttribute('aria-label', '上传音频');
      body.append(file, button('上传', run(async () => {
        if (!file.files[0]) return;
        await upload('/api/manage/music/upload', file.files[0]);
        markSaved();
        location.reload();
      })));
      const importUrl = make('input');
      importUrl.setAttribute('aria-label', '网易云音乐链接或 ID');
      body.append(importUrl, button('导入网易云音乐', run(async () => {
        await api('/api/manage/music/import-netease', { method: 'POST', body: { input: importUrl.value } });
        markSaved();
        music();
      })));
      for (const [index, track] of tracks.entries()) {
        const reorder = (offset) => run(async () => {
          const ids = tracks.map(({ id }) => id);
          const neighbour = index + offset;
          [ids[index], ids[neighbour]] = [ids[neighbour], ids[index]];
          await api('/api/manage/music/reorder', { method: 'POST', body: { ids } });
          markSaved();
          music();
        });
        const up = button('上移', reorder(-1));
        const down = button('下移', reorder(1));
        up.disabled = index === 0;
        down.disabled = index === tracks.length - 1;
        const row = addRow(body, track.title, up, down, button(track.enabled ? '下架' : '启用', run(async () => {
          await api('/api/manage/music/update', { method: 'POST', body: { id: track.id, enabled: !track.enabled } });
          markSaved();
          location.reload();
        })));
        row.append(button('修改曲目信息', () => {
          const fields = { title: track.title, artist: track.artist, cover: track.cover };
          openPanel({ title: '曲目信息', build(panel) {
            for (const [key, label] of [['title', '标题'], ['artist', '艺术家'], ['cover', '封面']]) {
              control(panel, fields, { key, label, type: key === 'cover' ? 'media' : 'text' });
            }
          }, save: async () => { await api('/api/manage/music/update', { method: 'POST', body: { id: track.id, ...fields } }); markSaved(); } });
        }), button('删除', run(async () => {
          if (!confirm('删除该曲目？')) return;
          await api('/api/manage/music/delete', { method: 'POST', body: { id: track.id } });
          markSaved();
          music();
        })));
        if (track.fileName) {
          const audio = make('audio');
          audio.controls = true;
          audio.preload = 'none';
          audio.src = '/api/manage/music-preview/file/' + encodeURIComponent(track.fileName);
          row.append(audio);
        }
      }
    } });
  });

  const comments = run(async (url = '') => {
    const result = await api('/api/manage/comments');
    openPanel({ title: '评论管理', build(body) {
      for (const item of (result.items ?? []).filter((entry) => !url || entry.url === url)) {
        const id = item.id ?? item._id;
        addRow(body, item.nick || '访客', make('small', null, item.commentMd || item.comment || ''), button(item.isSpam || item.status === 'hidden' ? '恢复' : '隐藏', run(async () => {
          await api('/api/manage/comments/status', { method: 'POST', body: { id, status: item.isSpam || item.status === 'hidden' ? 'visible' : 'hidden' } });
          comments(url);
        })), button('回复', () => {
          const values = { comment: '' };
          openPanel({ title: '回复评论', build: (panel) => control(panel, values, { key: 'comment', type: 'textarea', label: '回复内容' }),
            save: () => api('/api/manage/comments/reply', { method: 'POST', body: { id, comment: values.comment } }) });
        }));
      }
      const download = make('a', null, '导出评论');
      download.href = '/api/manage/comments/export';
      const file = make('input');
      file.type = 'file';
      file.accept = '.json,application/json';
      file.setAttribute('aria-label', '导入评论 JSON');
      body.append(download, file, button('导入评论', run(async () => {
        if (!file.files[0]) return;
        await api('/api/manage/comments/import', { method: 'POST', body: JSON.parse(await file.files[0].text()) });
        comments(url);
      })), button('评论设置', commentSettings));
    } });
  });

  const commentSettings = run(async () => {
    const data = await api('/api/manage/comments/settings');
    const values = { ...data.settings };
    openPanel({ title: '评论设置', build(body) {
      for (const [key, label] of [['enabled','开启评论'], ['showDevice','显示设备'], ['notifyOwner','通知站长'], ['notifyReply','通知回复']]) {
        control(body, values, { key, label, type: 'boolean' });
      }
      control(body, values, { key: 'pageSize', label: '每页条数', type: 'number' });
      control(body, values, { key: 'maxLength', label: '字数上限', type: 'number' });
      control(body, values, { key: 'placeholder', label: '输入提示', type: 'text' });
      body.append(button('通知设置', notifications));
    }, save: () => api('/api/manage/comments/settings', { method: 'POST', body: values }) });
  });

  const notifications = run(async () => {
    const { config } = await api('/api/manage/comments/notifications');
    const fields = [
      ['BLOGGER_EMAIL', '站长邮箱'], ['SITE_NAME', '站点名称'], ['SITE_URL', '站点地址'],
      ['SENDER_NAME', '发件人名称'], ['SENDER_EMAIL', '发件地址'], ['SMTP_HOST', 'SMTP 主机'],
      ['SMTP_SERVICE', 'SMTP 服务'], ['SMTP_PORT', 'SMTP 端口'], ['SMTP_SECURE', 'SMTP 加密（true / false）'],
      ['SMTP_USER', 'SMTP 账号'], ['PUSHOO_CHANNEL', '推送通道（serverchan 或留空）'],
    ];
    openPanel({ title: '评论通知设置', build(body) {
      for (const [key, label] of fields) control(body, config, { key, label, type: 'text' });
      for (const [key, label] of [['SMTP_PASS', 'SMTP 密码'], ['PUSHOO_TOKEN', '推送密钥']]) {
        const row = make('label', 'smutek-field');
        const input = make('input');
        input.type = 'password';
        input.autocomplete = 'new-password';
        input.placeholder = '留空保留已有配置';
        input.addEventListener('input', () => { config[key] = input.value; });
        row.append(make('span', null, label), input);
        body.append(row);
        control(body, config, { key: 'clear' + key, label: '清除' + label, type: 'boolean' });
      }
    }, save: () => api('/api/manage/comments/notifications', { method: 'POST', body: config }) });
  });

  return { dashboard, release, entry, trash, media, music, comments, commentSettings };
}
