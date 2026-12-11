import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { backupActiveTrips } from './backup.js';
import { loadConfig, loadDotEnv } from './config.js';
import { openDatabase } from './db.js';

loadDotEnv();
const config = loadConfig();
const db = openDatabase(config.dbPath);
const app = createApp({ db, config });

const server = serve(
  {
    fetch: app.fetch,
    hostname: config.host,
    port: config.port,
  },
  (info) => {
    console.log(
      `[cabin] listening on http://${info.address}:${info.port} (env=${config.nodeEnv}, base=${config.baseUrl})`,
    );
    if (config.devBypassAuth) {
      console.warn('[cabin] WARNING: DEV_BYPASS_AUTH=true — Cloudflare Access is bypassed locally');
    }
  },
);

// Daily versioned snapshots while a trip is underway; the hourly check catches the new day.
const backupDir = path.join(config.dataDir, 'backups');
function runBackups(): void {
  try {
    for (const file of backupActiveTrips(db, backupDir)) console.log(`[cabin] backup written: ${file}`);
  } catch (err) {
    console.error('[cabin] backup failed:', err);
  }
}
runBackups();
const backupTimer = setInterval(runBackups, 60 * 60 * 1000);

function shutdown(signal: string): void {
  console.log(`[cabin] received ${signal}, shutting down cleanly...`);
  clearInterval(backupTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
