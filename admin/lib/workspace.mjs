import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './env.mjs';
import { listEntries } from './content.mjs';

const entrypoint = path.join(ROOT, '.editor-dist/server/entry.mjs');

export function editorArtifactExists() {
  return fs.existsSync(entrypoint);
}

function liveEntries(collection) {
  return listEntries(collection).map((entry) => {
    const data = { ...entry.data };
    for (const key of ['date', 'updated']) {
      if (!data[key]) continue;
      const date = new Date(data[key]);
      if (Number.isNaN(date.getTime())) delete data[key];
      else data[key] = date;
    }
    for (const key of ['categories', 'tags', 'keywords', 'ai']) {
      if (data[key] != null) data[key] = [].concat(data[key]).map(String);
    }
    return { id: entry.id, data, body: entry.body, collection };
  }).filter((entry) => collection !== 'notes' || entry.data.date);
}

let handler;
export async function renderWorkspace(req, res, next, management = undefined) {
  if (!editorArtifactExists()) {
    return res.status(503).type('text/plain').send('编辑工作区尚未构建。请运行 npm run build:editor。');
  }
  handler ??= import(pathToFileURL(entrypoint).href).then((module) => module.handler).catch((error) => {
    handler = undefined;
    throw error;
  });
  res.set('Cache-Control', 'private, no-store');
  return (await handler)(req, res, (error) => {
    if (error) return next(error);
    if (!res.headersSent) res.status(404).type('text/plain').send('未找到后台页面。');
  }, { workspace: { entries: liveEntries, management } });
}
