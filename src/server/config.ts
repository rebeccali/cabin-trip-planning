import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  host: string;
  port: number;
  nodeEnv: string;
  isProd: boolean;
  baseUrl: string;
  allowedOrigins: Set<string>;
  dataDir: string;
  dbPath: string;
  appSecret: Buffer;
  cfAccessTeam: string;
  cfAccessAuds: string[];
  adminEmail: string;
  geminiApiKey: string;
  geminiModel: string;
  devBypassAuth: boolean;
  secureCookies: boolean;
  /** Admins can pull, rebuild and restart from the site (needs launchd KeepAlive). */
  selfUpdate: boolean;
}

/**
 * Loads .env from project root without overriding existing process.env variables.
 */
export function loadDotEnv(cwd: string = process.cwd()): void {
  const envPath = path.join(cwd, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const isProd = nodeEnv === 'production';
  const host = env.HOST ?? '127.0.0.1';
  const port = Number.parseInt(env.PORT ?? '3847', 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${env.PORT}`);
  }

  const baseUrl = (env.BASE_URL ?? `http://${host}:${port}`).replace(/\/+$/, '');
  const baseOrigin = new URL(baseUrl).origin;

  const allowedOrigins = new Set<string>([baseOrigin]);
  if (!isProd) {
    allowedOrigins.add(`http://127.0.0.1:${port}`);
    allowedOrigins.add(`http://localhost:${port}`);
    allowedOrigins.add('http://127.0.0.1:5173');
    allowedOrigins.add('http://localhost:5173');
  }
  for (const extra of (env.ALLOWED_ORIGINS ?? '').split(',')) {
    const trimmed = extra.trim();
    if (!trimmed) continue;
    allowedOrigins.add(new URL(trimmed).origin);
  }

  const dataDir = path.resolve(env.DATA_DIR ?? './data');
  const dbPath = env.DB_PATH ?? path.join(dataDir, 'cabin.sqlite');

  const rawSecret = env.APP_SECRET?.trim() ?? '';
  if (isProd && rawSecret.length < 32) {
    throw new Error(
      'APP_SECRET must be set to at least 32 characters in production (run: openssl rand -hex 32)',
    );
  }
  const secretSeed = rawSecret || 'dev-only-insecure-secret-do-not-use-in-production';
  const appSecret = crypto.createHash('sha256').update(secretSeed).digest();

  // The auth bypass is only ever honoured for a local, non-production server.
  // Anything else with DEV_BYPASS_AUTH=true is a misconfiguration: refuse to start.
  const devBypassAuth = env.DEV_BYPASS_AUTH === 'true';
  const baseHost = new URL(baseUrl).hostname;
  if (devBypassAuth && (isProd || !['127.0.0.1', 'localhost'].includes(baseHost))) {
    throw new Error('DEV_BYPASS_AUTH=true is only allowed with NODE_ENV!=production and a localhost BASE_URL');
  }

  const cfAccessAuds = (env.CF_ACCESS_AUD ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    host,
    port,
    nodeEnv,
    isProd,
    baseUrl,
    allowedOrigins,
    dataDir,
    dbPath,
    appSecret,
    cfAccessTeam: env.CF_ACCESS_TEAM?.trim() ?? '',
    cfAccessAuds,
    adminEmail: (env.ADMIN_EMAIL?.trim() ?? '').toLowerCase(),
    geminiApiKey: env.GEMINI_API_KEY?.trim() ?? '',
    geminiModel: env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
    devBypassAuth,
    secureCookies: baseUrl.startsWith('https://'),
    selfUpdate: isProd ? env.SELF_UPDATE !== '0' : env.SELF_UPDATE === '1',
  };
}
