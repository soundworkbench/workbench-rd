import {
  Plugin,
  type ActionContext,
  type ActionHandler,
  type NocoBaseApplication,
  type NocoBaseDatabase,
  type NocoBaseLogger,
} from '@nocobase/server';
import { SwbOidcAuth } from './auth-type';
import {
  deriveSigningKey,
  getCallbackUrl,
  isHttpsOrigin,
  isOidcConfigured,
  loadOidcConfig,
  safeReturnPath,
  type OidcPluginConfig,
} from './config';
import {
  AUTH_TYPE,
  EXCHANGE_PATH,
  LOGIN_PATH,
  RESOURCE_NAME,
  STATE_COOKIE_NAME,
  STATE_COOKIE_PURPOSE,
  STATE_TTL_SECONDS,
  STATUS_PATH,
  TICKET_COOKIE_NAME,
  TICKET_COOKIE_PURPOSE,
  TICKET_TTL_SECONDS,
} from './constants';
import {
  buildCookieHeader,
  computePkceChallenge,
  countAllowlistEntries,
  evaluateAllowlist,
  exchangeAuthorizationCode,
  fetchOidcDiscovery,
  openToken,
  parseCookies,
  randomUrlSafe,
  safeStringEqual,
  sealToken,
  verifyIdToken,
  type OidcStatePayload,
  type OidcTicketCookiePayload,
} from './oidc';
import { OneTimeTicketStore } from './ticket-store';
import { OidcProvisionError, provisionAndSignNocoBaseUser } from './user-provisioning';

export interface SwbOidcActionDeps {
  app: NocoBaseApplication;
  getConfig?: () => OidcPluginConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  ticketStore?: OneTimeTicketStore;
  logger?: NocoBaseLogger;
}

function getRequestMethod(ctx: ActionContext): string {
  return (ctx.request?.method || ctx.method || 'GET').toUpperCase();
}

function getRequestHeader(ctx: ActionContext, name: string): string | string[] | undefined {
  if (typeof ctx.get === 'function') {
    const val = ctx.get(name);
    if (val) return val;
  }
  const headers = ctx.request?.headers || ctx.headers || {};
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return v;
    }
  }
  return undefined;
}

function getQueryParam(ctx: ActionContext, name: string): string | undefined {
  const query = ctx.request?.query || ctx.query || {};
  const raw = query[name];
  if (Array.isArray(raw)) return raw[0];
  if (typeof raw === 'string') return raw;
  const actionParam = ctx.action?.params?.[name];
  return typeof actionParam === 'string' ? actionParam : undefined;
}

function setCookies(ctx: ActionContext, cookies: string | string[]): void {
  const list = Array.isArray(cookies) ? cookies : [cookies];
  ctx.set('Set-Cookie', list.length === 1 ? list[0] : list);
}

function setError(
  ctx: ActionContext,
  status: number,
  code: string,
  message: string,
): void {
  ctx.withoutDataWrapping = true;
  ctx.status = status;
  ctx.body = {
    error: {
      code,
      message,
    },
  };
}

function shouldUseSecureCookie(ctx: ActionContext, config: OidcPluginConfig): boolean {
  if (isHttpsOrigin(config.appBaseUrl) || config.nodeEnv === 'production') {
    return true;
  }
  if (ctx.request?.secure || ctx.request?.protocol === 'https') {
    return true;
  }
  const forwardedProto = getRequestHeader(ctx, 'x-forwarded-proto');
  if (typeof forwardedProto === 'string' && forwardedProto.split(',')[0]?.trim() === 'https') {
    return true;
  }
  return false;
}

function isSameOriginHeader(originHeader: string | string[] | undefined, appBaseUrl: string): boolean {
  const raw = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (!raw) return true; // Non-CORS / same-site fetch without Origin header
  try {
    return new URL(raw).origin === new URL(appBaseUrl).origin;
  } catch {
    return false;
  }
}

