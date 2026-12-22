// 构建编排：先运行 `astro build`，再原子化地发布构建产物，确保线上站点永远
// 不会返回构建到一半的页面。
//
// 这里产生的目录结构：
//   .build-lock/workspace/dist/   固定输入副本的 Astro 构建产物
//   releases/<ts>/      已发布的快照
//   current  -> releases/<ts>   nginx 对外提供服务的目录
//
// 成功时，副本的 dist/ 会被重命名为 releases/<ts>，`current` 链接在一步原子操作中
// 完成切换（Windows junction 用两次重命名，存在短暂空窗）。失败时尝试恢复旧链接。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { ROOT } from './env.mjs';
import { logWarn } from './log.mjs';
import { createReleaseInput, completeReleaseInput } from './release-input.mjs';
import { normalizeReleaseLabel, readReleaseLabel, writeReleaseLabel } from './release-label.mjs';
import { drainManagedWrites } from './managed-writes.mjs';

const RELEASES_DIR = path.join(ROOT, 'releases');
const CURRENT = path.join(ROOT, 'current');
const DIST = path.join(ROOT, 'dist');
const LOCK_DIR = path.join(ROOT, '.build-lock');
const STATUS_FILE = path.join(RELEASES_DIR, '.last-build.json');
const KEEP_RELEASES = 5;
const LOG_LIMIT = 200_000; // 最多保留约 200KB 的构建输出

const rmrf = (p) => {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch {
    /* 忽略 */
  }
};

// Windows 上索引器、杀毒软件可能在构建刚结束时短暂占用产物目录。
// 仅重试同一次原子移动；不复制文件，不在移动成功前切换线上链接。
async function moveBuildOutput(releaseDir, source = DIST) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(source, releaseDir);
      return;
    } catch (err) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code) || attempt >= 5) {
        throw err;
      }
      await delay(50 * 2 ** attempt);
    }
  }
}

// 保留内容清单作为删除提示；正式构建始终使用无缓存的独立副本，
// 不读取 Astro 内部缓存格式，也不清理正在运行的开发服务器缓存。
const CONTENT_MANIFEST = path.join(ROOT, '.content-build-manifest.json');

function listContentFiles() {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(path.join(ROOT, 'src', 'content', 'posts'));
  walk(path.join(ROOT, 'src', 'content', 'notes'));
  return out.sort();
}

// 如果上次构建所见的内容文件此后被删除，则返回 true。
export function contentWasDeletedSinceLastBuild(manifestPath = CONTENT_MANIFEST) {
  if (!fs.existsSync(manifestPath)) return false;
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return false;
  }
  if (!Array.isArray(manifest)) return false;
  return manifest.some((rel) => {
    if (typeof rel !== 'string') return false;
    return !fs.existsSync(path.join(ROOT, rel));
  });
}

function writeContentManifest() {
  try {
    const tmp = CONTENT_MANIFEST + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(listContentFiles(), null, 2), 'utf8');
    fs.renameSync(tmp, CONTENT_MANIFEST);
  } catch (err) {
    logWarn('内容构建清单写入失败', err);
  }
}

// 后台写入口、状态查询与真正取锁共用判定。查询不删除磁盘文件。
function lockState() {
  const stat = fs.lstatSync(LOCK_DIR, { throwIfNoEntry: false });
  if (!stat) return 'free';
  if (!stat.isDirectory() || Date.now() - stat.mtimeMs <= 15 * 60 * 1000) return 'busy';
  try {
    const pid = Number(fs.readFileSync(path.join(LOCK_DIR, 'pid'), 'utf8'));
    if (Number.isSafeInteger(pid) && pid > 0) {
      process.kill(pid, 0);
      return 'busy';
    }
  } catch (error) {
    if (!['ENOENT', 'ESRCH'].includes(error.code)) return 'busy';
  }
  return 'stale';
}

