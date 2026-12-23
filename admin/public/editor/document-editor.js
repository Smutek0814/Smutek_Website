const formats = [
  ['小标题', '## ', '', '标题', true],
  ['粗体', '**', '**', '粗体文字'],
  ['斜体', '*', '*', '斜体文字'],
  ['列表', '- ', '', '列表项', true],
  ['引用', '> ', '', '引用文字', true],
  ['链接', '[', '](https://)', '链接文字'],
  ['代码块', '```\n', '\n```', '代码', true],
];

export function createDocumentEditor({ make, button, value, onChange, api, upload, toast }) {
  const root = make('section', 'workspace-document');
  root.setAttribute('aria-label', '文档编辑器');
  const toolbar = make('div', 'workspace-document__toolbar');
  const input = make('textarea', 'workspace-document__input');
  input.setAttribute('aria-label', '正文（Markdown）');
  input.value = value || '';
  const changed = () => input.dispatchEvent(new Event('input', { bubbles: true }));
  input.addEventListener('input', () => onChange(input.value));
  const insert = (prefix, suffix, placeholder, block = false, range) => {
    const [start, end] = range ?? [input.selectionStart, input.selectionEnd];
    const text = input.value.slice(start, end) || placeholder;
    const before = block && start > 0 && input.value[start - 1] !== '\n' ? '\n' : '';
    const after = block && end < input.value.length && input.value[end] !== '\n' ? '\n' : '';
    input.setRangeText(before + prefix + text + suffix + after, start, end);
    input.focus();
    const caret = start + before.length + prefix.length;
    input.setSelectionRange(caret, caret + text.length);
    changed();
  };
  for (const [name, ...format] of formats) toolbar.append(button(name, () => insert(...format)));
  const picker = (label, accept, useFile) => {
    const file = make('input');
    file.type = 'file';
    file.accept = accept;
    file.hidden = true;
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      try { await useFile(file.files[0]); } catch (error) { toast(error.message, true); }
      finally { file.value = ''; }
    });
    root.append(file);
    toolbar.append(button(label, () => file.click()));
  };
  picker('插入图片', 'image/*', async (file) => {
    const captured = input.value;
    const range = [input.selectionStart, input.selectionEnd];
    const { url } = await upload('/api/upload', file);
    insert('![', '](' + url + ')', '图片说明', true, input.value === captured ? range : undefined);
  });
  picker('导入 Markdown', '.md,.markdown,text/markdown', async (file) => {
    if (input.value && !confirm('用选定文件替换当前正文？')) return;
    const captured = input.value;
    const result = await api('/api/import/markdown', { method: 'POST', body: { filename: file.name, markdown: await file.text() } });
    if (input.value !== captured) throw Error('正文已经修改，请重新导入');
    input.value = result.body;
    changed();
  });
  const frame = make('iframe', 'workspace-document__preview');
  frame.title = 'Markdown 预览';
  frame.setAttribute('sandbox', '');
  frame.hidden = true;
  const formatButtons = Array.from(toolbar.children);
  const preview = button('预览正文', async () => {
    if (!frame.hidden) {
      frame.hidden = true;
      input.hidden = false;
      formatButtons.forEach((control) => { control.disabled = false; });
      preview.textContent = '预览正文';
      preview.setAttribute('aria-pressed', 'false');
      input.focus();
      return;
    }
    preview.disabled = true;
    try {
      const captured = input.value;
      const { html } = await api('/api/preview', { method: 'POST', body: { markdown: captured } });
      if (input.value !== captured) return;
      const styles = [...document.querySelectorAll('link[rel="stylesheet"]')]
        .map((link) => link.getAttribute('href'))
        .filter((href) => href?.startsWith('/_editor-assets/') && /^[a-zA-Z0-9._-]+\.css$/.test(href.split('/').at(-1)));
      frame.srcdoc = '<!doctype html><meta charset="utf-8">' +
        styles.map((href) => '<link rel="stylesheet" href="' + encodeURI(href).replaceAll('"', '%22') + '">').join('') +
        '<main class="post-content">' + html + '</main>';
      input.hidden = true;
      frame.hidden = false;
      formatButtons.forEach((control) => { control.disabled = true; });
      preview.textContent = '返回写作';
      preview.setAttribute('aria-pressed', 'true');
    } catch (error) { toast(error.message, true); }
    finally { preview.disabled = false; }
  });
  preview.setAttribute('aria-pressed', 'false');
  toolbar.append(preview);
  root.prepend(toolbar, input, frame);
  return root;
}
