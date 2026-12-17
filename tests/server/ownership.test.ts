import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../src/server/app.js';

test('one server owns the data directory across aliases and processes until it closes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'sla-owner-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dataDir = join(root, 'data');
  const alias = join(root, 'alias');
  const first = await createApp({ dataDir });
  try {
    await symlink(dataDir, alias, 'junction');
    await assert.rejects(createApp({ dataDir: alias }), /SLA_DATA_DIR is in use/);
    const other = spawnSync(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], {
      env: { ...process.env, PORT: '0', SLA_DATA_DIR: alias },
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(other.status, 1, other.stderr);
    assert.match(other.stderr, /SLA_DATA_DIR is in use/);
    assert.equal(other.stdout, '');
  } finally {
    await first.close();
  }
  const reopened = await createApp({ dataDir: alias });
  await reopened.close();
});
