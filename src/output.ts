import { lstatSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { win32 as path } from 'node:path';
import { render } from './report.ts';
import type { Inspection } from './model.ts';

// The Windows collector checks the drive type before this function is called.
function ensureLocalFolder(folder: string) {
  const root = path.parse(folder).root;
  if (!/^[A-Z]:\\$/i.test(root)) throw new Error('Local path required');
  let current = root;
  for (const part of folder.slice(root.length).split('\\').filter(Boolean)) {
    if (/[:*?"<>|\x00-\x1f]|[. ]$/.test(part) || /^(CON|AUX|PRN|NUL|COM\d|LPT\d)(\.|$)/i.test(part)) {
      throw new Error('Invalid directory name');
    }
    current = path.join(current, part);
    if (!lstatSync(current, { throwIfNoEntry: false })) mkdirSync(current);
    const entry = lstatSync(current);
    if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Unsafe output directory');
  }
}

export function save(folder: string, report: Inspection): string {
  const reports = {
    'report.zh-CN.txt': '\uFEFF' + render(report, 'zh'),
    'report.en.txt': '\uFEFF' + render(report, 'en'),
    'inspection.json': JSON.stringify(report, null, 2) + '\n'
  };
  try {
    ensureLocalFolder(folder);
    const stamp = report.snapshot.startedAt.replace(/[:.]/g, '-');
    const run = mkdtempSync(path.join(folder, '.partial-'));
    const completed = path.join(folder, `inspection-${stamp}-${path.basename(run).slice(-6)}`);
    for (const [name, content] of Object.entries(reports)) {
      writeFileSync(path.join(run, name), content, { encoding: 'utf8', flag: 'wx' });
    }
    // Publish the directory as a unit. A partial write never looks like a finished report.
    renameSync(run, completed);
    return completed;
  } catch {
    throw new Error('Cannot save reports. Choose a writable local folder without links. / 请使用有写入权限且不含链接的本地目录。');
  }
}
