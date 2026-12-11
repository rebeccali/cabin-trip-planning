import type { MiddlewareHandler } from 'hono';
import type { AppConfig } from '../config.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function securityHeadersMiddleware(config: AppConfig): MiddlewareHandler {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  return async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (config.isProd) {
      c.header('Content-Security-Policy', csp);
      if (config.secureCookies) {
        c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
    }
  };
}

/**
 * Defense-in-depth CSRF protection for mutating API routes:
 * Verifies the Origin header (when present) is one of the configured allowed origins.
 */
export function csrfOriginMiddleware(config: AppConfig): MiddlewareHandler {
  return async (c, next) => {
    if (!MUTATING_METHODS.has(c.req.method)) {
      return next();
    }

    const origin = c.req.header('origin');
    if (origin) {
      let originUrl: URL;
      try {
        originUrl = new URL(origin);
      } catch {
        return c.json({ error: 'Invalid Origin header' }, 403);
      }

      if (!config.allowedOrigins.has(originUrl.origin)) {
        return c.json({ error: 'Cross-origin request rejected' }, 403);
      }
    }

    return next();
  };
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1']);

/**
 * Development only: refuse any request whose Host is not localhost/127.0.0.1.
 * Blocks DNS-rebinding, where a website points its own domain at 127.0.0.1 so its
 * scripts can read this server (and act as admin while DEV_BYPASS_AUTH is on).
 */
export function localHostOnlyMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    if (!LOCAL_HOSTNAMES.has(new URL(c.req.url).hostname)) {
      return c.text('Forbidden host', 403);
    }
    return next();
  };
}

/**
 * Extracts a client IP for rate-limiting. Prefers Cloudflare's authenticated
 * CF-Connecting-IP header when behind Cloudflare Tunnel, otherwise falls back
 * to X-Real-IP / local identifier.
 */
export function getClientIp(headers: Headers): string {
  return (
    headers.get('cf-connecting-ip')?.trim() ||
    headers.get('x-real-ip')?.trim() ||
    'local'
  );
}
