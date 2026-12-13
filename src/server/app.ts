import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { CfAccessVerifier, type JwksFetcher } from './cf-access.js';
import type { AppConfig } from './config.js';
import { TripEventBus } from './events.js';
import {
  csrfOriginMiddleware,
  localHostOnlyMiddleware,
  securityHeadersMiddleware,
} from './middleware/security.js';
import { createAdminRoutes } from './routes/admin.js';
import { createAuthRoutes } from './routes/auth.js';
import { createTripRoutes } from './routes/trip.js';
import { SiteUpdater, makeRunner } from './self-update.js';

export interface CreateAppOptions {
  db: DatabaseSync;
  config: AppConfig;
  staticDir?: string;
  jwksFetcher?: JwksFetcher;
  siteUpdater?: SiteUpdater;
}

export function createApp({ db, config, staticDir, jwksFetcher, siteUpdater }: CreateAppOptions): Hono {
  const app = new Hono();
  const eventBus = new TripEventBus();
  const cfVerifier = new CfAccessVerifier(
    {
      team: config.cfAccessTeam,
      audiences: config.cfAccessAuds,
      adminEmail: config.adminEmail,
    },
    jwksFetcher,
  );

  if (!config.isProd) app.use('*', localHostOnlyMiddleware());
  app.use('*', securityHeadersMiddleware(config));
  app.use('/api/*', csrfOriginMiddleware(config));

  app.get('/health', (c) => c.json({ ok: true, time: new Date().toISOString() }));

  // Redirect root `/` to `/admin` so Cloudflare Access only needs to protect
  // `/admin` and `/api/admin`, leaving every `/<trip-slug>` free of Cloudflare sign-in.
  app.get('/', (c) => c.redirect('/admin', 302));

  app.route('/auth', createAuthRoutes(config, cfVerifier));
  const updater =
    siteUpdater ??
    new SiteUpdater(makeRunner(process.cwd()), {
      enabled: config.selfUpdate,
      // A clean exit; launchd's KeepAlive starts the freshly built server.
      exit: () => process.kill(process.pid, 'SIGTERM'),
    });
  if (config.selfUpdate) void updater.init();
  app.route('/api/admin', createAdminRoutes(db, config, cfVerifier, updater, eventBus));
  app.route('/api/trips', createTripRoutes(db, config, cfVerifier, eventBus));

  // Unmatched API routes return clean JSON 404 rather than SPA HTML
  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

  // Serve built Vite SPA in production (or when dist/public exists)
  const publicDir = staticDir ?? path.resolve(process.cwd(), 'dist/public');
  if (fs.existsSync(publicDir)) {
    const relativeRoot = path.relative(process.cwd(), publicDir) || '.';
    app.use('/assets/*', serveStatic({ root: relativeRoot }));
    app.use('/favicon.svg', serveStatic({ root: relativeRoot }));

    const indexHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    app.get('*', (c) => c.html(indexHtml));
  }

  app.onError((err, c) => {
    console.error('[server error]', err);
    const message = config.isProd ? 'Internal server error' : err.message;
    return c.json({ error: message }, 500);
  });

  return app;
}