export function createSwbOidcActions(deps: SwbOidcActionDeps): {
  login: ActionHandler;
  callback: ActionHandler;
  exchange: ActionHandler;
  status: ActionHandler;
  ticketStore: OneTimeTicketStore;
} {
  const getConfig = deps.getConfig ?? (() => loadOidcConfig());
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const ticketStore = deps.ticketStore ?? new OneTimeTicketStore();
  const logger = deps.logger ?? deps.app.logger;

  const login: ActionHandler = async (ctx, next) => {
    const config = getConfig();
    if (!isOidcConfigured(config)) {
      setError(
        ctx,
        503,
        'OIDC_NOT_CONFIGURED',
        '飞书统一认证环境变量尚未完整配置（缺少 NOCOBASE_OIDC_CLIENT_SECRET 等必需配置）',
      );
      await next();
      return;
    }

    if (countAllowlistEntries(config.allowlistRaw) === 0) {
      setError(
        ctx,
        403,
        'ALLOWLIST_EMPTY',
        'NOCOBASE_OIDC_ALLOWLIST 未配置，系统已默认拒绝登录。',
      );
      await next();
      return;
    }

    try {
      const nowMs = now();
      const discovery = await fetchOidcDiscovery(config.authBaseUrl, fetchImpl, nowMs);
      const signingKey = deriveSigningKey(config);

      const state = randomUrlSafe(24);
      const nonce = randomUrlSafe(24);
      const codeVerifier = randomUrlSafe(32);
      const codeChallenge = computePkceChallenge(codeVerifier);
      const returnTo = safeReturnPath(getQueryParam(ctx, 'returnTo'), config.defaultReturnTo);

      const stateCookieValue = sealToken(
        {
          state,
          nonce,
          codeVerifier,
          returnTo,
          expiresAt: nowMs + STATE_TTL_SECONDS * 1000,
        } satisfies OidcStatePayload,
        STATE_COOKIE_PURPOSE,
        signingKey,
      );

      const callbackUrl = getCallbackUrl(config);
      const authorizeUrl = new URL(discovery.authorization_endpoint);
      authorizeUrl.searchParams.set('response_type', 'code');
      authorizeUrl.searchParams.set('client_id', config.clientId);
      authorizeUrl.searchParams.set('redirect_uri', callbackUrl);
      authorizeUrl.searchParams.set('scope', 'openid email profile');
      authorizeUrl.searchParams.set('state', state);
      authorizeUrl.searchParams.set('nonce', nonce);
      authorizeUrl.searchParams.set('code_challenge', codeChallenge);
      authorizeUrl.searchParams.set('code_challenge_method', 'S256');

      const secure = shouldUseSecureCookie(ctx, config);
      setCookies(
        ctx,
        buildCookieHeader(STATE_COOKIE_NAME, stateCookieValue, STATE_TTL_SECONDS, secure),
      );
      ctx.withoutDataWrapping = true;
      ctx.status = 302;
      ctx.redirect(authorizeUrl.toString());
    } catch (err) {
      logger?.error?.('[swb-oidc] login initiation failed', err);
      setError(ctx, 502, 'OIDC_DISCOVERY_ERROR', '无法连接企业统一认证服务，请稍后重试');
    }
    await next();
  };

  const callback: ActionHandler = async (ctx, next) => {
    const config = getConfig();
    const secure = shouldUseSecureCookie(ctx, config);
    const clearStateCookie = buildCookieHeader(STATE_COOKIE_NAME, '', 0, secure);
    const clearTicketCookie = buildCookieHeader(TICKET_COOKIE_NAME, '', 0, secure);

    if (!isOidcConfigured(config)) {
      setCookies(ctx, [clearStateCookie, clearTicketCookie]);
      setError(ctx, 503, 'OIDC_NOT_CONFIGURED', '飞书统一认证环境变量尚未完整配置');
      await next();
      return;
    }

    const oidcError = getQueryParam(ctx, 'error');
    if (oidcError) {
      setCookies(ctx, [clearStateCookie, clearTicketCookie]);
      const safeErrCode = oidcError.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'oidc_error';
      const redirectTarget = new URL('/signin', `${config.appBaseUrl}/`);
      redirectTarget.searchParams.set('oidc_error', safeErrCode);
      ctx.withoutDataWrapping = true;
      ctx.status = 302;
      ctx.redirect(redirectTarget.toString());
      await next();
      return;
    }

    const nowMs = now();
    const stateParam = getQueryParam(ctx, 'state');
    const codeParam = getQueryParam(ctx, 'code');
    const cookies = parseCookies(getRequestHeader(ctx, 'cookie'));
    const signingKey = deriveSigningKey(config);
    const savedState = openToken<OidcStatePayload>(
      cookies[STATE_COOKIE_NAME],
      STATE_COOKIE_PURPOSE,
      signingKey,
    );

    if (
      !savedState ||
      typeof savedState.expiresAt !== 'number' ||
      savedState.expiresAt <= nowMs ||
      !stateParam ||
      !codeParam ||
      !safeStringEqual(stateParam, savedState.state)
    ) {
      setCookies(ctx, [clearStateCookie, clearTicketCookie]);
      setError(ctx, 401, 'OIDC_STATE_INVALID', '登录状态已失效或校验失败，请重新发起登录');
      await next();
      return;
    }

    try {
      const discovery = await fetchOidcDiscovery(config.authBaseUrl, fetchImpl, nowMs);
      const callbackUrl = getCallbackUrl(config);
      const { idToken } = await exchangeAuthorizationCode({
        tokenEndpoint: discovery.token_endpoint,
        code: codeParam,
        redirectUri: callbackUrl,
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        codeVerifier: savedState.codeVerifier,
        fetchImpl,
      });

      const verified = await verifyIdToken(idToken, {
        expectedIssuer: discovery.issuer,
        expectedAudience: config.clientId,
        expectedNonce: savedState.nonce,
        jwksUri: discovery.jwks_uri,
        fetchImpl,
        nowMs,
      });

      const allowCheck = evaluateAllowlist(verified, config.allowlistRaw);
      if (!allowCheck.allowed) {
        setCookies(ctx, [clearStateCookie, clearTicketCookie]);
        setError(
          ctx,
          403,
          allowCheck.code || 'OIDC_ACCESS_DENIED',
          allowCheck.reason || '当前账号暂未开通访问权限，请联系管理员加入白名单。',
        );
        await next();
        return;
      }

      const { token, user } = await provisionAndSignNocoBaseUser(
        {
          db: deps.app.db,
          authManager: deps.app.authManager,
          ctx,
          logger,
        },
        verified,
        config.defaultRole,
      );

      const { ticketId, expiresAt } = ticketStore.issue({ token, user }, nowMs);
      const sealedTicket = sealToken(
        { ticketId, expiresAt } satisfies OidcTicketCookiePayload,
        TICKET_COOKIE_PURPOSE,
        signingKey,
      );

      setCookies(ctx, [
        clearStateCookie,
        buildCookieHeader(TICKET_COOKIE_NAME, sealedTicket, TICKET_TTL_SECONDS, secure),
      ]);

      // NEVER place JWT or ticket in the redirect URL!
      const destination = new URL(
        safeReturnPath(savedState.returnTo, config.defaultReturnTo),
        `${config.appBaseUrl}/`,
      );
      destination.searchParams.set('oidc_complete', '1');

      ctx.withoutDataWrapping = true;
      ctx.status = 302;
      ctx.redirect(destination.toString());
    } catch (err) {
      setCookies(ctx, [clearStateCookie, clearTicketCookie]);
      if (err instanceof OidcProvisionError) {
        logger?.warn?.('[swb-oidc] callback provisioning blocked:', err.code);
        setError(ctx, err.status, err.code, err.message);
      } else {
        logger?.error?.('[swb-oidc] callback verification failed', err);
        setError(ctx, 401, 'OIDC_VERIFY_FAILED', '身份令牌签名或声明校验失败，请重新登录');
      }
    }
    await next();
  };

  const exchange: ActionHandler = async (ctx, next) => {
    const config = getConfig();
    const secure = shouldUseSecureCookie(ctx, config);
    const clearTicketCookie = buildCookieHeader(TICKET_COOKIE_NAME, '', 0, secure);

    if (getRequestMethod(ctx) !== 'POST') {
      setError(ctx, 405, 'METHOD_NOT_ALLOWED', '仅支持 POST 请求换取登录凭证');
      await next();
      return;
    }

    if (!isOidcConfigured(config)) {
      setCookies(ctx, clearTicketCookie);
      setError(ctx, 503, 'OIDC_NOT_CONFIGURED', '飞书统一认证环境变量尚未完整配置');
      await next();
      return;
    }

    const originHeader = getRequestHeader(ctx, 'origin');
    if (!isSameOriginHeader(originHeader, config.appBaseUrl)) {
      setCookies(ctx, clearTicketCookie);
      setError(ctx, 403, 'OIDC_ORIGIN_FORBIDDEN', '非法跨站请求来源');
      await next();
      return;
    }

    // Always clear the one-time ticket cookie on exchange attempt
    setCookies(ctx, clearTicketCookie);

    const nowMs = now();
    const cookies = parseCookies(getRequestHeader(ctx, 'cookie'));
    const signingKey = deriveSigningKey(config);
    const ticketPayload = openToken<OidcTicketCookiePayload>(
      cookies[TICKET_COOKIE_NAME],
      TICKET_COOKIE_PURPOSE,
      signingKey,
    );

    if (
      !ticketPayload ||
      typeof ticketPayload.expiresAt !== 'number' ||
      ticketPayload.expiresAt <= nowMs
    ) {
      setError(ctx, 401, 'OIDC_TICKET_INVALID', '登录票据无效或已过期，请重新登录');
      await next();
      return;
    }

    const consumed = ticketStore.consume(ticketPayload.ticketId, nowMs);
    if (!consumed) {
      setError(ctx, 401, 'OIDC_TICKET_REPLAYED', '登录票据已使用或已失效，请重新登录');
      await next();
      return;
    }

    ctx.set('Cache-Control', 'no-store');
    ctx.status = 200;
    ctx.body = {
      token: consumed.token,
      user: consumed.user,
      authenticator: AUTH_TYPE,
    };
    await next();
  };

  const status: ActionHandler = async (ctx, next) => {
    const config = getConfig();
    const configured = isOidcConfigured(config);
    const allowlistConfigured = countAllowlistEntries(config.allowlistRaw) > 0;
    ctx.status = 200;
    ctx.body = {
      authenticatorName: AUTH_TYPE,
      configured,
      allowlistConfigured,
      loginPath: LOGIN_PATH,
      callbackUrl: getCallbackUrl(config),
      exchangePath: EXCHANGE_PATH,
      statusPath: STATUS_PATH,
    };
    await next();
  };

  return { login, callback, exchange, status, ticketStore };
}

