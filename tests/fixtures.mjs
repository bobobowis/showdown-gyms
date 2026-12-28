// Tests run on tests/fixtures/content (a small fixed set of regions, teams and a starter team), never on the live
// content/ the author edits, so they pass whatever content/ holds, including no regions at all.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const FIXTURE_CONTENT = `${ROOT}/tests/fixtures/content`;

/** Copies the fixture content to a fresh temp dir: { tmp, contentDir, outFile }. Remove `tmp` when done. */
export function fixtureCopy(prefix = 'mgc-') {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const contentDir = path.join(tmp, 'content');
  fs.cpSync(FIXTURE_CONTENT, contentDir, { recursive: true });
  return { tmp, contentDir, outFile: path.join(tmp, 'content.json') };
}

/** Starts `scripts/admin.mjs` on the given content copy (port 0); resolves { server, base } once it listens. */
export async function startAdmin({ contentDir, outFile }) {
  const server = spawn(process.execPath, ['scripts/admin.mjs'], {
    cwd: ROOT, env: { ...process.env, PORT: '0', CONTENT_DIR: contentDir, OUT_FILE: outFile }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const base = await new Promise((resolve, reject) => {
    let buf = '';
    server.stdout.on('data', d => { buf += d; const m = /admin: (http:\/\/127\.0\.0\.1:\d+)\/admin/.exec(buf); if (m) resolve(`${m[1]}/`); });
    server.on('exit', code => reject(new Error(`admin server exited ${code}`)));
    setTimeout(() => reject(new Error('admin server did not start')), 60000);
  });
  return { server, base };
}
