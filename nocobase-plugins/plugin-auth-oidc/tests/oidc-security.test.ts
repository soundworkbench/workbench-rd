import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionContext, NocoBaseApplication } from '@nocobase/server';
import {
  CALLBACK_PATH,
  STATE_COOKIE_NAME,
  TICKET_COOKIE_NAME,
  base64UrlEncode,
  clearOidcCaches,
  computePkceChallenge,
  createSwbOidcActions,
  deriveSigningKey,
  deterministicOidcUsername,
  evaluateAllowlist,
  openToken,
  parseCookies,
  sealToken,
  verifyIdToken,
  type OidcPluginConfig,
  type OidcStatePayload,
} from '../src/server/index';

const ISSUER = 'https://auth.example.com';
const APP_BASE = 'https://workbench.example.com';
const CLIENT_ID = 'nocobase';
const CLIENT_SECRET = 'super-secret-nocobase-oidc-client-secret-2026';

function createRsaKeyPair(kid: string) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
  return {
    kid,
    privateKey,
    jwk: {
      ...jwk,
      kid,
      use: 'sig',
      alg: 'RS256',
    },
  };
}

function signJwt(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  privateKey: KeyObject,
): string {
  const encodedHeader = base64UrlEncode(Buffer.from(JSON.stringify(header), 'utf8'));
  const encodedClaims = base64UrlEncode(Buffer.from(JSON.stringify(claims), 'utf8'));
  const signingInput = `${encodedHeader}.${encodedClaims}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  return `${signingInput}.${signature}`;
}

function makeConfig(overrides: Partial<OidcPluginConfig> = {}): OidcPluginConfig {
  return {
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    authBaseUrl: ISSUER,
    appBaseUrl: APP_BASE,
    allowlistRaw: 'on_demo_lead,alice@example.com',
    defaultRole: 'rd_builder',
    defaultReturnTo: '/rd-workbench',
    appKey: 'nb-app-key-2026',
    nodeEnv: 'production',
    ...overrides,
  };
}

function createMockContext(opts: {
  method?: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
} = {}) {
  const responseHeaders = new Map<string, string | string[]>();
  let redirectedTo: string | null = null;
  const ctx: ActionContext = {
    request: {
      method: opts.method ?? 'GET',
      query: opts.query ?? {},
      headers: opts.headers ?? {},
    },
    method: opts.method ?? 'GET',
    query: opts.query ?? {},
    headers: opts.headers ?? {},
    status: 200,
    body: undefined,
    set(field: string, value: string | string[]) {
      responseHeaders.set(field.toLowerCase(), value);
    },
    redirect(url: string) {
      redirectedTo = url;
    },
  };
  return {
    ctx,
    getRedirect: () => redirectedTo,
    getSetCookies: (): string[] => {
      const raw = responseHeaders.get('set-cookie');
      if (!raw) return [];
      return Array.isArray(raw) ? raw : [raw];
    },
    getHeader: (name: string) => responseHeaders.get(name.toLowerCase()),
  };
}

function extractCookiePair(setCookies: string[], name: string): string | undefined {
  for (const header of setCookies) {
    const first = header.split(';')[0]?.trim();
    if (first?.startsWith(`${name}=`)) {
      return first;
    }
  }
  return undefined;
}

function createMockApp(options?: {
  existingUsers?: Array<Record<string, unknown>>;
  existingRoles?: string[];
  existingRolesUsers?: Array<{ userId: number; roleName: string; default?: boolean }>;
  autoAttachMemberOnCreate?: boolean;
  signNewToken?: (userId: number | string) => string | Promise<string>;
}) {
  let nextUserId = 100;
  const users: Array<Record<string, unknown>> = [...(options?.existingUsers ?? [])];
  const roles = new Set<string>(options?.existingRoles ?? ['rd_builder', 'member', 'root']);
  const rolesUsers: Array<{ userId: number; roleName: string; default?: boolean }> = [
    ...(options?.existingRolesUsers ?? []),
  ];

  const usersRepo = {
    async findOne(q?: Record<string, unknown>) {
      const filter = (q?.filter ?? {}) as Record<string, unknown>;
      const found = users.find((u) =>
        Object.entries(filter).every(([k, v]) => u[k] === v),
      );
      if (!found) return null;
      const userRoles = rolesUsers
        .filter((ru) => ru.userId === found.id)
        .map((ru) => ({ name: ru.roleName }));
      return { ...found, roles: userRoles };
    },
    async create({ values }: { values: Record<string, unknown> }) {
      const created = { id: ++nextUserId, ...values };
      users.push(created);
      if (options?.autoAttachMemberOnCreate) {
        rolesUsers.push({ userId: created.id, roleName: 'member', default: true });
      }
      return created;
    },
  };

  const signNewTokenMock = options?.signNewToken ? vi.fn(options.signNewToken) : undefined;
  const jwtSignMock = vi.fn((payload: Record<string, unknown>) => `nb.jwt.user-${payload.userId}`);

  const app: NocoBaseApplication = {
    db: {
      getCollection(name: string) {
        if (name === 'users') {
          return { repository: usersRepo };
        }
        return undefined;
      },
      getRepository(name: string) {
        if (name === 'users') {
          return usersRepo;
        }
        if (name === 'roles') {
          return {
            async findOne(q?: Record<string, unknown>) {
              const roleName = (q?.filter as Record<string, unknown> | undefined)?.name;
              return typeof roleName === 'string' && roles.has(roleName)
                ? { name: roleName }
                : null;
            },
            async create({ values }) {
              if (typeof values.name === 'string') roles.add(values.name);
              return values;
            },
          };
        }
        if (name === 'rolesUsers') {
          return {
            async findOne(q?: Record<string, unknown>) {
              const filter = (q?.filter ?? {}) as Record<string, unknown>;
              return (
                rolesUsers.find((ru) =>
                  Object.entries(filter).every(
                    ([k, v]) => (ru as Record<string, unknown>)[k] === v,
                  ),
                ) ?? null
              );
            },
            async find(q?: Record<string, unknown>) {
              const filter = (q?.filter ?? {}) as Record<string, unknown>;
              return rolesUsers.filter((ru) =>
                Object.entries(filter).every(
                  ([k, v]) => (ru as Record<string, unknown>)[k] === v,
                ),
              );
            },
            async create({ values }) {
              const row = {
                userId: values.userId as number,
                roleName: values.roleName as string,
                default: Boolean(values.default),
              };
              rolesUsers.push(row);
              return row;
            },
          };
        }
        return undefined;
      },
    },
    authManager: {
      jwt: {
        sign: jwtSignMock,
      },
      get: signNewTokenMock
        ? vi.fn(async () => ({
            signNewToken: signNewTokenMock,
          }))
        : undefined,
      registerTypes: vi.fn(),
    },
    resourcer: {
      define: vi.fn(),
    },
    acl: {
      allow: vi.fn(),
    },
  };

  return { app, users, rolesUsers, signNewTokenMock, jwtSignMock };
}

beforeEach(() => {
  clearOidcCaches();
});

describe('RS256 JWKS verification (node:crypto native)', () => {
  const key1 = createRsaKeyPair('swb-kid-1');
  const key2 = createRsaKeyPair('swb-kid-2');
  const nowMs = 1_770_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);

  function mockJwksFetch(keys: Array<Record<string, unknown>>): typeof fetch {
    return vi.fn(async () => new Response(JSON.stringify({ keys }), { status: 200 })) as unknown as typeof fetch;
  }

  it('accepts a valid RS256 ID token and extracts union_id and verified email', async () => {
    const idToken = signJwt(
      { alg: 'RS256', typ: 'JWT', kid: key1.kid },
      {
        iss: ISSUER,
        aud: CLIENT_ID,
        sub: 'sub_001',
        union_id: 'on_demo_lead',
        name: 'Reviewer',
        email: 'lead@example.com',
        email_verified: true,
        nonce: 'nonce-abc',
        nbf: nowSec - 10,
        exp: nowSec + 300,
      },
      key1.privateKey,
    );

    const verified = await verifyIdToken(idToken, {
      expectedIssuer: ISSUER,
      expectedAudience: CLIENT_ID,
      expectedNonce: 'nonce-abc',
      jwksUri: `${ISSUER}/oidc/jwks`,
      fetchImpl: mockJwksFetch([key1.jwk]),
      nowMs,
    });

    expect(verified).toEqual({
      sub: 'sub_001',
      unionId: 'on_demo_lead',
      name: 'Reviewer',
      email: 'lead@example.com',
      emailVerified: true,
      picture: null,
    });
  });

  it('rejects ID token signed with a different RSA key', async () => {
    const forged = signJwt(
      { alg: 'RS256', typ: 'JWT', kid: key1.kid },
      {
        iss: ISSUER,
        aud: CLIENT_ID,
        sub: 'on_demo_lead',
        nonce: 'nonce-abc',
        exp: nowSec + 300,
      },
      key2.privateKey,
    );

    await expect(
      verifyIdToken(forged, {
        expectedIssuer: ISSUER,
        expectedAudience: CLIENT_ID,
        expectedNonce: 'nonce-abc',
        jwksUri: `${ISSUER}/oidc/jwks`,
        fetchImpl: mockJwksFetch([key1.jwk]),
        nowMs,
      }),
    ).rejects.toThrow('INVALID_JWT_SIGNATURE');
  });

  it('rejects expired token, future nbf, wrong aud, wrong iss, wrong nonce, and non-RS256 alg', async () => {
    const baseClaims = {
      iss: ISSUER,
      aud: CLIENT_ID,
      sub: 'on_demo_lead',
      nonce: 'nonce-abc',
      exp: nowSec + 300,
    };
    const fetchImpl = mockJwksFetch([key1.jwk]);

    const expired = signJwt({ alg: 'RS256', kid: key1.kid }, { ...baseClaims, exp: nowSec - 1 }, key1.privateKey);
    await expect(
      verifyIdToken(expired, {
        expectedIssuer: ISSUER,
        expectedAudience: CLIENT_ID,
        expectedNonce: 'nonce-abc',
        jwksUri: `${ISSUER}/oidc/jwks`,
        fetchImpl,
        nowMs,
      }),
    ).rejects.toThrow('JWT_EXPIRED');

    const notYetValid = signJwt(
      { alg: 'RS256', kid: key1.kid },
      { ...baseClaims, nbf: nowSec + 60 },
      key1.privateKey,
    );
    await expect(
      verifyIdToken(notYetValid, {
        expectedIssuer: ISSUER,
        expectedAudience: CLIENT_ID,
        expectedNonce: 'nonce-abc',
        jwksUri: `${ISSUER}/oidc/jwks`,
        fetchImpl,
        nowMs,
      }),
    ).rejects.toThrow('JWT_NOT_YET_VALID');

    const wrongAud = signJwt(
      { alg: 'RS256', kid: key1.kid },
      { ...baseClaims, aud: 'other-client' },
      key1.privateKey,
    );
    await expect(
      verifyIdToken(wrongAud, {
        expectedIssuer: ISSUER,
        expectedAudience: CLIENT_ID,
        expectedNonce: 'nonce-abc',
        jwksUri: `${ISSUER}/oidc/jwks`,
        fetchImpl,
        nowMs,
      }),
    ).rejects.toThrow('INVALID_JWT_AUD');

    const wrongIss = signJwt(
      { alg: 'RS256', kid: key1.kid },
      { ...baseClaims, iss: 'https://evil.example' },
      key1.privateKey,
    );
    await expect(
      verifyIdToken(wrongIss, {
        expectedIssuer: ISSUER,
        expectedAudience: CLIENT_ID,
        expectedNonce: 'nonce-abc',
        jwksUri: `${ISSUER}/oidc/jwks`,
        fetchImpl,
        nowMs,
      }),
    ).rejects.toThrow('INVALID_JWT_ISS');

    const wrongNonce = signJwt(
      { alg: 'RS256', kid: key1.kid },
      { ...baseClaims, nonce: 'wrong-nonce' },
      key1.privateKey,
    );
    await expect(
      verifyIdToken(wrongNonce, {
        expectedIssuer: ISSUER,
        expectedAudience: CLIENT_ID,
        expectedNonce: 'nonce-abc',
        jwksUri: `${ISSUER}/oidc/jwks`,
        fetchImpl,
        nowMs,
      }),
    ).rejects.toThrow('INVALID_JWT_NONCE');

    const badAlg = signJwt({ alg: 'HS256', kid: key1.kid }, baseClaims, key1.privateKey);
    await expect(
      verifyIdToken(badAlg, {
        expectedIssuer: ISSUER,
        expectedAudience: CLIENT_ID,
        expectedNonce: 'nonce-abc',
        jwksUri: `${ISSUER}/oidc/jwks`,
        fetchImpl,
        nowMs,
      }),
    ).rejects.toThrow('INVALID_JWT_ALG_OR_KID');
  });

  it('refreshes JWKS cache when encountering a rotated kid', async () => {
    let callCount = 0;
    const rotatingFetch = vi.fn(async () => {
      callCount += 1;
      const keys = callCount === 1 ? [key1.jwk] : [key1.jwk, key2.jwk];
      return new Response(JSON.stringify({ keys }), { status: 200 });
    }) as unknown as typeof fetch;

    const token1 = signJwt(
      { alg: 'RS256', kid: key1.kid },
      { iss: ISSUER, aud: CLIENT_ID, sub: 'on_1', nonce: 'n1', exp: nowSec + 300 },
      key1.privateKey,
    );
    await verifyIdToken(token1, {
      expectedIssuer: ISSUER,
      expectedAudience: CLIENT_ID,
      expectedNonce: 'n1',
      jwksUri: `${ISSUER}/oidc/jwks`,
      fetchImpl: rotatingFetch,
      nowMs,
    });
    expect(callCount).toBe(1);

    const token2 = signJwt(
      { alg: 'RS256', kid: key2.kid },
      { iss: ISSUER, aud: CLIENT_ID, sub: 'on_2', nonce: 'n2', exp: nowSec + 300 },
      key2.privateKey,
    );
    const verified2 = await verifyIdToken(token2, {
      expectedIssuer: ISSUER,
      expectedAudience: CLIENT_ID,
      expectedNonce: 'n2',
      jwksUri: `${ISSUER}/oidc/jwks`,
      fetchImpl: rotatingFetch,
      nowMs: nowMs + 1000,
    });
    expect(callCount).toBe(2);
    expect(verified2.unionId).toBe('on_2');
  });
});

describe('Allowlist fail-closed evaluation', () => {
  it('strictly fails closed when allowlist is empty or only contains wildcards/bare domains', () => {
    const user = {
      unionId: 'on_demo_lead',
      email: 'lead@example.com',
      emailVerified: true,
    };
    expect(evaluateAllowlist(user, '').allowed).toBe(false);
    expect(evaluateAllowlist(user, '   ,  ').allowed).toBe(false);
    expect(evaluateAllowlist(user, '*@example.com,example.com,@example.com').allowed).toBe(false);
  });

  it('rejects unverified email even when present in allowlist', () => {
    const res = evaluateAllowlist(
      {
        unionId: 'on_unknown_user',
        email: 'alice@example.com',
        emailVerified: false,
      },
      'alice@example.com',
    );
    expect(res.allowed).toBe(false);
    expect(res.code).toBe('EMAIL_UNVERIFIED');
  });

  it('allows exact union_id or verified lowercase email', () => {
    expect(
      evaluateAllowlist(
        { unionId: 'on_demo_lead', email: null, emailVerified: false },
        'on_demo_lead,alice@example.com',
      ),
    ).toEqual({ allowed: true, matchedBy: 'union_id' });

    expect(
      evaluateAllowlist(
        { unionId: 'on_other', email: 'ALICE@example.com', emailVerified: true },
        'on_demo_lead,alice@example.com',
      ),
    ).toEqual({ allowed: true, matchedBy: 'verified_email' });
  });
});

describe('Full PKCE S256 + state cookie + one-time HttpOnly ticket exchange flow', () => {
  const rsaKey = createRsaKeyPair('swb-prod-key');
  const baseNowMs = 1_770_000_000_000;

  function makeOidcFetch(options: {
    claims: (nonce: string) => Record<string, unknown>;
    onTokenRequest?: (params: URLSearchParams) => void;
    latestNonce: () => string;
  }): typeof fetch {
    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/.well-known/openid-configuration')) {
        return new Response(
          JSON.stringify({
            issuer: ISSUER,
            authorization_endpoint: `${ISSUER}/oidc/auth`,
            token_endpoint: `${ISSUER}/oidc/token`,
            jwks_uri: `${ISSUER}/oidc/jwks`,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/oidc/jwks')) {
        return new Response(JSON.stringify({ keys: [rsaKey.jwk] }), { status: 200 });
      }
      if (url.endsWith('/oidc/token')) {
        const params = new URLSearchParams(String(init?.body ?? ''));
        options.onTokenRequest?.(params);
        const nowSec = Math.floor(baseNowMs / 1000);
        const idToken = signJwt(
          { alg: 'RS256', kid: rsaKey.kid },
          {
            iss: ISSUER,
            aud: CLIENT_ID,
            nonce: options.latestNonce(),
            exp: nowSec + 300,
            ...options.claims(options.latestNonce()),
          },
          rsaKey.privateKey,
        );
        return new Response(JSON.stringify({ id_token: idToken, access_token: 'at_123' }), {
          status: 200,
        });
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;
  }

  it('executes login -> callback -> single-use exchange with ZERO JWT in redirect URL and blocks replay', async () => {
    let nowMs = baseNowMs;
    const config = makeConfig();
    const { app, users, rolesUsers } = createMockApp();
    let capturedNonce = '';
    const capturedTokenRequests: URLSearchParams[] = [];

    const fetchImpl = makeOidcFetch({
      latestNonce: () => capturedNonce,
      onTokenRequest: (p) => {
        capturedTokenRequests.push(p);
      },
      claims: () => ({
        sub: 'sub_reviewer',
        union_id: 'on_demo_lead',
        name: '张工',
        email: 'lead@example.com',
        email_verified: true,
      }),
    });

    const actions = createSwbOidcActions({
      app,
      getConfig: () => config,
      fetchImpl,
      now: () => nowMs,
    });

    // 1. Login start
    const loginReq = createMockContext({ method: 'GET', query: { returnTo: '/rd-workbench' } });
    await actions.login(loginReq.ctx, async () => {});

    expect(loginReq.ctx.status).toBe(302);
    const authorizeUrl = new URL(loginReq.getRedirect()!);
    expect(authorizeUrl.origin).toBe(ISSUER);
    expect(authorizeUrl.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(`${APP_BASE}${CALLBACK_PATH}`);
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    const codeChallenge = authorizeUrl.searchParams.get('code_challenge')!;
    const state = authorizeUrl.searchParams.get('state')!;
    capturedNonce = authorizeUrl.searchParams.get('nonce')!;

    const stateSetCookie = loginReq.getSetCookies()[0]!;
    expect(stateSetCookie).toContain(`${STATE_COOKIE_NAME}=`);
    expect(stateSetCookie).toContain('HttpOnly');
    expect(stateSetCookie).toContain('SameSite=Lax');
    expect(stateSetCookie).toContain('Secure');

    const stateCookiePair = extractCookiePair(loginReq.getSetCookies(), STATE_COOKIE_NAME)!;
    const rawStateToken = parseCookies(stateCookiePair)[STATE_COOKIE_NAME];
    const openedState = openToken<OidcStatePayload>(
      rawStateToken,
      'swb-nb-oidc-state-v1',
      deriveSigningKey(config),
    )!;
    expect(computePkceChallenge(openedState.codeVerifier)).toBe(codeChallenge);

    // 2. Callback
    const cbReq = createMockContext({
      method: 'GET',
      query: { code: 'auth-code-999', state },
      headers: { cookie: stateCookiePair },
    });
    await actions.callback(cbReq.ctx, async () => {});

    expect(cbReq.ctx.status).toBe(302);
    expect(capturedTokenRequests[0]?.get('code_verifier')).toBe(openedState.codeVerifier);
    expect(capturedTokenRequests[0]?.get('redirect_uri')).toBe(`${APP_BASE}${CALLBACK_PATH}`);

    // Verify redirect URL has ZERO JWT / token / ticket
    const redirectLocation = cbReq.getRedirect()!;
    expect(redirectLocation).toBe(`${APP_BASE}/rd-workbench?oidc_complete=1`);
    expect(redirectLocation).not.toContain('nb.jwt');
    expect(redirectLocation).not.toContain('token=');
    expect(redirectLocation).not.toContain('ticket=');

    // Verify HttpOnly ticket cookie issued and state cookie cleared
    const cbCookies = cbReq.getSetCookies();
    const ticketCookieHeader = cbCookies.find((c) => c.startsWith(`${TICKET_COOKIE_NAME}=`))!;
    expect(ticketCookieHeader).toContain('HttpOnly');
    expect(ticketCookieHeader).toContain('SameSite=Lax');
    expect(ticketCookieHeader).toContain('Secure');
    expect(ticketCookieHeader).toContain('Max-Age=60');
    const clearedStateHeader = cbCookies.find((c) => c.startsWith(`${STATE_COOKIE_NAME}=`))!;
    expect(clearedStateHeader).toContain('Max-Age=0');

    // Verify user provisioned with deterministic username + default role rd_builder
    expect(users).toHaveLength(1);
    expect(users[0].username).toBe(deterministicOidcUsername('on_demo_lead'));
    expect(rolesUsers).toEqual([{ userId: users[0].id, roleName: 'rd_builder', default: true }]);

    // 3. First exchange succeeds once
    const ticketCookiePair = extractCookiePair(cbCookies, TICKET_COOKIE_NAME)!;
    const ex1 = createMockContext({
      method: 'POST',
      headers: {
        cookie: ticketCookiePair,
        origin: APP_BASE,
      },
    });
    await actions.exchange(ex1.ctx, async () => {});

    expect(ex1.ctx.status).toBe(200);
    expect(ex1.getHeader('cache-control')).toBe('no-store');
    expect(ex1.getSetCookies()[0]).toContain(`${TICKET_COOKIE_NAME}=;`);
    expect(ex1.getSetCookies()[0]).toContain('Max-Age=0');
    expect(ex1.ctx.body).toEqual({
      token: `nb.jwt.user-${users[0].id}`,
      user: {
        id: users[0].id,
        username: deterministicOidcUsername('on_demo_lead'),
        nickname: '张工',
        email: 'lead@example.com',
      },
      authenticator: 'swb-oidc',
    });

    // 4. Second replay with same ticket cookie MUST return 401
    const ex2 = createMockContext({
      method: 'POST',
      headers: {
        cookie: ticketCookiePair,
        origin: APP_BASE,
      },
    });
    await actions.exchange(ex2.ctx, async () => {});
    expect(ex2.ctx.status).toBe(401);
    expect((ex2.ctx.body as { error: { code: string } }).error.code).toBe('OIDC_TICKET_REPLAYED');
  });

  it('rejects tampered state cookie, expired state cookie, and mismatched state param', async () => {
    let nowMs = baseNowMs;
    const config = makeConfig();
    const { app } = createMockApp();
    const actions = createSwbOidcActions({
      app,
      getConfig: () => config,
      fetchImpl: makeOidcFetch({
        latestNonce: () => 'n',
        claims: () => ({ sub: 'on_demo_lead' }),
      }),
      now: () => nowMs,
    });

    const loginReq = createMockContext({ method: 'GET' });
    await actions.login(loginReq.ctx, async () => {});
    const authorizeUrl = new URL(loginReq.getRedirect()!);
    const state = authorizeUrl.searchParams.get('state')!;
    const stateCookiePair = extractCookiePair(loginReq.getSetCookies(), STATE_COOKIE_NAME)!;

    // Tampered cookie signature
    const tampered = createMockContext({
      method: 'GET',
      query: { code: 'c1', state },
      headers: { cookie: `${stateCookiePair}tampered` },
    });
    await actions.callback(tampered.ctx, async () => {});
    expect(tampered.ctx.status).toBe(401);

    // Mismatched state param
    const wrongState = createMockContext({
      method: 'GET',
      query: { code: 'c1', state: 'wrong-state-value' },
      headers: { cookie: stateCookiePair },
    });
    await actions.callback(wrongState.ctx, async () => {});
    expect(wrongState.ctx.status).toBe(401);

    // Expired state cookie (> 10m)
    nowMs = baseNowMs + 10 * 60 * 1000 + 1;
    const expiredState = createMockContext({
      method: 'GET',
      query: { code: 'c1', state },
      headers: { cookie: stateCookiePair },
    });
    await actions.callback(expiredState.ctx, async () => {});
    expect(expiredState.ctx.status).toBe(401);
  });

  it('fails closed (403) when allowlist is empty or user is not allowlisted, and (503) when secret is missing', async () => {
    const { app } = createMockApp();

    // Missing client secret => 503
    const missingSecretActions = createSwbOidcActions({
      app,
      getConfig: () => makeConfig({ clientSecret: '' }),
    });
    const r503 = createMockContext({ method: 'GET' });
    await missingSecretActions.login(r503.ctx, async () => {});
    expect(r503.ctx.status).toBe(503);

    // Empty allowlist => 403 on login
    const emptyAllowlistActions = createSwbOidcActions({
      app,
      getConfig: () => makeConfig({ allowlistRaw: '' }),
    });
    const r403Login = createMockContext({ method: 'GET' });
    await emptyAllowlistActions.login(r403Login.ctx, async () => {});
    expect(r403Login.ctx.status).toBe(403);

    // Unverified email / non-allowlisted user => 403 on callback
    let capturedNonce = '';
    const config = makeConfig({ allowlistRaw: 'alice@example.com' });
    const actions = createSwbOidcActions({
      app,
      getConfig: () => config,
      fetchImpl: makeOidcFetch({
        latestNonce: () => capturedNonce,
        claims: () => ({
          sub: 'on_not_allowed',
          email: 'alice@example.com',
          email_verified: false,
        }),
      }),
      now: () => baseNowMs,
    });

    const loginReq = createMockContext({ method: 'GET' });
    await actions.login(loginReq.ctx, async () => {});
    const authUrl = new URL(loginReq.getRedirect()!);
    capturedNonce = authUrl.searchParams.get('nonce')!;
    const stateCookiePair = extractCookiePair(loginReq.getSetCookies(), STATE_COOKIE_NAME)!;

    const cbReq = createMockContext({
      method: 'GET',
      query: { code: 'c1', state: authUrl.searchParams.get('state')! },
      headers: { cookie: stateCookiePair },
    });
    await actions.callback(cbReq.ctx, async () => {});
    expect(cbReq.ctx.status).toBe(403);
    expect(cbReq.getRedirect()).toBeNull();
  });

  it('rejects expired ticket cookie, cross-origin exchange, and non-POST exchange', async () => {
    let nowMs = baseNowMs;
    const config = makeConfig();
    const { app } = createMockApp();
    const actions = createSwbOidcActions({
      app,
      getConfig: () => config,
      now: () => nowMs,
    });

    const { ticketId, expiresAt } = actions.ticketStore.issue(
      {
        token: 'nb.jwt.1',
        user: { id: 1, username: 'oidc_1', nickname: 'Test', email: null },
      },
      nowMs,
    );
    const sealed = sealToken(
      { ticketId, expiresAt },
      'swb-nb-oidc-ticket-v1',
      deriveSigningKey(config),
    );

    // Wrong HTTP method -> 405
    const wrongMethod = createMockContext({
      method: 'GET',
      headers: { cookie: `${TICKET_COOKIE_NAME}=${sealed}` },
    });
    await actions.exchange(wrongMethod.ctx, async () => {});
    expect(wrongMethod.ctx.status).toBe(405);

    // Cross-origin -> 403
    const badOrigin = createMockContext({
      method: 'POST',
      headers: {
        cookie: `${TICKET_COOKIE_NAME}=${sealed}`,
        origin: 'https://evil.example',
      },
    });
    await actions.exchange(badOrigin.ctx, async () => {});
    expect(badOrigin.ctx.status).toBe(403);

    // Expired ticket (> 60s) -> 401
    nowMs = baseNowMs + 61_000;
    const expired = createMockContext({
      method: 'POST',
      headers: {
        cookie: `${TICKET_COOKIE_NAME}=${sealed}`,
        origin: APP_BASE,
      },
    });
    await actions.exchange(expired.ctx, async () => {});
    expect(expired.ctx.status).toBe(401);
  });

  it('refuses email-only linking to root/admin accounts (403) while linking non-admin accounts and adding default role', async () => {
    // 1. Existing root account matched only by verified email -> MUST refuse with 403
    const rootConfig = makeConfig({ allowlistRaw: 'admin@example.com' });
    const rootSetup = createMockApp({
      existingUsers: [{ id: 1, username: 'nocobase', nickname: 'Super Admin', email: 'admin@example.com' }],
      existingRolesUsers: [{ userId: 1, roleName: 'root', default: true }],
    });
    let capturedNonce = '';
    const rootActions = createSwbOidcActions({
      app: rootSetup.app,
      getConfig: () => rootConfig,
      fetchImpl: makeOidcFetch({
        latestNonce: () => capturedNonce,
        claims: () => ({
          sub: 'on_attacker_or_new_feishu',
          name: 'Admin Feishu',
          email: 'admin@example.com',
          email_verified: true,
        }),
      }),
      now: () => baseNowMs,
    });

    const loginRoot = createMockContext({ method: 'GET' });
    await rootActions.login(loginRoot.ctx, async () => {});
    const authUrlRoot = new URL(loginRoot.getRedirect()!);
    capturedNonce = authUrlRoot.searchParams.get('nonce')!;
    const rootStateCookie = extractCookiePair(loginRoot.getSetCookies(), STATE_COOKIE_NAME)!;

    const cbRoot = createMockContext({
      method: 'GET',
      query: { code: 'c-root', state: authUrlRoot.searchParams.get('state')! },
      headers: { cookie: rootStateCookie },
    });
    await rootActions.callback(cbRoot.ctx, async () => {});
    expect(cbRoot.ctx.status).toBe(403);
    expect((cbRoot.ctx.body as { error: { code: string } }).error.code).toBe(
      'OIDC_ADMIN_EMAIL_LINK_FORBIDDEN',
    );
    expect(cbRoot.getRedirect()).toBeNull();
    expect(rootActions.ticketStore.size()).toBe(0);

    // 2. Existing regular (non-admin) user matched by verified email -> allowed + gets rd_builder added if missing
    const aliceConfig = makeConfig({ allowlistRaw: 'alice@example.com' });
    const aliceSetup = createMockApp({
      existingUsers: [{ id: 42, username: 'alice', nickname: 'Alice', email: 'alice@example.com' }],
      existingRolesUsers: [{ userId: 42, roleName: 'member', default: true }],
    });
    const aliceActions = createSwbOidcActions({
      app: aliceSetup.app,
      getConfig: () => aliceConfig,
      fetchImpl: makeOidcFetch({
        latestNonce: () => capturedNonce,
        claims: () => ({
          sub: 'on_alice_new',
          name: 'Alice Feishu',
          email: 'Alice@example.com',
          email_verified: true,
        }),
      }),
      now: () => baseNowMs,
    });

    const loginAlice = createMockContext({ method: 'GET' });
    await aliceActions.login(loginAlice.ctx, async () => {});
    const authUrlAlice = new URL(loginAlice.getRedirect()!);
    capturedNonce = authUrlAlice.searchParams.get('nonce')!;
    const aliceStateCookie = extractCookiePair(loginAlice.getSetCookies(), STATE_COOKIE_NAME)!;

    const cbAlice = createMockContext({
      method: 'GET',
      query: { code: 'c-alice', state: authUrlAlice.searchParams.get('state')! },
      headers: { cookie: aliceStateCookie },
    });
    await aliceActions.callback(cbAlice.ctx, async () => {});
    expect(cbAlice.ctx.status).toBe(302);
    expect(aliceSetup.users).toHaveLength(1);
    expect(aliceSetup.rolesUsers).toEqual([
      { userId: 42, roleName: 'member', default: true },
      { userId: 42, roleName: 'rd_builder', default: false },
    ]);
  });

  it('mints JWT via BaseAuth signNewToken when available and attaches rd_builder even after member auto-bind', async () => {
    const config = makeConfig({ allowlistRaw: 'on_new_builder' });
    const setup = createMockApp({
      autoAttachMemberOnCreate: true,
      signNewToken: (uid) => `policy.signed.token.${uid}`,
    });
    let capturedNonce = '';
    const actions = createSwbOidcActions({
      app: setup.app,
      getConfig: () => config,
      fetchImpl: makeOidcFetch({
        latestNonce: () => capturedNonce,
        claims: () => ({
          sub: 'on_new_builder',
          name: '新研发成员',
          email: 'builder@example.com',
          email_verified: true,
        }),
      }),
      now: () => baseNowMs,
    });

    const loginReq = createMockContext({ method: 'GET' });
    await actions.login(loginReq.ctx, async () => {});
    const authUrl = new URL(loginReq.getRedirect()!);
    capturedNonce = authUrl.searchParams.get('nonce')!;
    const stateCookie = extractCookiePair(loginReq.getSetCookies(), STATE_COOKIE_NAME)!;

    const cbReq = createMockContext({
      method: 'GET',
      query: { code: 'c-builder', state: authUrl.searchParams.get('state')! },
      headers: { cookie: stateCookie },
    });
    await actions.callback(cbReq.ctx, async () => {});
    expect(cbReq.ctx.status).toBe(302);

    // BaseAuth.signNewToken was used instead of raw authManager.jwt.sign
    expect(setup.signNewTokenMock).toHaveBeenCalledTimes(1);
    expect(setup.signNewTokenMock).toHaveBeenCalledWith(setup.users[0].id);
    expect(setup.jwtSignMock).not.toHaveBeenCalled();

    // rd_builder was attached even though NocoBase auto-attached 'member' during user create
    expect(setup.rolesUsers).toEqual([
      { userId: setup.users[0].id, roleName: 'member', default: true },
      { userId: setup.users[0].id, roleName: 'rd_builder', default: true },
    ]);

    // Exchange returns the policy-signed token
    const ticketCookie = extractCookiePair(cbReq.getSetCookies(), TICKET_COOKIE_NAME)!;
    const exReq = createMockContext({
      method: 'POST',
      headers: { cookie: ticketCookie, origin: APP_BASE },
    });
    await actions.exchange(exReq.ctx, async () => {});
    expect(exReq.ctx.status).toBe(200);
    expect((exReq.ctx.body as { token: string }).token).toBe(`policy.signed.token.${setup.users[0].id}`);
  });

  it('prevents open redirects via malicious returnTo and never leaks secrets or allowlist in status', async () => {
    const config = makeConfig({
      clientSecret: 'very-secret-value-never-expose',
      allowlistRaw: 'on_secret_union_id,alice@example.com',
    });
    const { app } = createMockApp();
    const actions = createSwbOidcActions({
      app,
      getConfig: () => config,
      fetchImpl: makeOidcFetch({
        latestNonce: () => 'n',
        claims: () => ({ sub: 'on_secret_union_id' }),
      }),
      now: () => baseNowMs,
    });

    // Open redirect attempts must fall back to /rd-workbench
    for (const badReturnTo of ['https://evil.example/phish', '//evil.example', '/\\evil']) {
      const loginReq = createMockContext({ method: 'GET', query: { returnTo: badReturnTo } });
      await actions.login(loginReq.ctx, async () => {});
      expect(loginReq.ctx.status).toBe(302);
      const stateCookiePair = extractCookiePair(loginReq.getSetCookies(), STATE_COOKIE_NAME)!;
      const rawStateToken = parseCookies(stateCookiePair)[STATE_COOKIE_NAME];
      const opened = openToken<OidcStatePayload>(
        rawStateToken,
        'swb-nb-oidc-state-v1',
        deriveSigningKey(config),
      )!;
      expect(opened.returnTo).toBe('/rd-workbench');
    }

    // Status action exposes readiness booleans only — zero secret or allowlist values
    const statusReq = createMockContext({ method: 'GET' });
    await actions.status(statusReq.ctx, async () => {});
    expect(statusReq.ctx.status).toBe(200);
    const serialized = JSON.stringify(statusReq.ctx.body);
    expect(serialized).not.toContain('very-secret-value-never-expose');
    expect(serialized).not.toContain('on_secret_union_id');
    expect(serialized).not.toContain('alice@example.com');
    expect(statusReq.ctx.body).toEqual(
      expect.objectContaining({
        authenticatorName: 'swb-oidc',
        configured: true,
        allowlistConfigured: true,
        callbackUrl: `${APP_BASE}${CALLBACK_PATH}`,
      }),
    );
  });
});
