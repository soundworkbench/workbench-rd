import type {
  DesktopRouteRecord,
  ExistingCollectionRecord,
  ExistingThemeRecord,
  NocoBaseUiSchemaNode,
  SystemSettingsRecord,
} from './types.js';

export class NocoBaseApiError extends Error {
  readonly status: number;
  readonly path: string;
  readonly method: string;
  readonly details?: unknown;

  constructor(method: string, path: string, status: number, message: string, details?: unknown) {
    super(`[NocoBase ${method} ${path}] HTTP ${status}: ${message}`);
    this.name = 'NocoBaseApiError';
    this.method = method;
    this.path = path;
    this.status = status;
    this.details = details;
  }
}

export class ReadOnlyViolationError extends Error {
  constructor(method: string, path: string) {
    super(`Blocked write request (${method} ${path}) in read-only (--dry-run / --verify-only) mode.`);
    this.name = 'ReadOnlyViolationError';
  }
}

export class DestructiveMutationBlockedError extends Error {
  constructor(method: string, path: string) {
    super(
      `Blocked destructive collection/field request (${method} ${path}): live Postgres tables and rows must never be dropped or destroyed.`,
    );
    this.name = 'DestructiveMutationBlockedError';
  }
}

export interface NocoBaseClientOptions {
  baseUrl: string;
  token: string;
  readOnly?: boolean;
  roleHeader?: string;
  maxRetries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
}

const DESTRUCTIVE_COLLECTION_PATTERN =
  /\/(collections|fields):(destroy|delete|drop|truncate|reset)\b/i;

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function unwrapData<T>(payload: unknown): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') {
    return fallback;
  }
  const obj = payload as Record<string, unknown>;
  if (Array.isArray(obj.errors) && obj.errors.length > 0) {
    const first = obj.errors[0];
    if (first && typeof first === 'object' && 'message' in first) {
      return String((first as { message: unknown }).message);
    }
  }
  if (typeof obj.message === 'string' && obj.message.trim()) {
    return obj.message.trim();
  }
  return fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeRequestPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/{2,}/g, '/');
}

function safeDecodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

