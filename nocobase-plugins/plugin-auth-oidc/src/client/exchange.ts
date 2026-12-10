import type { APIClient } from '@nocobase/client';

export const CLIENT_AUTH_TYPE = 'swb-oidc';
export const CLIENT_LOGIN_PATH = '/api/swbOidc:login';
export const CLIENT_EXCHANGE_RESOURCE = 'swbOidc:exchange';
export const CLIENT_EXCHANGE_HTTP_PATH = '/api/swbOidc:exchange';
export const CLIENT_STATUS_RESOURCE = 'swbOidc:status';
export const CLIENT_DEFAULT_RETURN_TO = '/rd-workbench';

export interface OidcExchangeResult {
  ok: boolean;
  targetPath?: string;
  token?: string;
  user?: {
    id: number | string;
    username: string;
    nickname: string;
    email: string | null;
  };
  errorMessage?: string;
}

let inFlightExchange: Promise<OidcExchangeResult> | null = null;
let completedForSearch: string | null = null;

export function resetClientExchangeState(): void {
  inFlightExchange = null;
  completedForSearch = null;
}

export function sanitizeClientPath(path: string | null | undefined, fallback = CLIENT_DEFAULT_RETURN_TO): string {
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

export function hasOidcCompleteSignal(search: string): boolean {
  if (!search) return false;
  const params = new URLSearchParams(search);
  if (params.get('oidc_complete') === '1') {
    return true;
  }
  const redirectParam = params.get('redirect');
  if (redirectParam) {
    try {
      const parsed = new URL(redirectParam, 'https://placeholder.local');
      if (parsed.searchParams.get('oidc_complete') === '1') {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function stripOidcQueryParams(pathWithSearch: string): string {
  try {
    const url = new URL(pathWithSearch, 'https://placeholder.local');
    url.searchParams.delete('oidc_complete');
    url.searchParams.delete('oidc_error');
    const qs = url.searchParams.toString();
    return `${url.pathname}${qs ? `?${qs}` : ''}${url.hash || ''}`;
  } catch {
    return CLIENT_DEFAULT_RETURN_TO;
  }
}

export function computeCleanRedirectTarget(
  pathname: string,
  search: string,
  fallback = CLIENT_DEFAULT_RETURN_TO,
): string {
  const params = new URLSearchParams(search);
  const isSignInPage = pathname === '/signin' || pathname === '/login' || pathname === '/';

  if (isSignInPage) {
    const redirectParam = params.get('redirect');
    if (redirectParam) {
      const safe = sanitizeClientPath(redirectParam, fallback);
      const cleaned = stripOidcQueryParams(safe);
      if (cleaned !== '/signin' && cleaned !== '/login') {
        return cleaned;
      }
    }
    return fallback;
  }

  return stripOidcQueryParams(`${pathname}${search}`);
}

export function buildLoginRedirectUrl(currentSearch: string): string {
  const params = new URLSearchParams(currentSearch || '');
  const requested = params.get('redirect');
  const safeTarget = sanitizeClientPath(
    requested ? stripOidcQueryParams(requested) : undefined,
    CLIENT_DEFAULT_RETURN_TO,
  );
  return `${CLIENT_LOGIN_PATH}?returnTo=${encodeURIComponent(safeTarget)}`;
}

async function performExchangeRequest(apiClient?: APIClient): Promise<{
  token?: string;
  user?: OidcExchangeResult['user'];
  authenticator?: string;
}> {
  if (apiClient && typeof apiClient.request === 'function') {
    const res = await apiClient.request<Record<string, unknown>>({
      url: CLIENT_EXCHANGE_RESOURCE,
      method: 'post',
      withCredentials: true,
      skipAuth: true,
    });
    const raw = (res?.data ?? {}) as Record<string, unknown>;
    const payload =
      raw && typeof raw.data === 'object' && raw.data !== null
        ? (raw.data as Record<string, unknown>)
        : raw;
    return {
      token: typeof payload.token === 'string' ? payload.token : undefined,
      user: payload.user as OidcExchangeResult['user'],
      authenticator: typeof payload.authenticator === 'string' ? payload.authenticator : undefined,
    };
  }

  if (typeof fetch !== 'function') {
    throw new Error('NO_HTTP_CLIENT');
  }

  const response = await fetch(CLIENT_EXCHANGE_HTTP_PATH, {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`EXCHANGE_HTTP_${response.status}`);
  }
  const raw = (await response.json()) as Record<string, unknown>;
  const payload =
    raw && typeof raw.data === 'object' && raw.data !== null
      ? (raw.data as Record<string, unknown>)
      : raw;
  return {
    token: typeof payload.token === 'string' ? payload.token : undefined,
    user: payload.user as OidcExchangeResult['user'],
    authenticator: typeof payload.authenticator === 'string' ? payload.authenticator : undefined,
  };
}

/**
 * Single-flight one-time ticket exchange:
 * Calls POST /api/swbOidc:exchange once, saves NocoBase JWT via api.auth.setToken(token),
 * cleans the URL query string, and navigates to /rd-workbench (or safe return target).
 */
export function completeOidcExchangeOnce(apiClient?: APIClient): Promise<OidcExchangeResult> {
  if (typeof window === 'undefined' || !window.location) {
    return Promise.resolve({ ok: false, errorMessage: 'NOT_BROWSER' });
  }

  const currentSearch = window.location.search || '';
  if (!hasOidcCompleteSignal(currentSearch)) {
    return Promise.resolve({ ok: false });
  }

  if (completedForSearch === currentSearch && inFlightExchange) {
    return inFlightExchange;
  }

  completedForSearch = currentSearch;
  inFlightExchange = (async () => {
    const targetPath = computeCleanRedirectTarget(
      window.location.pathname || '/',
      currentSearch,
      CLIENT_DEFAULT_RETURN_TO,
    );

    try {
      const payload = await performExchangeRequest(apiClient);
      if (!payload.token) {
        return {
          ok: false,
          errorMessage: '登录票据换取失败，请重新点击飞书统一登录。',
        };
      }

      if (apiClient?.auth) {
        apiClient.auth.setToken(payload.token);
        if (typeof apiClient.auth.setAuthenticator === 'function') {
          apiClient.auth.setAuthenticator(payload.authenticator || CLIENT_AUTH_TYPE);
        }
      }

      const currentFullPath = `${window.location.pathname}${window.location.search}`;
      if (targetPath !== currentFullPath) {
        if (
          window.location.pathname === '/signin' ||
          window.location.pathname === '/login'
        ) {
          window.location.replace(targetPath);
        } else if (typeof window.history?.replaceState === 'function') {
          window.history.replaceState(null, '', targetPath);
        }
      }

      return {
        ok: true,
        targetPath,
        token: payload.token,
        user: payload.user,
      };
    } catch {
      return {
        ok: false,
        errorMessage: '登录票据已失效或已使用，请重新发起飞书统一登录。',
      };
    }
  })();

  return inFlightExchange;
}
