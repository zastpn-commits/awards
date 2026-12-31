import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(process.cwd());
const distDir = join(root, 'dist');
const commitMsg = process.argv.slice(2).join(' ').trim() || 'Update awards registry';

function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, {
    stdio: 'inherit',
    cwd: opts.cwd ?? root,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
  });
}

function hasStagedChanges(cwd = root) {
  try {
    execFileSync('git', ['diff', '--cached', '--quiet'], { cwd });
    return false;
  } catch {
    return true;
  }
}

function hasBranch(name) {
  try {
    execFileSync('git', ['rev-parse', '--verify', name], { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// 1. Build Astro static site
run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build']);

// Guard: never publish CNAME from sub-repo
const cnameInDist = join(distDir, 'CNAME');
if (existsSync(cnameInDist)) {
  rmSync(cnameInDist, { force: true });
}

// 2. Commit source changes on main (if any)
run('git', ['add', '-A']);
if (hasStagedChanges(root)) {
  run('git', ['commit', '-m', commitMsg]);
}

// 3. Sync dist/ to gh-pages via temporary worktree
const wt = mkdtempSync(join(tmpdir(), 'awards-gh-pages-'));
try {
  if (hasBranch('gh-pages')) {
    run('git', ['worktree', 'add', wt, 'gh-pages']);
  } else {
    run('git', ['worktree', 'add', '--orphan', '-b', 'gh-pages', wt]);
  }

  for (const entry of readdirSync(wt)) {
    if (entry === '.git') continue;
    rmSync(join(wt, entry), { recursive: true, force: true });
  }

  cpSync(distDir, wt, { recursive: true });
  if (existsSync(join(distDir, '.nojekyll'))) {
    cpSync(join(distDir, '.nojekyll'), join(wt, '.nojekyll'));
  }

  run('git', ['add', '-A'], { cwd: wt });
  if (hasStagedChanges(wt)) {
    run('git', ['commit', '-m', `Deploy: ${commitMsg}`], { cwd: wt });
  }
} finally {
  try {
    run('git', ['worktree', 'remove', '--force', wt]);
  } catch {
    rmSync(wt, { recursive: true, force: true });
  }
}

// 4. Push both branches
run('git', ['push', 'origin', 'main']);
run('git', ['push', 'origin', 'gh-pages']);