function acquireLock() {
  // 仅尝试一次过期恢复。清理失败直接报告文件系统错误，避免递归重试。
  if (lockState() === 'stale') fs.rmSync(LOCK_DIR, { recursive: true, force: true });
  try {
    fs.mkdirSync(LOCK_DIR);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('已有构建正在进行中，请稍候再试。');
    throw error;
  }
  try {
    fs.writeFileSync(path.join(LOCK_DIR, 'pid'), String(process.pid));
  } catch (error) {
    releaseLock();
    throw error;
  }
}

function releaseLock() {
  try {
    fs.rmSync(LOCK_DIR, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    logWarn('清理构建锁失败', error);
    try { fs.rmSync(path.join(LOCK_DIR, 'pid'), { force: true }); }
    catch (err) { logWarn('清理构建锁属主失败', err); }
  }
}

// 剥离 ANSI 转义序列（颜色 / 光标 / 窗口标题等控制符）：astro、npm 往管道输出
// 时会带上这些序列，原样存进日志后在后台 <pre> 里就显示成乱码。覆盖 CSI、
// OSC、字符集指定（如 ESC ( B）与单字符转义几种形式。
// eslint-disable-next-line no-control-regex -- 剥离 ANSI 控制序列必然匹配控制字符
const ANSI_RE = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[()][0-9A-Za-z@-~]|[@-Z\\-_])/g;

export function stripAnsi(text) {
  return String(text ?? '').replace(ANSI_RE, '');
}

export function runCommand(command, args, { cwd = ROOT, env: extraEnv = {} } = {}) {
  return new Promise((resolve) => {
    // shell：npm 在 Windows 上是 .cmd 文件，Node 的 spawn 不借助 shell 无法
    // 运行 .cmd（报 EINVAL）。这里的命令是固定字符串（不含用户输入），因此
    // 使用 shell 不会引入注入风险，在 Linux 上也能正常工作。
    // 中文 Windows 的 cmd.exe 自身消息按 OEM 代码页（GBK）编码，先用 chcp
    // 切到 UTF-8，避免 cmd 的报错以 GBK 字节混进日志（其余输出本来就是 UTF-8）。
    const isWin = process.platform === 'win32';
    // FORCE_COLOR / NO_COLOR 让构建工具尽量别输出颜色，转义序列再由 stripAnsi 兜底。
    const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...extraEnv };
    const child = isWin
      ? spawn('cmd.exe', ['/d', '/s', '/c', `chcp 65001>nul&& ${command} ${args.join(' ')}`], {
          cwd,
          env,
          windowsHide: true,
        })
      : spawn(command, args, { cwd, env, shell: true, windowsHide: true });

    // 收集原始字节，结束时整体解码：转义序列可能跨 chunk 边界，逐块 toString
    // 会留下半截转义码。构建输出仅几百 KB，无需流式处理。
    const chunks = [];
    let size = 0;
    const append = (chunk) => {
      chunks.push(chunk);
      size += chunk.length;
      while (size > LOG_LIMIT * 2 && chunks.length > 1) {
        size -= chunks[0].length;
        chunks.shift();
      }
    };
    const decode = () =>
      stripAnsi(Buffer.concat(chunks).toString('utf8')).slice(-LOG_LIMIT);

    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', (err) => resolve({ code: -1, output: decode() + `\n${err.message}` }));
    child.on('close', (code) => resolve({ code, output: decode() }));
  });
}

// lstat 检查链接本身：existsSync 会跟随目标，搬迁后失效的 junction 会被误判为不存在。
// 这里只允许移除链接，绝不递归删除占用保留名称的真实目录。
function removeReleaseLink(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isSymbolicLink()) throw new Error(`${path.basename(file)} 不是发布链接，请先检查该路径。`);
  fs.unlinkSync(file);
}

