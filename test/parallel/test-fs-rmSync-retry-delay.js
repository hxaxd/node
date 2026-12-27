'use strict';
const common = require('../common');
const tmpdir = require('../common/tmpdir');
const { spawnSyncAndExitWithoutError } = require('../common/child_process');
const assert = require('node:assert');
const fs = require('node:fs');

if (common.isWindows) common.skip('requires a POSIX file descriptor limit');

if (process.argv[2] !== 'child') {
  tmpdir.refresh();
  fs.writeFileSync(tmpdir.resolve('file'), '');
  spawnSyncAndExitWithoutError('/bin/sh', [
    '-c', 'ulimit -n 128 && exec "$0" "$@"',
    process.execPath, __filename, 'child', tmpdir.path,
  ], { timeout: common.platformTimeout(10000) });
  return;
}

// With no descriptors left, opening the directory for removal fails with
// EMFILE on every attempt. Only the child process has a reduced limit.
const dir = process.argv[3];
const fds = [];
try {
  assert.throws(() => {
    for (let i = 0; i < 128; i++)
      fds.push(fs.openSync(__filename, 'r'));
  }, { code: 'EMFILE' });

  const start = performance.now();
  assert.throws(() => fs.rmSync(dir, {
    recursive: true, maxRetries: 3, retryDelay: 100,
  }), { syscall: 'rm', path: dir });
  // Three retries wait 100 + 200 + 300 ms.
  assert.ok(performance.now() - start >= 600);

  // With no retry left, even a delay longer than the timeout must not block.
  assert.throws(() => fs.rmSync(dir, {
    recursive: true, maxRetries: 0, retryDelay: 120000,
  }), { syscall: 'rm', path: dir });
} finally {
  for (const fd of fds) fs.closeSync(fd);
}

// Once the descriptors are available, even the largest valid retry count
// must allow the initial attempt.
fs.rmSync(dir, { recursive: true, maxRetries: 0xffffffff });
assert.ok(!fs.existsSync(dir));
