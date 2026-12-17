import { once } from 'node:events';
import { resolve } from 'node:path';
import { createApp } from './app.js';

async function start() {
  const port = process.env.PORT ?? '4173';
  if (!/^\d{1,5}$/.test(port) || Number(port) > 65535) {
    throw new Error('PORT must be an integer from 0 to 65535.');
  }

  const { server, close } = await createApp({
    dataDir: process.env.SLA_DATA_DIR || '.data',
    staticDir: resolve('dist/client'),
  });

  try {
    server.listen(Number(port), '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    await close();
    throw error;
  }

  process.once('SIGTERM', close);
  process.once('SIGINT', close);

  const address = server.address();
  if (address && typeof address !== 'string') {
    console.log(`SLA Review is running at http://127.0.0.1:${address.port}`);
  }
}

try {
  await start();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Unable to start SLA Review.');
  process.exitCode = 1;
}
