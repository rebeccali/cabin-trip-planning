import { Hono } from 'hono';
import type { AuthMeResponse } from '../../shared/types.js';
import type { CfAccessVerifier } from '../cf-access.js';
import type { AppConfig } from '../config.js';
import { getAdminSession } from '../middleware/auth.js';

export function createAuthRoutes(config: AppConfig, cfVerifier: CfAccessVerifier): Hono {
  const router = new Hono();

  router.get('/me', async (c) => {
    const admin = await getAdminSession(c, config, cfVerifier);
    const body: AuthMeResponse = {
      authenticated: Boolean(admin),
      email: admin?.email ?? null,
      oauthConfigured: cfVerifier.isConfigured(),
      devBypass: config.devBypassAuth,
    };
    return c.json(body);
  });

  return router;
}
