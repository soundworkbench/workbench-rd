"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/server/index.ts
var index_exports = {};
__export(index_exports, {
  AUTH_TYPE: () => AUTH_TYPE,
  CALLBACK_PATH: () => CALLBACK_PATH,
  DEFAULT_APP_BASE_URL: () => DEFAULT_APP_BASE_URL,
  DEFAULT_AUTH_BASE_URL: () => DEFAULT_AUTH_BASE_URL,
  DEFAULT_CLIENT_ID: () => DEFAULT_CLIENT_ID,
  DEFAULT_RETURN_TO: () => DEFAULT_RETURN_TO,
  DEFAULT_ROLE: () => DEFAULT_ROLE,
  EXCHANGE_PATH: () => EXCHANGE_PATH,
  LOGIN_PATH: () => LOGIN_PATH,
  OidcProvisionError: () => OidcProvisionError,
  OneTimeTicketStore: () => OneTimeTicketStore,
  PluginAuthOidcServer: () => PluginAuthOidcServer,
  RESOURCE_NAME: () => RESOURCE_NAME,
  STATE_COOKIE_NAME: () => STATE_COOKIE_NAME,
  STATUS_PATH: () => STATUS_PATH,
  SwbOidcAuth: () => SwbOidcAuth,
  TICKET_COOKIE_NAME: () => TICKET_COOKIE_NAME,
  base64UrlDecode: () => base64UrlDecode,
  base64UrlEncode: () => base64UrlEncode,
  buildCookieHeader: () => buildCookieHeader,
  clearOidcCaches: () => clearOidcCaches,
  computePkceChallenge: () => computePkceChallenge,
  countAllowlistEntries: () => countAllowlistEntries,
  createSwbOidcActions: () => createSwbOidcActions,
  default: () => PluginAuthOidcServer,
  deriveSigningKey: () => deriveSigningKey,
  deterministicOidcUsername: () => deterministicOidcUsername,
  ensureDefaultOidcAuthenticator: () => ensureDefaultOidcAuthenticator,
  evaluateAllowlist: () => evaluateAllowlist,
  exchangeAuthorizationCode: () => exchangeAuthorizationCode,
  fetchJwksKeys: () => fetchJwksKeys,
  fetchOidcDiscovery: () => fetchOidcDiscovery,
  getCallbackUrl: () => getCallbackUrl,
  isHttpsOrigin: () => isHttpsOrigin,
  isOidcConfigured: () => isOidcConfigured,
  loadOidcConfig: () => loadOidcConfig,
  openToken: () => openToken,
  parseAllowlist: () => parseAllowlist,
  parseCookies: () => parseCookies,
  provisionAndSignNocoBaseUser: () => provisionAndSignNocoBaseUser,
  randomUrlSafe: () => randomUrlSafe,
  safeReturnPath: () => safeReturnPath,
  sealToken: () => sealToken,
  verifyIdToken: () => verifyIdToken
});
module.exports = __toCommonJS(index_exports);

// src/server/plugin.ts
var import_server = require("@nocobase/server");

// src/server/auth-type.ts
var import_auth = require("@nocobase/auth");

// src/server/constants.ts
var AUTH_TYPE = "swb-oidc";
var RESOURCE_NAME = "swbOidc";
var STATE_COOKIE_NAME = "swb_nb_oidc_state";
var TICKET_COOKIE_NAME = "swb_nb_oidc_ticket";
var STATE_COOKIE_PURPOSE = "swb-nb-oidc-state-v1";
var TICKET_COOKIE_PURPOSE = "swb-nb-oidc-ticket-v1";
var STATE_TTL_SECONDS = 10 * 60;
var TICKET_TTL_SECONDS = 60;
var DISCOVERY_CACHE_TTL_MS = 10 * 60 * 1e3;
var OIDC_HTTP_TIMEOUT_MS = 6e3;
var LOGIN_PATH = "/api/swbOidc:login";
var CALLBACK_PATH = "/api/swbOidc:callback";
var EXCHANGE_PATH = "/api/swbOidc:exchange";
var STATUS_PATH = "/api/swbOidc:status";
var DEFAULT_CLIENT_ID = "nocobase";
var DEFAULT_AUTH_BASE_URL = "https://auth.example.com";
var DEFAULT_APP_BASE_URL = "https://workbench.example.com";
var DEFAULT_ROLE = "rd_builder";
var DEFAULT_RETURN_TO = "/rd-workbench";

// src/server/auth-type.ts
var SwbOidcAuth = class extends import_auth.BaseAuth {
  constructor(config) {
    const userCollection = config.userCollection ?? config.ctx?.db?.getCollection?.("users") ?? config.ctx?.app?.db?.getCollection?.("users");
    super({
      ...config,
      userCollection
    });
  }
  /**
   * Direct passwordless signIn via /api/auth:signIn is intentionally disabled;
   * OIDC authentication enters via /api/swbOidc:login -> :callback -> :exchange.
   * Standard JWT validation on subsequent requests is inherited from BaseAuth.check().
   */
  async validate() {
    const err = new Error(`Please sign in via Feishu OIDC (${LOGIN_PATH})`);
    err.status = 400;
    throw err;
  }
};

