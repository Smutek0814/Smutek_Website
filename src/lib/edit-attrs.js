// 给可编辑元素生成统一的数据属性。路径必须与 src/lib/edit-schema.js 对应。
export function editAttrs(path, kind) {
  const attrs = { 'data-akiro-edit': path };
  if (kind) attrs['data-akiro-edit-kind'] = kind;
  return attrs;
}

export function itemAttrs(scope, id) {
  return { 'data-akiro-item': `${scope}:${id}` };
}

export function sectionAttrs(id) {
  return { 'data-akiro-section': id };
}
