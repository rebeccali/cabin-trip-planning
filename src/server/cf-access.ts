import crypto from 'node:crypto';

export interface CfAccessConfig {
  team: string;
  audiences: string[];
  adminEmail: string;
}

interface JwkKey {
  kid?: string;
  kty?: string;
  alg?: string;
  n?: string;
  e?: string;
}

interface CfJwtHeader {
  alg?: string;
  kid?: string;
}

interface CfJwtPayload {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  email?: string;
  sub?: string;
}

export type JwksFetcher = (certsUrl: string) => Promise<JwkKey[]>;

const defaultFetchJwks: JwksFetcher = async (certsUrl: string) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(certsUrl, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Failed to fetch Cloudflare Access certs (${res.status})`);
    }
    const body = (await res.json()) as { keys?: JwkKey[] };
    return Array.isArray(body.keys) ? body.keys : [];
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Cryptographically verifies Cloudflare Access RS256 JWTs (`Cf-Access-Jwt-Assertion`
 * header or `CF_Authorization` cookie) against the team's official public JWKS endpoint.
 */
export class CfAccessVerifier {
  private readonly team: string;
  private readonly issuer: string;
  private readonly certsUrl: string;
  private readonly audiences: Set<string>;
  private readonly adminEmail: string;
  private readonly fetchJwks: JwksFetcher;

  private cachedKeys = new Map<string, crypto.KeyObject>();
  private cacheExpiresAt = 0;

  constructor(cfg: CfAccessConfig, fetchJwks: JwksFetcher = defaultFetchJwks) {
    this.team = cfg.team;
    this.issuer = `https://${cfg.team}.cloudflareaccess.com`;
    this.certsUrl = `${this.issuer}/cdn-cgi/access/certs`;
    this.audiences = new Set(cfg.audiences.filter(Boolean));
    this.adminEmail = cfg.adminEmail.toLowerCase();
    this.fetchJwks = fetchJwks;
  }

  isConfigured(): boolean {
    return Boolean(this.team && this.audiences.size > 0 && this.adminEmail);
  }

  async verify(jwt: string | undefined, nowSec: number = Math.floor(Date.now() / 1000)): Promise<{ email: string } | null> {
    if (!jwt || !this.isConfigured()) return null;

    const parts = jwt.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts as [string, string, string];

    let header: CfJwtHeader;
    let payload: CfJwtPayload;
    try {
      header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as CfJwtHeader;
      payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as CfJwtPayload;
    } catch {
      return null;
    }

    // Strictly allow RS256 only (blocks alg:none and symmetric confusion attacks)
    if (header.alg !== 'RS256' || !header.kid) return null;

    // Validate claims before/with signature check
    if (payload.iss !== this.issuer) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 60) return null;

    const audList = Array.isArray(payload.aud)
      ? payload.aud
      : typeof payload.aud === 'string'
        ? [payload.aud]
        : [];
    if (!audList.some((a) => this.audiences.has(a))) return null;

    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    if (!email || email !== this.adminEmail) return null;

    const pubKey = await this.getPublicKey(header.kid);
    if (!pubKey) return null;

    try {
      const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'ascii');
      const signature = Buffer.from(sigB64, 'base64url');
      const valid = crypto.verify('RSA-SHA256', signingInput, pubKey, signature);
      return valid ? { email } : null;
    } catch {
      return null;
    }
  }

  private async getPublicKey(kid: string): Promise<crypto.KeyObject | null> {
    const now = Date.now();
    if (now < this.cacheExpiresAt) {
      const hit = this.cachedKeys.get(kid);
      if (hit) return hit;
    }

    // Refresh JWKS (also handles Cloudflare key rotation seamlessly)
    try {
      const keys = await this.fetchJwks(this.certsUrl);
      const next = new Map<string, crypto.KeyObject>();
      for (const jwk of keys) {
        if (jwk.kid && jwk.kty === 'RSA' && jwk.n && jwk.e) {
          const keyObj = crypto.createPublicKey({
            key: { kty: 'RSA', n: jwk.n, e: jwk.e },
            format: 'jwk',
          });
          next.set(jwk.kid, keyObj);
        }
      }
      this.cachedKeys = next;
      this.cacheExpiresAt = Date.now() + 10 * 60 * 1000;
      return this.cachedKeys.get(kid) ?? null;
    } catch {
      return null;
    }
  }
}