// src/server/config.ts
var import_node_crypto = require("node:crypto");
function stripTrailingSlashes(url) {
  return url.trim().replace(/\/+$/, "");
}
function loadOidcConfig(env = process.env) {
  return {
    clientId: (env.NOCOBASE_OIDC_CLIENT_ID || DEFAULT_CLIENT_ID).trim() || DEFAULT_CLIENT_ID,
    clientSecret: (env.NOCOBASE_OIDC_CLIENT_SECRET || "").trim(),
    authBaseUrl: stripTrailingSlashes(env.NOCOBASE_OIDC_AUTH_BASE_URL || DEFAULT_AUTH_BASE_URL),
    appBaseUrl: stripTrailingSlashes(env.NOCOBASE_OIDC_APP_BASE_URL || DEFAULT_APP_BASE_URL),
    allowlistRaw: (env.NOCOBASE_OIDC_ALLOWLIST || "").trim(),
    defaultRole: (env.NOCOBASE_OIDC_DEFAULT_ROLE || DEFAULT_ROLE).trim() || DEFAULT_ROLE,
    defaultReturnTo: safeReturnPath(env.NOCOBASE_OIDC_RETURN_TO) || DEFAULT_RETURN_TO,
    appKey: (env.APP_KEY || "").trim(),
    nodeEnv: (env.NODE_ENV || "production").trim()
  };
}
function isOidcConfigured(config) {
  return Boolean(
    config.clientId && config.clientSecret && config.authBaseUrl && config.appBaseUrl
  );
}
function deriveSigningKey(config) {
  if (!config.clientSecret) {
    throw new Error("OIDC_CLIENT_SECRET_MISSING");
  }
  const ikm = config.appKey ? `${config.clientSecret}:${config.appKey}` : config.clientSecret;
  return Buffer.from(
    (0, import_node_crypto.hkdfSync)(
      "sha256",
      Buffer.from(ikm, "utf8"),
      Buffer.from("soundworkbench-nocobase-oidc-v1", "utf8"),
      Buffer.from("cookie-hmac-key", "utf8"),
      32
    )
  );
}
function isHttpsOrigin(url) {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}
function getCallbackUrl(config) {
  return new URL(CALLBACK_PATH, `${config.appBaseUrl}/`).toString();
}
function safeReturnPath(path, fallback = DEFAULT_RETURN_TO) {
  if (!path) return fallback;
  const trimmed = path.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\") || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

// src/server/oidc.ts
var import_node_crypto2 = require("node:crypto");
var discoveryCache = /* @__PURE__ */ new Map();
var jwksCache = /* @__PURE__ */ new Map();
function clearOidcCaches() {
  discoveryCache.clear();
  jwksCache.clear();
}
function base64UrlEncode(input) {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - normalized.length % 4) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64");
}
function randomUrlSafe(byteLength = 32) {
  return base64UrlEncode((0, import_node_crypto2.randomBytes)(byteLength));
}
function computePkceChallenge(codeVerifier) {
  return base64UrlEncode((0, import_node_crypto2.createHash)("sha256").update(codeVerifier, "utf8").digest());
}
function deterministicOidcUsername(unionId) {
  const hash = (0, import_node_crypto2.createHash)("sha256").update(unionId.trim(), "utf8").digest("hex").slice(0, 16);
  return `oidc_${hash}`;
}
function safeStringEqual(a, b) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return (0, import_node_crypto2.timingSafeEqual)(bufA, bufB);
}
function hmacSign(payload, purpose, key) {
  return base64UrlEncode(
    (0, import_node_crypto2.createHmac)("sha256", key).update(`${purpose}.${payload}`, "utf8").digest()
  );
}
function sealToken(payload, purpose, key) {
  const keyLen = typeof key === "string" ? Buffer.byteLength(key, "utf8") : key.byteLength;
  if (keyLen < 32) {
    throw new Error("SIGNING_KEY_TOO_SHORT");
  }
  const encoded = base64UrlEncode(Buffer.from(JSON.stringify(payload), "utf8"));
  const signature = hmacSign(encoded, purpose, key);
  return `${encoded}.${signature}`;
}
function openToken(token, purpose, key) {
  if (!token) return null;
  const keyLen = typeof key === "string" ? Buffer.byteLength(key, "utf8") : key.byteLength;
  if (keyLen < 32) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;
  const expected = hmacSign(encoded, purpose, key);
  if (!safeStringEqual(signature, expected)) {
    return null;
  }
  try {
    return JSON.parse(base64UrlDecode(encoded).toString("utf8"));
  } catch {
    return null;
  }
}
function buildCookieHeader(name, value, maxAgeSeconds, secure) {
  const parts = [
    `${name}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
function parseCookies(cookieHeader) {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
  const out = {};
  if (!raw) return out;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      out[key] = val;
    }
  }
  return out;
}
function parseAllowlist(allowlistRaw) {
  const unionIds = /* @__PURE__ */ new Set();
  const emails = /* @__PURE__ */ new Set();
  const entries = allowlistRaw.split(",").map((item) => item.trim()).filter(Boolean);
  for (const entry of entries) {
    if (entry.includes("*")) continue;
    if (entry.includes("@")) {
      const lower = entry.toLowerCase();
      const atIndex = lower.indexOf("@");
      if (atIndex > 0 && lower.indexOf("@", atIndex + 1) === -1) {
        const domain = lower.slice(atIndex + 1);
        if (domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".")) {
          emails.add(lower);
        }
      }
    } else if (!entry.includes(".")) {
      unionIds.add(entry);
    }
  }
  return { unionIds, emails };
}
function countAllowlistEntries(allowlistRaw) {
  const parsed = parseAllowlist(allowlistRaw);
  return parsed.unionIds.size + parsed.emails.size;
}
function evaluateAllowlist(user, allowlistRaw) {
  const { unionIds, emails } = parseAllowlist(allowlistRaw);
  if (unionIds.size === 0 && emails.size === 0) {
    return {
      allowed: false,
      code: "ALLOWLIST_EMPTY",
      reason: "NOCOBASE_OIDC_ALLOWLIST \u672A\u914D\u7F6E\uFF0C\u7CFB\u7EDF\u5DF2\u9ED8\u8BA4\u62D2\u7EDD\u8BBF\u95EE\u3002"
    };
  }
  const trimmedUnionId = user.unionId.trim();
  const trimmedSub = user.sub?.trim() || "";
  if (trimmedUnionId && unionIds.has(trimmedUnionId) || trimmedSub && unionIds.has(trimmedSub)) {
    return { allowed: true, matchedBy: "union_id" };
  }
  if (user.emailVerified === true && user.email) {
    const normalizedEmail = user.email.trim().toLowerCase();
    if (emails.has(normalizedEmail)) {
      return { allowed: true, matchedBy: "verified_email" };
    }
  }
  if (user.email && !user.emailVerified) {
    return {
      allowed: false,
      code: "EMAIL_UNVERIFIED",
      reason: "\u5F53\u524D\u8D26\u53F7\u90AE\u7BB1\u5C1A\u672A\u901A\u8FC7\u9A8C\u8BC1\u4E14\u672A\u547D\u4E2D\u98DE\u4E66\u8D26\u53F7\u767D\u540D\u5355\uFF0C\u6682\u65E0\u6CD5\u767B\u5F55\u3002"
    };
  }
  return {
    allowed: false,
    code: "NOT_ALLOWLISTED",
    reason: "\u5F53\u524D\u8D26\u53F7\u6682\u672A\u5F00\u901A\u8BBF\u95EE\u6743\u9650\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u52A0\u5165\u767D\u540D\u5355\u3002"
  };
}
async function fetchJsonWithTimeout(url, init, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OIDC_HTTP_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      ...init,
      signal: controller.signal
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}
async function fetchOidcDiscovery(authBaseUrl, fetchImpl = fetch, nowMs = Date.now()) {
  const cached = discoveryCache.get(authBaseUrl);
  if (cached && cached.expiresAt > nowMs) {
    return cached.value;
  }
  const discoveryUrl = `${authBaseUrl}/.well-known/openid-configuration`;
  const { ok, data } = await fetchJsonWithTimeout(discoveryUrl, { method: "GET" }, fetchImpl);
  if (!ok || !data || typeof data !== "object") {
    throw new Error("OIDC_DISCOVERY_FAILED");
  }
  const doc = data;
  const issuer = typeof doc.issuer === "string" ? doc.issuer.trim() : "";
  const authorization_endpoint = typeof doc.authorization_endpoint === "string" ? doc.authorization_endpoint.trim() : "";
  const token_endpoint = typeof doc.token_endpoint === "string" ? doc.token_endpoint.trim() : "";
  const jwks_uri = typeof doc.jwks_uri === "string" && doc.jwks_uri.trim() ? doc.jwks_uri.trim() : `${authBaseUrl}/oidc/jwks`;
  if (!issuer || !authorization_endpoint || !token_endpoint) {
    throw new Error("OIDC_DISCOVERY_INVALID");
  }
  const value = {
    issuer,
    authorization_endpoint,
    token_endpoint,
    jwks_uri
  };
  discoveryCache.set(authBaseUrl, {
    value,
    expiresAt: nowMs + DISCOVERY_CACHE_TTL_MS
  });
  return value;
}
async function fetchJwksKeys(jwksUri, fetchImpl = fetch, nowMs = Date.now(), forceRefresh = false) {
  if (!forceRefresh) {
    const cached = jwksCache.get(jwksUri);
    if (cached && cached.expiresAt > nowMs) {
      return cached.value;
    }
  }
  const { ok, data } = await fetchJsonWithTimeout(jwksUri, { method: "GET" }, fetchImpl);
  if (!ok || !data || typeof data !== "object" || !Array.isArray(data.keys)) {
    throw new Error("OIDC_JWKS_FAILED");
  }
  const keys = data.keys;
  jwksCache.set(jwksUri, {
    value: keys,
    expiresAt: nowMs + DISCOVERY_CACHE_TTL_MS
  });
  return keys;
}
function decodeJwtSegment(segment) {
  try {
    const parsed = JSON.parse(base64UrlDecode(segment).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("INVALID_JWT_SEGMENT");
    }
    return parsed;
  } catch {
    throw new Error("INVALID_JWT_FORMAT");
  }
}
async function verifyIdToken(idToken, options) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? Date.now();
  const parts = idToken.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error("INVALID_JWT_FORMAT");
  }
  const header = decodeJwtSegment(parts[0]);
  const claims = decodeJwtSegment(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid.trim()) {
    throw new Error("INVALID_JWT_ALG_OR_KID");
  }
  if (claims.iss !== options.expectedIssuer) {
    throw new Error("INVALID_JWT_ISS");
  }
  const audValid = claims.aud === options.expectedAudience || Array.isArray(claims.aud) && claims.aud.includes(options.expectedAudience);
  if (!audValid) {
    throw new Error("INVALID_JWT_AUD");
  }
  if (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== void 0 && claims.azp !== options.expectedAudience) {
    throw new Error("INVALID_JWT_AZP");
  }
  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp * 1e3 <= nowMs) {
    throw new Error("JWT_EXPIRED");
  }
  if (claims.nbf !== void 0) {
    if (typeof claims.nbf !== "number" || !Number.isFinite(claims.nbf) || claims.nbf * 1e3 > nowMs) {
      throw new Error("JWT_NOT_YET_VALID");
    }
  }
  if (typeof claims.nonce !== "string" || !claims.nonce || !safeStringEqual(claims.nonce, options.expectedNonce)) {
    throw new Error("INVALID_JWT_NONCE");
  }
  if (typeof claims.sub !== "string" || !claims.sub.trim()) {
    throw new Error("INVALID_JWT_SUB");
  }
  let keys = await fetchJwksKeys(options.jwksUri, fetchImpl, nowMs, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchJwksKeys(options.jwksUri, fetchImpl, nowMs, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error("JWKS_KID_NOT_FOUND");
  }
  if (jwk.kty !== "RSA") {
    throw new Error("INVALID_JWK_KTY");
  }
  if (jwk.use && jwk.use !== "sig") {
    throw new Error("INVALID_JWK_USE");
  }
  if (jwk.alg && jwk.alg !== "RS256") {
    throw new Error("INVALID_JWK_ALG");
  }
  let signatureValid = false;
  try {
    const publicKey = (0, import_node_crypto2.createPublicKey)({ key: jwk, format: "jwk" });
    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, "utf8");
    const signatureBytes = base64UrlDecode(parts[2]);
    signatureValid = (0, import_node_crypto2.verify)("RSA-SHA256", signingInput, publicKey, signatureBytes);
  } catch {
    throw new Error("INVALID_JWT_SIGNATURE");
  }
  if (!signatureValid) {
    throw new Error("INVALID_JWT_SIGNATURE");
  }
  const sub = claims.sub.trim();
  const unionId = typeof claims.union_id === "string" && claims.union_id.trim() ? claims.union_id.trim() : sub;
  const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : unionId;
  const email = typeof claims.email === "string" && claims.email.trim() ? claims.email.trim() : null;
  const emailVerified = claims.email_verified === true;
  const picture = typeof claims.picture === "string" && claims.picture.trim() ? claims.picture.trim() : null;
  return { sub, unionId, name, email, emailVerified, picture };
}
async function exchangeAuthorizationCode(options) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: options.code,
    redirect_uri: options.redirectUri,
    client_id: options.clientId,
    client_secret: options.clientSecret,
    code_verifier: options.codeVerifier
  });
  const res = await fetchJsonWithTimeout(
    options.tokenEndpoint,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    },
    fetchImpl
  );
  const payload = res.data && typeof res.data === "object" ? res.data : null;
  const idToken = payload && typeof payload.id_token === "string" ? payload.id_token : "";
  if (!res.ok || !idToken) {
    throw new Error("OIDC_TOKEN_EXCHANGE_FAILED");
  }
  const accessToken = payload && typeof payload.access_token === "string" ? payload.access_token : void 0;
  return { idToken, accessToken };
}

// src/server/ticket-store.ts
var import_node_crypto3 = require("node:crypto");
var DEFAULT_MAX_TICKETS = 2048;
function base64Url(buf) {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
var OneTimeTicketStore = class {
  entries = /* @__PURE__ */ new Map();
  ttlMs;
  maxEntries;
  constructor(options) {
    this.ttlMs = (options?.ttlSeconds ?? TICKET_TTL_SECONDS) * 1e3;
    this.maxEntries = options?.maxEntries ?? DEFAULT_MAX_TICKETS;
  }
  issue(payload, nowMs = Date.now()) {
    this.pruneExpired(nowMs);
    if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== void 0) {
        this.entries.delete(oldestKey);
      }
    }
    const ticketId = base64Url((0, import_node_crypto3.randomBytes)(32));
    const expiresAt = nowMs + this.ttlMs;
    this.entries.set(ticketId, {
      token: payload.token,
      user: payload.user,
      expiresAt
    });
    return { ticketId, expiresAt };
  }
  consume(ticketId, nowMs = Date.now()) {
    if (!ticketId) return null;
    const entry = this.entries.get(ticketId);
    if (!entry) return null;
    this.entries.delete(ticketId);
    if (entry.expiresAt <= nowMs) {
      return null;
    }
    return entry;
  }
  pruneExpired(nowMs = Date.now()) {
    for (const [id, entry] of this.entries.entries()) {
      if (entry.expiresAt <= nowMs) {
        this.entries.delete(id);
      }
    }
  }
  size() {
    return this.entries.size;
  }
  clear() {
    this.entries.clear();
  }
};

// src/server/user-provisioning.ts
var PRIVILEGED_ROLES = /* @__PURE__ */ new Set(["root", "admin"]);
var PRIVILEGED_USERNAMES = /* @__PURE__ */ new Set(["root", "admin", "nocobase"]);
var OidcProvisionError = class extends Error {
  status;
  code;
  constructor(code, status, message) {
    super(message);
    this.name = "OidcProvisionError";
    this.code = code;
    this.status = status;
  }
};
function readRecordString(record, key) {
  const val = record[key];
  return typeof val === "string" ? val : "";
}
async function collectUserRoleNames(db, userRecord, userId) {
  const names = /* @__PURE__ */ new Set();
  if (Array.isArray(userRecord.roles)) {
    for (const role of userRecord.roles) {
      if (typeof role === "string" && role.trim()) {
        names.add(role.trim());
      } else if (role && typeof role === "object") {
        const name = role.name;
        if (typeof name === "string" && name.trim()) {
          names.add(name.trim());
        }
      }
    }
  }
  const rolesUsersRepo = db.getRepository("rolesUsers");
  if (rolesUsersRepo?.find) {
    const bindings = await rolesUsersRepo.find({
      filter: { userId }
    });
    if (Array.isArray(bindings)) {
      for (const row of bindings) {
        const roleName = readRecordString(row, "roleName").trim();
        if (roleName) {
          names.add(roleName);
        }
      }
    }
  }
  return names;
}
function hasPrivilegedRoleOrUsername(userRecord, roleNames) {
  for (const role of roleNames) {
    if (PRIVILEGED_ROLES.has(role.toLowerCase())) {
      return true;
    }
  }
  const username = readRecordString(userRecord, "username").trim().toLowerCase();
  if (username && PRIVILEGED_USERNAMES.has(username)) {
    return true;
  }
  return false;
}
async function signUserSessionToken(deps, userId) {
  const extractToken = (value) => {
    if (typeof value === "string" && value) return value;
    if (value && typeof value === "object") {
      const candidate = value.token;
      if (typeof candidate === "string" && candidate) return candidate;
    }
    return null;
  };
  if (deps.ctx && typeof deps.authManager.get === "function") {
    try {
      const authInstance = await Promise.resolve(deps.authManager.get(AUTH_TYPE, deps.ctx));
      if (authInstance && typeof authInstance.signNewToken === "function") {
        const signed = extractToken(await Promise.resolve(authInstance.signNewToken(userId)));
        if (signed) return signed;
      }
    } catch (err) {
      deps.logger?.warn?.(
        "[swb-oidc] authManager.get(swb-oidc) failed; trying direct BaseAuth instance",
        err
      );
    }
  }
  if (deps.ctx) {
    try {
      const directAuth = new SwbOidcAuth({
        authenticator: { name: AUTH_TYPE, authType: AUTH_TYPE, options: {} },
        ctx: deps.ctx,
        userCollection: deps.db.getCollection?.("users")
      });
      if (typeof directAuth.signNewToken === "function") {
        const signed = extractToken(await Promise.resolve(directAuth.signNewToken(userId)));
        if (signed) return signed;
      }
    } catch (err) {
      deps.logger?.warn?.(
        "[swb-oidc] direct SwbOidcAuth.signNewToken unavailable; falling back to authManager.jwt.sign",
        err
      );
    }
  }
  const fallback = extractToken(await Promise.resolve(deps.authManager.jwt.sign({ userId })));
  if (!fallback) {
    throw new Error("NOCOBASE_JWT_SIGN_FAILED");
  }
  return fallback;
}
async function provisionAndSignNocoBaseUser(deps, verified, defaultRole) {
  const usersRepo = deps.db.getRepository("users");
  if (!usersRepo) {
    throw new Error("NOCOBASE_USERS_REPO_UNAVAILABLE");
  }
  const username = deterministicOidcUsername(verified.unionId);
  const verifiedEmail = verified.emailVerified && verified.email ? verified.email.trim().toLowerCase() : null;
  let userRecord = await usersRepo.findOne({
    filter: { username },
    appends: ["roles"]
  });
  let matchedByEmailOnly = false;
  if (!userRecord && verifiedEmail) {
    userRecord = await usersRepo.findOne({
      filter: { email: verifiedEmail },
      appends: ["roles"]
    });
    if (userRecord) {
      matchedByEmailOnly = true;
    }
  }
  let created = false;
  if (!userRecord) {
    const values = {
      username,
      nickname: verified.name || username
    };
    if (verifiedEmail) {
      values.email = verifiedEmail;
    }
    userRecord = await usersRepo.create({ values });
    created = true;
  }
  const userId = userRecord.id;
  if (userId === void 0 || userId === null) {
    throw new Error("NOCOBASE_USER_ID_MISSING");
  }
  const existingRoleNames = await collectUserRoleNames(deps.db, userRecord, userId);
  if (matchedByEmailOnly && hasPrivilegedRoleOrUsername(userRecord, existingRoleNames)) {
    throw new OidcProvisionError(
      "OIDC_ADMIN_EMAIL_LINK_FORBIDDEN",
      403,
      "\u5B89\u5168\u7B56\u7565\u7981\u6B62\u4EC5\u51ED\u90AE\u7BB1\u81EA\u52A8\u5173\u8054\u7BA1\u7406\u5458\u8D26\u53F7\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u5904\u7406\u3002"
    );
  }
  let roleAssigned = null;
  if (defaultRole && !existingRoleNames.has(defaultRole)) {
    const rolesRepo = deps.db.getRepository("roles");
    let roleExists = true;
    if (rolesRepo) {
      const foundRole = await rolesRepo.findOne({ filter: { name: defaultRole } });
      roleExists = Boolean(foundRole);
    }
    if (roleExists) {
      const rolesUsersRepo = deps.db.getRepository("rolesUsers");
      const setAsDefault = existingRoleNames.size === 0 || created && existingRoleNames.size === 1 && existingRoleNames.has("member");
      if (rolesUsersRepo) {
        await rolesUsersRepo.create({
          values: {
            userId,
            roleName: defaultRole,
            default: setAsDefault
          }
        });
        roleAssigned = defaultRole;
      } else if (usersRepo.update) {
        await usersRepo.update({
          filterByTk: userId,
          values: {
            roles: [...existingRoleNames, defaultRole]
          }
        });
        roleAssigned = defaultRole;
      }
    } else {
      deps.logger?.warn?.(
        `[swb-oidc] Default role "${defaultRole}" not found in roles collection; skipped auto-binding for user ${userId}`
      );
    }
  }
  const token = await signUserSessionToken(deps, userId);
  const userSummary = {
    id: userId,
    username: readRecordString(userRecord, "username") || username,
    nickname: readRecordString(userRecord, "nickname") || verified.name || username,
    email: readRecordString(userRecord, "email") || verifiedEmail
  };
  return { token, user: userSummary, created, roleAssigned };
}

// src/server/plugin.ts
function getRequestMethod(ctx) {
  return (ctx.request?.method || ctx.method || "GET").toUpperCase();
}
function getRequestHeader(ctx, name) {
  if (typeof ctx.get === "function") {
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
  return void 0;
}
function getQueryParam(ctx, name) {
  const query = ctx.request?.query || ctx.query || {};
  const raw = query[name];
  if (Array.isArray(raw)) return raw[0];
  if (typeof raw === "string") return raw;
  const actionParam = ctx.action?.params?.[name];
  return typeof actionParam === "string" ? actionParam : void 0;
}
function setCookies(ctx, cookies) {
  const list = Array.isArray(cookies) ? cookies : [cookies];
  ctx.set("Set-Cookie", list.length === 1 ? list[0] : list);
}
function setError(ctx, status, code, message) {
  ctx.withoutDataWrapping = true;
  ctx.status = status;
  ctx.body = {
    error: {
      code,
      message
    }
  };
}
function shouldUseSecureCookie(ctx, config) {
  if (isHttpsOrigin(config.appBaseUrl) || config.nodeEnv === "production") {
    return true;
  }
  if (ctx.request?.secure || ctx.request?.protocol === "https") {
    return true;
  }
  const forwardedProto = getRequestHeader(ctx, "x-forwarded-proto");
  if (typeof forwardedProto === "string" && forwardedProto.split(",")[0]?.trim() === "https") {
    return true;
  }
  return false;
}
function isSameOriginHeader(originHeader, appBaseUrl) {
  const raw = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (!raw) return true;
  try {
    return new URL(raw).origin === new URL(appBaseUrl).origin;
  } catch {
    return false;
  }
}
function createSwbOidcActions(deps) {
  const getConfig = deps.getConfig ?? (() => loadOidcConfig());
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const ticketStore = deps.ticketStore ?? new OneTimeTicketStore();
  const logger = deps.logger ?? deps.app.logger;
  const login = async (ctx, next) => {
    const config = getConfig();
    if (!isOidcConfigured(config)) {
      setError(
        ctx,
        503,
        "OIDC_NOT_CONFIGURED",
        "\u98DE\u4E66\u7EDF\u4E00\u8BA4\u8BC1\u73AF\u5883\u53D8\u91CF\u5C1A\u672A\u5B8C\u6574\u914D\u7F6E\uFF08\u7F3A\u5C11 NOCOBASE_OIDC_CLIENT_SECRET \u7B49\u5FC5\u9700\u914D\u7F6E\uFF09"
      );
      await next();
      return;
    }
    if (countAllowlistEntries(config.allowlistRaw) === 0) {
      setError(
        ctx,
        403,
        "ALLOWLIST_EMPTY",
        "NOCOBASE_OIDC_ALLOWLIST \u672A\u914D\u7F6E\uFF0C\u7CFB\u7EDF\u5DF2\u9ED8\u8BA4\u62D2\u7EDD\u767B\u5F55\u3002"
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
      const returnTo = safeReturnPath(getQueryParam(ctx, "returnTo"), config.defaultReturnTo);
      const stateCookieValue = sealToken(
        {
          state,
          nonce,
          codeVerifier,
          returnTo,
          expiresAt: nowMs + STATE_TTL_SECONDS * 1e3
        },
        STATE_COOKIE_PURPOSE,
        signingKey
      );
      const callbackUrl = getCallbackUrl(config);
      const authorizeUrl = new URL(discovery.authorization_endpoint);
      authorizeUrl.searchParams.set("response_type", "code");
      authorizeUrl.searchParams.set("client_id", config.clientId);
      authorizeUrl.searchParams.set("redirect_uri", callbackUrl);
      authorizeUrl.searchParams.set("scope", "openid email profile");
      authorizeUrl.searchParams.set("state", state);
      authorizeUrl.searchParams.set("nonce", nonce);
      authorizeUrl.searchParams.set("code_challenge", codeChallenge);
      authorizeUrl.searchParams.set("code_challenge_method", "S256");
      const secure = shouldUseSecureCookie(ctx, config);
      setCookies(
        ctx,
        buildCookieHeader(STATE_COOKIE_NAME, stateCookieValue, STATE_TTL_SECONDS, secure)
      );
      ctx.withoutDataWrapping = true;
      ctx.status = 302;
      ctx.redirect(authorizeUrl.toString());
    } catch (err) {
      logger?.error?.("[swb-oidc] login initiation failed", err);
      setError(ctx, 502, "OIDC_DISCOVERY_ERROR", "\u65E0\u6CD5\u8FDE\u63A5\u4F01\u4E1A\u7EDF\u4E00\u8BA4\u8BC1\u670D\u52A1\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5");
    }
    await next();
  };
  const callback = async (ctx, next) => {
    const config = getConfig();
    const secure = shouldUseSecureCookie(ctx, config);
    const clearStateCookie = buildCookieHeader(STATE_COOKIE_NAME, "", 0, secure);
    const clearTicketCookie = buildCookieHeader(TICKET_COOKIE_NAME, "", 0, secure);
    if (!isOidcConfigured(config)) {
      setCookies(ctx, [clearStateCookie, clearTicketCookie]);
      setError(ctx, 503, "OIDC_NOT_CONFIGURED", "\u98DE\u4E66\u7EDF\u4E00\u8BA4\u8BC1\u73AF\u5883\u53D8\u91CF\u5C1A\u672A\u5B8C\u6574\u914D\u7F6E");
      await next();
      return;
    }
    const oidcError = getQueryParam(ctx, "error");
    if (oidcError) {
      setCookies(ctx, [clearStateCookie, clearTicketCookie]);
      const safeErrCode = oidcError.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "oidc_error";
      const redirectTarget = new URL("/signin", `${config.appBaseUrl}/`);
      redirectTarget.searchParams.set("oidc_error", safeErrCode);
      ctx.withoutDataWrapping = true;
      ctx.status = 302;
      ctx.redirect(redirectTarget.toString());
      await next();
      return;
    }
    const nowMs = now();
    const stateParam = getQueryParam(ctx, "state");
    const codeParam = getQueryParam(ctx, "code");
    const cookies = parseCookies(getRequestHeader(ctx, "cookie"));
    const signingKey = deriveSigningKey(config);
    const savedState = openToken(
      cookies[STATE_COOKIE_NAME],
      STATE_COOKIE_PURPOSE,
      signingKey
    );
    if (!savedState || typeof savedState.expiresAt !== "number" || savedState.expiresAt <= nowMs || !stateParam || !codeParam || !safeStringEqual(stateParam, savedState.state)) {
      setCookies(ctx, [clearStateCookie, clearTicketCookie]);
      setError(ctx, 401, "OIDC_STATE_INVALID", "\u767B\u5F55\u72B6\u6001\u5DF2\u5931\u6548\u6216\u6821\u9A8C\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u53D1\u8D77\u767B\u5F55");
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
        fetchImpl
      });
      const verified = await verifyIdToken(idToken, {
        expectedIssuer: discovery.issuer,
        expectedAudience: config.clientId,
        expectedNonce: savedState.nonce,
        jwksUri: discovery.jwks_uri,
        fetchImpl,
        nowMs
      });
      const allowCheck = evaluateAllowlist(verified, config.allowlistRaw);
      if (!allowCheck.allowed) {
        setCookies(ctx, [clearStateCookie, clearTicketCookie]);
        setError(
          ctx,
          403,
          allowCheck.code || "OIDC_ACCESS_DENIED",
          allowCheck.reason || "\u5F53\u524D\u8D26\u53F7\u6682\u672A\u5F00\u901A\u8BBF\u95EE\u6743\u9650\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u52A0\u5165\u767D\u540D\u5355\u3002"
        );
        await next();
        return;
      }
      const { token, user } = await provisionAndSignNocoBaseUser(
        {
          db: deps.app.db,
          authManager: deps.app.authManager,
          ctx,
          logger
        },
        verified,
        config.defaultRole
      );
      const { ticketId, expiresAt } = ticketStore.issue({ token, user }, nowMs);
      const sealedTicket = sealToken(
        { ticketId, expiresAt },
        TICKET_COOKIE_PURPOSE,
        signingKey
      );
      setCookies(ctx, [
        clearStateCookie,
        buildCookieHeader(TICKET_COOKIE_NAME, sealedTicket, TICKET_TTL_SECONDS, secure)
      ]);
      const destination = new URL(
        safeReturnPath(savedState.returnTo, config.defaultReturnTo),
        `${config.appBaseUrl}/`
      );
      destination.searchParams.set("oidc_complete", "1");
      ctx.withoutDataWrapping = true;
      ctx.status = 302;
      ctx.redirect(destination.toString());
    } catch (err) {
      setCookies(ctx, [clearStateCookie, clearTicketCookie]);
      if (err instanceof OidcProvisionError) {
        logger?.warn?.("[swb-oidc] callback provisioning blocked:", err.code);
        setError(ctx, err.status, err.code, err.message);
      } else {
        logger?.error?.("[swb-oidc] callback verification failed", err);
        setError(ctx, 401, "OIDC_VERIFY_FAILED", "\u8EAB\u4EFD\u4EE4\u724C\u7B7E\u540D\u6216\u58F0\u660E\u6821\u9A8C\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55");
      }
    }
    await next();
  };
  const exchange = async (ctx, next) => {
    const config = getConfig();
    const secure = shouldUseSecureCookie(ctx, config);
    const clearTicketCookie = buildCookieHeader(TICKET_COOKIE_NAME, "", 0, secure);
    if (getRequestMethod(ctx) !== "POST") {
      setError(ctx, 405, "METHOD_NOT_ALLOWED", "\u4EC5\u652F\u6301 POST \u8BF7\u6C42\u6362\u53D6\u767B\u5F55\u51ED\u8BC1");
      await next();
      return;
    }
    if (!isOidcConfigured(config)) {
      setCookies(ctx, clearTicketCookie);
      setError(ctx, 503, "OIDC_NOT_CONFIGURED", "\u98DE\u4E66\u7EDF\u4E00\u8BA4\u8BC1\u73AF\u5883\u53D8\u91CF\u5C1A\u672A\u5B8C\u6574\u914D\u7F6E");
      await next();
      return;
    }
    const originHeader = getRequestHeader(ctx, "origin");
    if (!isSameOriginHeader(originHeader, config.appBaseUrl)) {
      setCookies(ctx, clearTicketCookie);
      setError(ctx, 403, "OIDC_ORIGIN_FORBIDDEN", "\u975E\u6CD5\u8DE8\u7AD9\u8BF7\u6C42\u6765\u6E90");
      await next();
      return;
    }
    setCookies(ctx, clearTicketCookie);
    const nowMs = now();
    const cookies = parseCookies(getRequestHeader(ctx, "cookie"));
    const signingKey = deriveSigningKey(config);
    const ticketPayload = openToken(
      cookies[TICKET_COOKIE_NAME],
      TICKET_COOKIE_PURPOSE,
      signingKey
    );
    if (!ticketPayload || typeof ticketPayload.expiresAt !== "number" || ticketPayload.expiresAt <= nowMs) {
      setError(ctx, 401, "OIDC_TICKET_INVALID", "\u767B\u5F55\u7968\u636E\u65E0\u6548\u6216\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55");
      await next();
      return;
    }
    const consumed = ticketStore.consume(ticketPayload.ticketId, nowMs);
    if (!consumed) {
      setError(ctx, 401, "OIDC_TICKET_REPLAYED", "\u767B\u5F55\u7968\u636E\u5DF2\u4F7F\u7528\u6216\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55");
      await next();
      return;
    }
    ctx.set("Cache-Control", "no-store");
    ctx.status = 200;
    ctx.body = {
      token: consumed.token,
      user: consumed.user,
      authenticator: AUTH_TYPE
    };
    await next();
  };
  const status = async (ctx, next) => {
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
      statusPath: STATUS_PATH
    };
    await next();
  };
  return { login, callback, exchange, status, ticketStore };
}
async function ensureDefaultOidcAuthenticator(db, logger) {
  const repo = db.getRepository("authenticators");
  if (!repo) {
    return { created: false, skipped: "AUTHENTICATORS_REPO_UNAVAILABLE" };
  }
  const existing = await repo.findOne({
    filter: { name: AUTH_TYPE }
  });
  if (existing) {
    return { created: false };
  }
  await repo.create({
    values: {
      name: AUTH_TYPE,
      authType: AUTH_TYPE,
      title: "\u7EDF\u4E00\u767B\u5F55\uFF08OIDC \u8BA4\u8BC1\uFF09",
      description: "SoundWorkbench OIDC SSO",
      enabled: true,
      options: {
        public: {
          loginPath: LOGIN_PATH,
          buttonTitle: "\u7EDF\u4E00\u767B\u5F55\uFF08OIDC \u8BA4\u8BC1\uFF09"
        }
      }
    }
  });
  logger?.info?.(`[swb-oidc] Created default "${AUTH_TYPE}" authenticator record`);
  return { created: true };
}
var PluginAuthOidcServer = class extends import_server.Plugin {
  ticketStore = new OneTimeTicketStore();
  async load() {
    this.app.authManager.registerTypes(AUTH_TYPE, {
      auth: SwbOidcAuth,
      title: "SoundWorkbench OIDC"
    });
    const actions = createSwbOidcActions({
      app: this.app,
      ticketStore: this.ticketStore,
      logger: this.log ?? this.app.logger
    });
    this.app.resourcer.define({
      name: RESOURCE_NAME,
      actions: {
        login: actions.login,
        callback: actions.callback,
        exchange: actions.exchange,
        status: actions.status
      }
    });
    this.app.acl.allow(RESOURCE_NAME, ["login", "callback", "exchange", "status"], "public");
    if (typeof this.app.on === "function") {
      this.app.on("afterStart", async () => {
        try {
          await ensureDefaultOidcAuthenticator(this.db, this.log ?? this.app.logger);
        } catch (err) {
          (this.log ?? this.app.logger)?.warn?.(
            "[swb-oidc] ensureDefaultOidcAuthenticator on afterStart skipped:",
            err
          );
        }
      });
    }
  }
  async afterEnable() {
    try {
      await ensureDefaultOidcAuthenticator(this.db, this.log ?? this.app.logger);
    } catch (err) {
      (this.log ?? this.app.logger)?.warn?.(
        "[swb-oidc] ensureDefaultOidcAuthenticator on afterEnable failed:",
        err
      );
    }
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AUTH_TYPE,
  CALLBACK_PATH,
  DEFAULT_APP_BASE_URL,
  DEFAULT_AUTH_BASE_URL,
  DEFAULT_CLIENT_ID,
  DEFAULT_RETURN_TO,
  DEFAULT_ROLE,
  EXCHANGE_PATH,
  LOGIN_PATH,
  OidcProvisionError,
  OneTimeTicketStore,
  PluginAuthOidcServer,
  RESOURCE_NAME,
  STATE_COOKIE_NAME,
  STATUS_PATH,
  SwbOidcAuth,
  TICKET_COOKIE_NAME,
  base64UrlDecode,
  base64UrlEncode,
  buildCookieHeader,
  clearOidcCaches,
  computePkceChallenge,
  countAllowlistEntries,
  createSwbOidcActions,
  deriveSigningKey,
  deterministicOidcUsername,
  ensureDefaultOidcAuthenticator,
  evaluateAllowlist,
  exchangeAuthorizationCode,
  fetchJwksKeys,
  fetchOidcDiscovery,
  getCallbackUrl,
  isHttpsOrigin,
  isOidcConfigured,
  loadOidcConfig,
  openToken,
  parseAllowlist,
  parseCookies,
  provisionAndSignNocoBaseUser,
  randomUrlSafe,
  safeReturnPath,
  sealToken,
  verifyIdToken
});