export async function ensureDefaultOidcAuthenticator(
  db: NocoBaseDatabase,
  logger?: NocoBaseLogger,
): Promise<{ created: boolean; skipped?: string }> {
  const repo = db.getRepository('authenticators');
  if (!repo) {
    return { created: false, skipped: 'AUTHENTICATORS_REPO_UNAVAILABLE' };
  }

  const existing = await repo.findOne({
    filter: { name: AUTH_TYPE },
  });
  if (existing) {
    return { created: false };
  }

  await repo.create({
    values: {
      name: AUTH_TYPE,
      authType: AUTH_TYPE,
      title: '统一登录（OIDC 认证）',
      description: 'SoundWorkbench OIDC SSO',
      enabled: true,
      options: {
        public: {
          loginPath: LOGIN_PATH,
          buttonTitle: '统一登录（OIDC 认证）',
        },
      },
    },
  });

  logger?.info?.(`[swb-oidc] Created default "${AUTH_TYPE}" authenticator record`);
  return { created: true };
}

export class PluginAuthOidcServer extends Plugin {
  public readonly ticketStore = new OneTimeTicketStore();

  async load(): Promise<void> {
    this.app.authManager.registerTypes(AUTH_TYPE, {
      auth: SwbOidcAuth,
      title: 'SoundWorkbench OIDC',
    });

    const actions = createSwbOidcActions({
      app: this.app,
      ticketStore: this.ticketStore,
      logger: this.log ?? this.app.logger,
    });

    this.app.resourcer.define({
      name: RESOURCE_NAME,
      actions: {
        login: actions.login,
        callback: actions.callback,
        exchange: actions.exchange,
        status: actions.status,
      },
    });

    this.app.acl.allow(RESOURCE_NAME, ['login', 'callback', 'exchange', 'status'], 'public');

    // Also ensure default authenticator idempotently after app start
    if (typeof this.app.on === 'function') {
      this.app.on('afterStart', async () => {
        try {
          await ensureDefaultOidcAuthenticator(this.db, this.log ?? this.app.logger);
        } catch (err) {
          (this.log ?? this.app.logger)?.warn?.(
            '[swb-oidc] ensureDefaultOidcAuthenticator on afterStart skipped:',
            err,
          );
        }
      });
    }
  }

  async afterEnable(): Promise<void> {
    try {
      await ensureDefaultOidcAuthenticator(this.db, this.log ?? this.app.logger);
    } catch (err) {
      (this.log ?? this.app.logger)?.warn?.(
        '[swb-oidc] ensureDefaultOidcAuthenticator on afterEnable failed:',
        err,
      );
    }
  }
}

export default PluginAuthOidcServer;