// 搬迁后的 current 可能是实体目录。先准备新链接，切换时直接备份原目录，
// 无需猜测它对应哪次历史发布；切换失败时恢复原件。
function publish(releaseDir) {
  const currentStat = fs.lstatSync(CURRENT, { throwIfNoEntry: false });
  const legacy = currentStat?.isDirectory();
  if (currentStat && !legacy && !currentStat.isSymbolicLink()) {
    throw new Error('current 不是目录或发布链接，请先检查该路径。');
  }
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  const target = process.platform === 'win32' ? releaseDir : path.relative(ROOT, releaseDir);
  const tmpLink = path.join(ROOT, '.current-tmp');
  removeReleaseLink(tmpLink);
  fs.symlinkSync(target, tmpLink, type);
  try {
    if (legacy || process.platform === 'win32') {
      // Windows 的 rename 无法替换已存在的目录链接：把旧链接先改名挪开
      // （而非删除），再把新链接改名到位——两次 rename 之间的窗口只有
      // 「链接缺失」而不是「已删除且未就位」，且旧链接改名失败可立即恢复。
      const backupLink = legacy
        ? path.join(ROOT, `current.legacy-${new Date().toISOString().replace(/[:.]/g, '-')}`)
        : path.join(ROOT, '.current-old');
      if (!legacy) removeReleaseLink(backupLink);
      let moved = false;
      try {
        if (currentStat) {
          fs.renameSync(CURRENT, backupLink);
          moved = true;
        }
        fs.renameSync(tmpLink, CURRENT);
      } catch (err) {
        // 切换失败时把旧链接挪回来，保证线上目录始终存在。
        if (moved) {
          try {
            fs.renameSync(backupLink, CURRENT);
          } catch (restoreError) {
            logWarn(`恢复原发布失败，原件保留在 ${backupLink}`, restoreError);
          }
        }
        throw err;
      }
      if (legacy) return;
      // 新链接已经生效，旧链接清理失败不能再将本次发布报告为失败。
      try { removeReleaseLink(backupLink); }
      catch (error) { logWarn('清理旧发布链接失败', error); }
      return;
    }
    fs.renameSync(tmpLink, CURRENT);
  } finally {
    removeReleaseLink(tmpLink);
  }
}

