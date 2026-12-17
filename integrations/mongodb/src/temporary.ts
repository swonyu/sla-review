import { interruptible } from '../../../scripts/interrupt.js';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { MongoClient, type Db } from 'mongodb';

// Only connect to the port reported by our own child. A running local service,
// an environment connection string or an existing data directory is never used.
export async function withTemporaryServer<T>(
  run: (db: Db, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  return interruptible(async (signal) => {
    const directory = await mkdtemp(join(tmpdir(), 'sla-mongo-'));
    try {
      signal.throwIfAborted();
      return await runInstance(directory, run, signal);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

async function runInstance<T>(
  directory: string,
  run: (db: Db, signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
) {
  const child = spawn(
    'mongod',
    [
      '--dbpath',
      directory,
      '--bind_ip',
      '127.0.0.1',
      '--port',
      '0',
      '--nounixsocket',
      '--wiredTigerCacheSizeGB',
      '0.25',
      '--setParameter',
      'diagnosticDataCollectionEnabled=false',
    ],
    {
      env: { PATH: process.env.PATH, HOME: directory, TMPDIR: directory },
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  );
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  const lines = createInterface({ input: child.stdout });
  const stop = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  };
  signal.addEventListener('abort', stop, { once: true });
  let client: MongoClient | undefined;
  try {
    const port = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('MongoDB startup timed out.')), 20000);
      const finish = (value: number | Error) => {
        clearTimeout(timer);
        if (value instanceof Error) reject(value);
        else resolve(value);
      };
      child.once('error', () =>
        finish(new Error('Install MongoDB Community Server and place mongod on PATH.')),
      );
      child.once('close', () =>
        finish(new Error('The temporary MongoDB server stopped before startup.')),
      );
      lines.on('line', (line) => {
        // Keep the child output drained without recording machine or log details.
        try {
          const event = JSON.parse(line);
          if (event?.msg !== 'Waiting for connections') return;
          const port = event?.attr?.port;
          if (Number.isInteger(port) && port > 0 && port <= 65535) finish(port);
        } catch {
          /* Older startup notices may not be JSON. */
        }
      });
    });
    client = new MongoClient(`mongodb://127.0.0.1:${port}/`, {
      directConnection: true,
      retryWrites: false,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 15000,
      maxPoolSize: 2,
    });
    await client.connect();
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error('The sample server stopped.');
    signal.throwIfAborted();
    return await run(client.db('sla_sample'), signal);
  } finally {
    try {
      await client?.close();
    } finally {
      stop();
      const deadline = setTimeout(() => child.kill('SIGKILL'), 10000);
      await closed;
      clearTimeout(deadline);
      lines.close();
      signal.removeEventListener('abort', stop);
    }
  }
}