export class NocoBaseRestClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly readOnly: boolean;
  private readonly roleHeader: string;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly timeoutMs: number;

  constructor(options: NocoBaseClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.token = options.token.trim();
    this.readOnly = options.readOnly ?? false;
    this.roleHeader = options.roleHeader ?? 'root';
    this.maxRetries = options.maxRetries ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 250;
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  private assertSafeRequest(method: string, normalizedPath: string): void {
    const upper = method.toUpperCase();
    if (this.readOnly && upper !== 'GET' && upper !== 'HEAD') {
      throw new ReadOnlyViolationError(upper, normalizedPath);
    }
    const decodedPath = safeDecodePath(normalizedPath);
    if (
      DESTRUCTIVE_COLLECTION_PATTERN.test(normalizedPath) ||
      DESTRUCTIVE_COLLECTION_PATTERN.test(decodedPath)
    ) {
      throw new DestructiveMutationBlockedError(upper, normalizedPath);
    }
  }

  async request<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const normalizedPath = normalizeRequestPath(path);
    this.assertSafeRequest(method, normalizedPath);

    const url = `${this.baseUrl}${normalizedPath}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Role': this.roleHeader,
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await fetch(url, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
        clearTimeout(timer);

        const rawText = await response.text();
        let parsed: unknown = null;
        if (rawText) {
          try {
            parsed = JSON.parse(rawText);
          } catch {
            parsed = { message: rawText };
          }
        }

        if (response.ok) {
          return unwrapData<T>(parsed);
        }

        const retryable = [429, 502, 503, 504].includes(response.status);
        const err = new NocoBaseApiError(
          method,
          path,
          response.status,
          extractErrorMessage(parsed, response.statusText || 'Request failed'),
          parsed,
        );
        if (!retryable || attempt === this.maxRetries) {
          throw err;
        }
        lastError = err;
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof NocoBaseApiError) {
          if (![429, 502, 503, 504].includes(err.status) || attempt === this.maxRetries) {
            throw err;
          }
          lastError = err;
        } else {
          lastError = err;
          if (attempt === this.maxRetries) {
            const msg = err instanceof Error ? err.message : String(err);
            throw new NocoBaseApiError(method, path, 0, `Network/Timeout error: ${msg}`);
          }
        }
      }

      await sleep(this.retryDelayMs * attempt);
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  // ---- Main Data-Source Collection & Field Metadata (strictly non-destructive) ----
  // IMPORTANT: Always use `/api/collections:*` (NOT `/api/dataSources/main/collections:*`,
  // which writes to `dataSourcesCollections` instead of the main `collections`/`fields` tables!).

  async listCollections(): Promise<ExistingCollectionRecord[]> {
    const res = await this.request<
      ExistingCollectionRecord[] | { rows?: ExistingCollectionRecord[] }
    >('GET', '/api/collections:list?paginate=false&appends[]=fields');
    return Array.isArray(res) ? res : (res?.rows ?? []);
  }

  async listCollectionFields(
    collectionName: string,
  ): Promise<Array<{ name: string; type?: string; interface?: string; uiSchema?: Record<string, unknown> }>> {
    const encoded = encodeURIComponent(collectionName);
    const res = await this.request<
      | Array<{ name: string; type?: string; interface?: string; uiSchema?: Record<string, unknown> }>
      | { rows?: Array<{ name: string; type?: string; interface?: string; uiSchema?: Record<string, unknown> }> }
    >('GET', `/api/collections/${encoded}/fields:list?paginate=false`);
    return Array.isArray(res) ? res : (res?.rows ?? []);
  }

  async createCollectionMetadata(payload: Record<string, unknown>): Promise<ExistingCollectionRecord> {
    // `from: 'db2cm'` + `autoCreate: false` lets NocoBase 2.2.57 `plugin-data-source-main`
    // skip physical table conflict checks and register UI metadata without touching Postgres tables.
    const safePayload = { ...payload, from: 'db2cm', autoCreate: false };
    return this.request<ExistingCollectionRecord>(
      'POST',
      '/api/collections:create',
      safePayload,
    );
  }

  async createFieldMetadata(
    collectionName: string,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const safePayload = { ...payload, autoCreate: false };
    const encoded = encodeURIComponent(collectionName);
    return this.request<Record<string, unknown>>(
      'POST',
      `/api/collections/${encoded}/fields:create`,
      safePayload,
    );
  }

  // ---- Theme Config & System Settings ----

  async listThemes(): Promise<ExistingThemeRecord[]> {
    const res = await this.request<ExistingThemeRecord[] | { rows?: ExistingThemeRecord[] }>(
      'GET',
      '/api/themeConfig:list?paginate=false',
    );
    return Array.isArray(res) ? res : (res?.rows ?? []);
  }

  async createTheme(payload: Record<string, unknown>): Promise<ExistingThemeRecord> {
    return this.request<ExistingThemeRecord>('POST', '/api/themeConfig:create', payload);
  }

  async destroyTheme(id: number | string): Promise<void> {
    await this.request('POST', `/api/themeConfig:destroy?filterByTk=${encodeURIComponent(String(id))}`);
  }

  async getSystemSettings(): Promise<SystemSettingsRecord> {
    try {
      const res = await this.request<SystemSettingsRecord | SystemSettingsRecord[] | null>(
        'GET',
        '/api/systemSettings:get',
      );
      if (Array.isArray(res)) {
        return res[0] ?? {};
      }
      return res ?? {};
    } catch (err) {
      if (err instanceof NocoBaseApiError && err.status === 404) {
        const list = await this.request<
          SystemSettingsRecord[] | { rows?: SystemSettingsRecord[] }
        >('GET', '/api/systemSettings:list?paginate=false');
        const rows = Array.isArray(list) ? list : (list?.rows ?? []);
        return rows[0] ?? {};
      }
      throw err;
    }
  }

  async updateSystemSettings(
    id: number | string | undefined,
    payload: Record<string, unknown>,
  ): Promise<SystemSettingsRecord> {
    const path =
      id !== undefined && id !== null
        ? `/api/systemSettings:update?filterByTk=${encodeURIComponent(String(id))}`
        : '/api/systemSettings:update';
    return this.request<SystemSettingsRecord>('POST', path, payload);
  }

  // ---- Desktop Routes ----

  async listDesktopRoutes(): Promise<DesktopRouteRecord[]> {
    const res = await this.request<DesktopRouteRecord[] | { rows?: DesktopRouteRecord[] }>(
      'GET',
      '/api/desktopRoutes:list?paginate=false',
    );
    return Array.isArray(res) ? res : (res?.rows ?? []);
  }

  async createDesktopRoute(payload: Record<string, unknown>): Promise<DesktopRouteRecord> {
    return this.request<DesktopRouteRecord>('POST', '/api/desktopRoutes:create', payload);
  }

  async destroyDesktopRoute(id: number | string): Promise<void> {
    await this.request(
      'POST',
      `/api/desktopRoutes:destroy?filterByTk=${encodeURIComponent(String(id))}`,
    );
  }

  // ---- UI Schemas ----

  async getUiSchema(uid: string): Promise<NocoBaseUiSchemaNode | null> {
    try {
      const schema = await this.request<NocoBaseUiSchemaNode | null>(
        'GET',
        `/api/uiSchemas:getJsonSchema/${encodeURIComponent(uid)}`,
      );
      if (!schema || typeof schema !== 'object' || Object.keys(schema).length === 0) {
        return null;
      }
      return schema;
    } catch (err) {
      if (err instanceof NocoBaseApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  async insertUiSchema(schema: NocoBaseUiSchemaNode): Promise<unknown> {
    return this.request('POST', '/api/uiSchemas:insert', schema);
  }

  async insertAdjacentUiSchema(
    targetUid: string,
    schema: NocoBaseUiSchemaNode,
    position: 'beforeBegin' | 'afterBegin' | 'beforeEnd' | 'afterEnd' = 'beforeEnd',
  ): Promise<unknown> {
    return this.request(
      'POST',
      `/api/uiSchemas:insertAdjacent/${encodeURIComponent(targetUid)}?position=${position}`,
      { schema },
    );
  }

  async removeUiSchema(uid: string): Promise<void> {
    try {
      await this.request('POST', `/api/uiSchemas:remove/${encodeURIComponent(uid)}`);
    } catch (err) {
      if (err instanceof NocoBaseApiError && err.status === 404) {
        return;
      }
      throw err;
    }
  }

  // ---- Role Desktop Route Grants ----

  async listRoleDesktopRouteIds(roleName: string): Promise<Set<string>> {
    const encoded = encodeURIComponent(roleName);
    try {
      const res = await this.request<DesktopRouteRecord[] | { rows?: DesktopRouteRecord[] }>(
        'GET',
        `/api/roles/${encoded}/desktopRoutes:list?paginate=false`,
      );
      const rows = Array.isArray(res) ? res : (res?.rows ?? []);
      return new Set(rows.map((r) => String(r.id)));
    } catch (err) {
      if (err instanceof NocoBaseApiError && err.status === 404) {
        const role = await this.request<{ desktopRoutes?: DesktopRouteRecord[] } | null>(
          'GET',
          `/api/roles:get?filterByTk=${encoded}&appends[]=desktopRoutes`,
        );
        const rows = role?.desktopRoutes ?? [];
        return new Set(rows.map((r) => String(r.id)));
      }
      throw err;
    }
  }

  async grantDesktopRoutesToRole(
    roleName: string,
    routeIds: Array<number | string>,
  ): Promise<void> {
    if (routeIds.length === 0) return;
    // NocoBase `root` role implicitly has full desktop route access.
    if (roleName.trim().toLowerCase() === 'root') return;
    const encoded = encodeURIComponent(roleName);
    try {
      // NocoBase 2.2.57 belongsToMany `:add` action expects `{ tk: routeIds }` (NOT `{ values }`).
      await this.request('POST', `/api/roles/${encoded}/desktopRoutes:add`, {
        tk: routeIds,
      });
    } catch (err) {
      if (err instanceof NocoBaseApiError && err.status === 404) {
        for (const routeId of routeIds) {
          await this.request('POST', '/api/rolesDesktopRoutes:create', {
            roleName,
            desktopRouteId: routeId,
          });
        }
        return;
      }
      throw err;
    }
  }
}