function listReleases() {
  if (!fs.existsSync(RELEASES_DIR)) return [];
  return fs
    .readdirSync(RELEASES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

function pruneReleases() {
  const releases = listReleases();
  const currentName = currentRelease();
  const excess = releases.slice(0, Math.max(0, releases.length - KEEP_RELEASES));
  for (const name of excess) {
    if (name === currentName) continue;
    rmrf(path.join(RELEASES_DIR, name));
  }
}

export function currentRelease() {
  try {
    return path.basename(fs.realpathSync(CURRENT));
  } catch {
    return null;
  }
}

function writeStatus(status) {
  try {
    fs.mkdirSync(RELEASES_DIR, { recursive: true });
    // 与 store.mjs 一致走临时文件 + 原子重命名，避免崩溃时留下半截 JSON。
    const tmp = `${STATUS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(status, null, 2), 'utf8');
    fs.renameSync(tmp, STATUS_FILE);
  } catch (err) {
    logWarn('构建状态写入失败', err);
  }
}

export function lastBuildStatus() {
  try {
    return JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export function isBuilding() {
  return lockState() === 'busy';
}

// 构建并发布站点。Promise 以 { ok, log, release, message } 兑现。
export async function buildAndPublish({ label: requestedLabel } = {}) {
  const label = normalizeReleaseLabel(requestedLabel);
  acquireLock();
  const startedAt = new Date().toISOString();
  writeStatus({ status: 'building', startedAt });
  try {
    await drainManagedWrites();
    const { commentService } = await import('./comment-service.mjs');
    const commentSnapshot = await commentService.snapshot();
    const workspace = createReleaseInput(commentSnapshot);
    // 子进程只读固定副本，.env 已在父进程加载，不把原数据目录传给构建。
    const options = { cwd: workspace, env: {
      BLOG_DATA_DIR: path.join(workspace, 'data'), BLOG_RELEASE_BUILD: 'true',
    } };
    const prepared = await runCommand('node', ['scripts/prepare-release.mjs'], options);
    const built = prepared.code === 0 ? await runCommand('npm', ['run', 'build'], options) : { code: prepared.code, output: '' };
    const { code } = built;
    const output = `${prepared.output}\n${built.output}`;
    // 每次都在无缓存的新副本构建，删除无需再清理正在开发使用的共享缓存。
    const cacheRebuilt = contentWasDeletedSinceLastBuild();

    if (code !== 0) {
      const status = {
        status: 'failed',
        startedAt,
        finishedAt: new Date().toISOString(),
        exitCode: code,
        log: output,
      };
      writeStatus(status);
      return { ok: false, log: output, release: currentRelease(), message: '构建失败，线上站点保持原样。' };
    }

    if (!fs.existsSync(path.join(workspace, 'dist'))) {
      const status = { status: 'failed', startedAt, finishedAt: new Date().toISOString(), log: output + '\n未找到构建产物 dist/。' };
      writeStatus(status);
      return { ok: false, log: output, release: currentRelease(), message: '构建未产出 dist/ 目录。' };
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const releaseDir = path.join(RELEASES_DIR, stamp);
    fs.mkdirSync(RELEASES_DIR, { recursive: true });
    const outputDir = completeReleaseInput(workspace);
    if (!fs.statSync(path.join(outputDir, 'index.html'), { throwIfNoEntry: false })?.isFile()) {
      throw Error('构建产物缺少首页，未发布。');
    }
    writeReleaseLabel(outputDir, label);
    await moveBuildOutput(releaseDir, outputDir);
    try {
      publish(releaseDir);
    } catch (error) {
      // 切换失败的产物不能成为下一次回滚的候选版本。
      if (currentRelease() !== stamp) rmrf(releaseDir);
      throw error;
    }
    try { pruneReleases(); }
    catch (error) { logWarn('清理历史版本失败', error); }

    const status = {
      status: 'success',
      startedAt,
      finishedAt: new Date().toISOString(),
      release: stamp,
      label: label || stamp,
      log: output,
    };
    writeStatus(status);
    writeContentManifest();
    const cacheNote = cacheRebuilt
      ? '（已在独立副本重建，删除的内容不会进入本次发布）'
      : '';

    // 发布成功后自动把个人数据备份到私人仓库（全程使用系统临时目录，本地
    // 不留备份缓存）。备份失败绝不影响本次发布的成败，只在日志里说明原因；
    // 推送失败则该次备份作废，下次发布会自动重试。
    // 延迟导入：避免与 backup.mjs 形成顶层循环依赖。
    let backup = null;
    try {
      const { runBackup } = await import('./backup.mjs');
      backup = await runBackup(stamp);
    } catch (err) {
      backup = { ok: false, pushed: false, summary: `备份流程异常：${err?.message || err}` };
    }
    status.backup = { ok: backup.ok, pushed: !!backup.pushed, summary: backup.summary };
    status.log = `${output}\n\n—— 数据备份 ——\n${backup.summary}`;
    writeStatus(status);

    return {
      ok: true,
      log: status.log,
      release: stamp,
      label: label || stamp,
      cacheRebuilt,
      backup,
      message: `构建成功并已发布：${label || stamp}。${cacheNote}数据备份：${backup.ok ? backup.summary : '失败（详见日志）。'}`,
    };
  } catch (err) {
    writeStatus({
      status: 'failed', startedAt, finishedAt: new Date().toISOString(),
      release: currentRelease(), log: String(err?.message || err),
    });
    throw err;
  } finally {
    releaseLock();
  }
}

// 把 `current` 重新指向上一个版本。返回回滚到的版本。
export function rollback() {
  acquireLock();
  try {
    const releases = listReleases();
    const currentName = currentRelease();
    const idx = releases.indexOf(currentName);
    if (idx <= 0) throw new Error('没有更早的版本可回滚。');
    const target = releases[idx - 1];
    if (!fs.statSync(path.join(RELEASES_DIR, target, 'index.html'), { throwIfNoEntry: false })?.isFile()) {
      throw Error('回滚版本缺少首页，未切换。');
    }
    publish(path.join(RELEASES_DIR, target));
    return target;
  } finally {
    releaseLock();
  }
}

export function releasesInfo() {
  const currentName = currentRelease();
  return listReleases()
    .map((name) => ({ name, label: readReleaseLabel(path.join(RELEASES_DIR, name), name), current: name === currentName }))
    .reverse();
}
