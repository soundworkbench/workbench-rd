import { hkdfSync } from 'node:crypto';
import {
  CALLBACK_PATH,
  DEFAULT_APP_BASE_URL,
  DEFAULT_AUTH_BASE_URL,
  DEFAULT_CLIENT_ID,
  DEFAULT_RETURN_TO,
  DEFAULT_ROLE,
} from './constants';

export interface OidcPluginConfig {
  clientId: string;
  clientSecret: string;
  authBaseUrl: string;
  appBaseUrl: string;
  allowlistRaw: string;
  defaultRole: string;
  defaultReturnTo: string;
  appKey: string;
  nodeEnv: string;
}

function stripTrailingSlashes(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function loadOidcConfig(env: NodeJS.ProcessEnv = process.env): OidcPluginConfig {
  return {
    clientId: (env.NOCOBASE_OIDC_CLIENT_ID || DEFAULT_CLIENT_ID).trim() || DEFAULT_CLIENT_ID,
    clientSecret: (env.NOCOBASE_OIDC_CLIENT_SECRET || '').trim(),
    authBaseUrl: stripTrailingSlashes(env.NOCOBASE_OIDC_AUTH_BASE_URL || DEFAULT_AUTH_BASE_URL),
    appBaseUrl: stripTrailingSlashes(env.NOCOBASE_OIDC_APP_BASE_URL || DEFAULT_APP_BASE_URL),
    allowlistRaw: (env.NOCOBASE_OIDC_ALLOWLIST || '').trim(),
    defaultRole: (env.NOCOBASE_OIDC_DEFAULT_ROLE || DEFAULT_ROLE).trim() || DEFAULT_ROLE,
    defaultReturnTo: safeReturnPath(env.NOCOBASE_OIDC_RETURN_TO) || DEFAULT_RETURN_TO,
    appKey: (env.APP_KEY || '').trim(),
    nodeEnv: (env.NODE_ENV || 'production').trim(),
  };
}

export function isOidcConfigured(config: OidcPluginConfig): boolean {
  return Boolean(
    config.clientId &&
      config.clientSecret &&
      config.authBaseUrl &&
      config.appBaseUrl,
  );
}

/**
 * Derives a 32-byte cookie-signing key via HKDF-SHA256 from NOCOBASE_OIDC_CLIENT_SECRET
 * (optionally mixed with NocoBase's APP_KEY). Fails closed when clientSecret is missing.
 */
export function deriveSigningKey(config: OidcPluginConfig): Buffer {
  if (!config.clientSecret) {
    throw new Error('OIDC_CLIENT_SECRET_MISSING');
  }
  const ikm = config.appKey
    ? `${config.clientSecret}:${config.appKey}`
    : config.clientSecret;
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(ikm, 'utf8'),
      Buffer.from('soundworkbench-nocobase-oidc-v1', 'utf8'),
      Buffer.from('cookie-hmac-key', 'utf8'),
      32,
    ),
  );
}

export function isHttpsOrigin(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function getCallbackUrl(config: OidcPluginConfig): string {
  return new URL(CALLBACK_PATH, `${config.appBaseUrl}/`).toString();
}

export function safeReturnPath(path: string | undefined, fallback = DEFAULT_RETURN_TO): string {
  if (!path) return fallback;
  const trimmed = path.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return fallback;
  }
  return trimmed;
}
