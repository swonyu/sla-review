import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { appendFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Client } from 'pg';
import { interruptible } from '../../../scripts/interrupt.js';

const exec = promisify(execFile);

export async function withServer(
  count: number,
  run: (clients: Client[], signal: AbortSignal) => Promise<void>,
) {
  if (process.platform === 'win32')
    throw new Error('Use a Unix host with PostgreSQL server tools.');
  // pg reads some settings at import time. This is a standalone test process.
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('PG') || key === 'NODE_PG_FORCE_NATIVE') delete process.env[key];
  }
  const { Client } = await import('pg');

  await interruptible(async (signal) => {
    const dir = await mkdtemp(resolve(tmpdir(), 'sla-pg-'));
    const data = join(dir, 'data');
    const options = {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, LC_ALL: 'C', TZ: 'UTC' },
    };
    const control = (...args: string[]) =>
      exec('pg_ctl', ['-D', 'data', '-w', '-t', '30', ...args], options);
    try {
      assert.equal((await stat(dir)).mode & 0o777, 0o700);
      // Leave room for the terminating byte on platforms with 104-byte socket paths.
      if (Buffer.byteLength(join(data, '.s.PGSQL.5432')) >= 104)
        throw new Error('Set a shorter TMPDIR for the PostgreSQL Unix socket.');
      await exec(
        'initdb',
        [
          '-D',
          'data',
          '-U',
          'sample',
          '-E',
          'UTF8',
          '--locale=C',
          '--auth-local=trust',
          '--auth-host=reject',
          '--no-sync',
        ],
        options,
      );
      // PostgreSQL runs in its data directory. Keep its socket there and disable TCP.
      await appendFile(
        join(data, 'postgresql.conf'),
        `
listen_addresses = ''
unix_socket_directories = '.'
unix_socket_permissions = 0700
port = 5432
`,
      );
      signal.throwIfAborted();
      await control('-l', 'server.log', 'start');
      const clients = Array.from(
        { length: count },
        () =>
          new Client({
            host: data,
            port: 5432,
            user: 'sample',
            database: 'postgres',
            connectionTimeoutMillis: 5000,
            statement_timeout: 10000,
          }),
      );
      try {
        const pids = new Set<number>();
        let disconnected: Error | undefined;
        for (const client of clients) {
          signal.throwIfAborted();
          client.on('error', (error) => {
            disconnected = error;
          });
          await client.connect();
          const {
            rows: [session],
          } = await client.query<{ pid: number; listen: string }>(
            "SELECT pg_backend_pid() AS pid, current_setting('listen_addresses') AS listen",
          );
          assert.equal(session.listen, '');
          pids.add(session.pid);
        }
        assert.equal(pids.size, count);
        await run(clients, signal);
        if (disconnected) throw disconnected;
      } finally {
        await Promise.all(clients.map((client) => client.end()));
      }
    } finally {
      // If the server cannot be stopped, preserve its files for recovery.
      if (existsSync(join(data, 'postmaster.pid'))) await control('-m', 'fast', 'stop');
      await rm(dir, { recursive: true, force: true });
    }
  });
}
