import { execFileSync, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';

// Snapshot source only. Never copy personal environment values or emulator data.
const source = process.cwd();
const target = await mkdtemp(join(tmpdir(), 'iterday-performance-'));
const files = execFileSync('git', ['ls-files', '-c', '-o', '--exclude-standard', '-z'], {
  cwd: source,
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);
try {
  for (const name of new Set(files)) {
    if (name.startsWith('.env') && name !== '.env.example') continue;
    let content;
    try {
      content = await readFile(join(source, name));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (/\.(ts|tsx|js|mjs|json)$/.test(name))
      content = Buffer.from(
        content
          .toString()
          .replaceAll('8080', '8280')
          .replaceAll('9099', '9299')
          .replaceAll('demo-iterday', 'demo-iterday-performance'),
      );
    const output = join(target, name);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, content);
  }
  await symlink(resolve('node_modules'), join(target, 'node_modules'), 'dir');
  const code = await new Promise((done, fail) => {
    const child = spawn(process.execPath, ['scripts/emulators.mjs', 'performance'], {
      cwd: target,
      stdio: 'inherit',
      env: { ...process.env, ITERDAY_PERFORMANCE_ISOLATED: '1' },
    });
    const stop = () => child.kill('SIGINT');
    process.once('SIGINT', stop);
    child.once('error', fail);
    child.once('exit', (code) => {
      process.removeListener('SIGINT', stop);
      done(code ?? 1);
    });
  });
  const report = resolve('.cache/performance', new Date().toISOString().replaceAll(':', '-'));
  await mkdir(report, { recursive: true });
  for (const name of [
    'performance-results',
    'test-results',
    'firebase-debug.log',
    'firestore-debug.log',
  ]) {
    try {
      await cp(join(target, name), join(report, name), { recursive: true });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  console.log(`Performance evidence: ${report}`);
  process.exitCode = code;
} finally {
  await rm(target, { recursive: true, force: true });
}
