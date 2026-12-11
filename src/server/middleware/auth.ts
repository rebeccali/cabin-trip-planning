import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { CfAccessVerifier } from '../cf-access.js';
import type { AppConfig } from '../config.js';
import { signToken, verifyToken } from '../crypto.js';

export const TRIPS_COOKIE = 'cabin_trips';
export const CF_AUTH_COOKIE = 'CF_Authorization';

interface TripGrantsPayload {
  grants: Record<string, number>;
  exp: number;
}

const TRIPS_TTL_SEC = 60 * 60 * 24 * 30; // 30 days

export async function getAdminSession(
  c: Context,
  config: AppConfig,
  cfVerifier: CfAccessVerifier,
): Promise<{ email: string } | null> {
  if (config.devBypassAuth) {
    return { email: config.adminEmail || 'dev@localhost' };
  }
  const jwt = c.req.header('cf-access-jwt-assertion') ?? getCookie(c, CF_AUTH_COOKIE);
  return cfVerifier.verify(jwt);
}

export function getTripGrants(c: Context, config: AppConfig): Record<string, number> {
  const raw = getCookie(c, TRIPS_COOKIE);
  const payload = verifyToken<TripGrantsPayload>(raw, config.appSecret);
  if (!payload || typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
    return {};
  }
  if (!payload.grants || typeof payload.grants !== 'object') {
    return {};
  }
  return payload.grants;
}

export function grantTripAccess(
  c: Context,
  config: AppConfig,
  tripId: string,
  passwordVersion: number,
): void {
  const current = getTripGrants(c, config);
  const updated: Record<string, number> = { ...current, [tripId]: passwordVersion };
  const payload: TripGrantsPayload = {
    grants: updated,
    exp: Math.floor(Date.now() / 1000) + TRIPS_TTL_SEC,
  };
  const token = signToken(payload, config.appSecret);
  setCookie(c, TRIPS_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: config.secureCookies,
    path: '/',
    maxAge: TRIPS_TTL_SEC,
  });
}

export async function hasTripAccess(
  c: Context,
  config: AppConfig,
  cfVerifier: CfAccessVerifier,
  trip: { id: string; passwordVersion: number; open: boolean },
): Promise<{ authorized: boolean; isAdmin: boolean }> {
  const admin = await getAdminSession(c, config, cfVerifier);
  if (admin) {
    return { authorized: true, isAdmin: true };
  }
  if (trip.open) {
    return { authorized: true, isAdmin: false };
  }
  const grants = getTripGrants(c, config);
  return { authorized: grants[trip.id] === trip.passwordVersion, isAdmin: false };
}
