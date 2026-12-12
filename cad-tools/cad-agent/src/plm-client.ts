import type {
  PlmCadBomImportResponse,
  PlmCadBomImportRowInput,
  PlmCadBridgeExportResponse,
  PlmCadLockResponse,
  PlmPartsListResponse,
  PlmVaultFile,
  PlmVaultFilesListResponse,
  VaultFileCategory,
} from './types.js';

export const MAX_VAULT_UPLOAD_BYTES = 15 * 1024 * 1024;

export class PlmApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'PlmApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function unwrapNocoBaseData<T>(payload: unknown): T {
  if (payload && typeof payload === 'object' && 'data' in (payload as Record<string, unknown>)) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

export class PlmClient {
  readonly baseUrl: string;
  private readonly apiToken: string;
  private readonly timeoutMs: number;

  constructor(baseUrl: string, apiToken: string, timeoutMs = 30_000) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiToken = apiToken;
    this.timeoutMs = timeoutMs;
  }

  private buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'SWB-CAD-Agent/1.0',
      ...extra,
    };
    if (this.apiToken) {
      headers.Authorization = `Bearer ${this.apiToken}`;
    }
    return headers;
  }

  private async parseErrorResponse(res: Response): Promise<PlmApiError> {
    const raw = await res.text().catch(() => '');
    let code = `HTTP_${res.status}`;
    let message = res.statusText || 'PLM API 请求失败';
    let details: unknown;

    try {
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.errors) && obj.errors.length > 0) {
          const first = obj.errors[0] as Record<string, unknown>;
          code = String(first.code ?? code);
          message = String(first.message ?? message);
          details = first.details;
        } else {
          code = String(obj.code ?? code);
          message = String(obj.message ?? obj.error ?? message);
          details = obj.details;
        }
      }
    } catch {
      if (raw.trim()) message = raw.trim().slice(0, 300);
    }

    return new PlmApiError(res.status, code, message, details);
  }

  private async requestJson<T>(
    method: 'GET' | 'POST',
    endpoint: string,
    options: { query?: Record<string, string | number | undefined>; body?: unknown } = {},
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${endpoint}`);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v !== undefined && String(v).trim() !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers = this.buildHeaders(
        options.body !== undefined ? { 'Content-Type': 'application/json; charset=utf-8' } : {},
      );
      const res = await fetch(url.toString(), {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      if (!res.ok) {
        throw await this.parseErrorResponse(res);
      }

      const text = await res.text();
      const parsed = text.trim() ? JSON.parse(text) : {};
      return unwrapNocoBaseData<T>(parsed);
    } catch (err) {
      if (err instanceof PlmApiError) throw err;
      throw new PlmApiError(
        0,
        'NETWORK_ERROR',
        `无法连接 PLM 服务器 (${this.baseUrl}): ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async searchParts(
    params: { q?: string; tool?: string; page?: number; pageSize?: number } = {},
  ): Promise<PlmPartsListResponse> {
    return this.requestJson<PlmPartsListResponse>('GET', '/api/rdWorkbench:plmParts', {
      query: params,
    });
  }

  async exportCadBridge(
    format: 'orcad_cis' | 'altium_dblib' | 'solidworks_props',
    options: { q?: string; limit?: number } = {},
  ): Promise<PlmCadBridgeExportResponse> {
    return this.requestJson<PlmCadBridgeExportResponse>(
      'GET',
      '/api/rdWorkbench:plmCadBridgeExport',
      {
        query: { format, q: options.q, limit: options.limit },
      },
    );
  }

  async listVaultFiles(
    filter: {
      sapCode?: string;
      fileCategory?: string;
      lifecycle?: string;
      docMasterId?: string;
      latestOnly?: boolean;
      q?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ): Promise<PlmVaultFilesListResponse> {
    return this.requestJson<PlmVaultFilesListResponse>('GET', '/api/rdWorkbench:plmVaultFiles', {
      query: {
        ...filter,
        latestOnly: filter.latestOnly ? '1' : undefined,
      },
    });
  }

  /**
   * Fetches all matching vault files across server-side pages (pageSize=200),
   * preventing 50-row truncation during CAD pull and check-in SHA-256 deduplication.
   */
  async listAllVaultFiles(
    filter: {
      sapCode?: string;
      fileCategory?: string;
      lifecycle?: string;
      docMasterId?: string;
      latestOnly?: boolean;
      q?: string;
    } = {},
    pageSize = 200,
  ): Promise<PlmVaultFilesListResponse> {
    const collected: PlmVaultFile[] = [];
    const seenIds = new Set<string>();
    let page = 1;
    let total = 0;
    let totalAll: number | undefined;
    const maxPages = 500;

    while (page <= maxPages) {
      const res = await this.listVaultFiles({ ...filter, page, pageSize });
      const batch = res.items ?? res.files ?? [];
      if (typeof res.total === 'number') total = res.total;
      if (typeof res.totalAll === 'number') totalAll = res.totalAll;

      let added = 0;
      for (const item of batch) {
        const key = item.fileId || `${item.sapCode}:${item.fileName}:${item.version}`;
        if (!seenIds.has(key)) {
          seenIds.add(key);
          collected.push(item);
          added += 1;
        }
      }

      if (batch.length === 0 || added === 0) break;
      if (typeof res.totalPages === 'number' && page >= res.totalPages) break;
      if (typeof res.total === 'number' && collected.length >= res.total) break;
      const effectiveSize = typeof res.pageSize === 'number' && res.pageSize > 0 ? res.pageSize : pageSize;
      if (typeof res.totalPages !== 'number' && batch.length < effectiveSize) break;
      page += 1;
    }

    return {
      total: Math.max(total, collected.length),
      totalAll,
      page: 1,
      pageSize: collected.length || pageSize,
      totalPages: 1,
      items: collected,
      files: collected,
    };
  }

  async downloadVaultFile(
    fileId: string,
  ): Promise<{ buffer: Buffer; sha256Header: string | null; contentType: string }> {
    const url = new URL(`${this.baseUrl}/api/rdWorkbench:plmVaultDownload`);
    url.searchParams.set('fileId', fileId);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: this.buildHeaders({ Accept: '*/*' }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw await this.parseErrorResponse(res);
      }
      const arr = await res.arrayBuffer();
      return {
        buffer: Buffer.from(arr),
        sha256Header: res.headers.get('x-plm-file-sha256'),
        contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      };
    } catch (err) {
      if (err instanceof PlmApiError) throw err;
      throw new PlmApiError(
        0,
        'NETWORK_ERROR',
        `下载图档 ${fileId} 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async uploadVaultFile(input: {
    sapCode: string;
    fileName: string;
    fileCategory: VaultFileCategory;
    cadTool?: string;
    version?: string;
    mimeType?: string;
    content: Buffer;
    note?: string;
  }): Promise<{ ok: true; file: PlmVaultFile }> {
    if (input.content.length > MAX_VAULT_UPLOAD_BYTES) {
      throw new PlmApiError(
        413,
        'FILE_TOO_LARGE',
        `文件 ${input.fileName} 大小 ${input.content.length} 字节，超过 PLM 电子仓 15MB 上限`,
      );
    }
    const res = await this.requestJson<{ ok?: boolean; file?: PlmVaultFile } & PlmVaultFile>(
      'POST',
      '/api/rdWorkbench:plmVaultUpload',
      {
        body: {
          sapCode: input.sapCode,
          fileName: input.fileName,
          fileCategory: input.fileCategory,
          ...(input.cadTool ? { cadTool: input.cadTool } : {}),
          ...(input.version ? { version: input.version } : {}),
          ...(input.mimeType ? { mimeType: input.mimeType } : {}),
          contentBase64: input.content.toString('base64'),
          ...(input.note ? { note: input.note.slice(0, 400) } : {}),
        },
      },
    );
    const file = res.file ?? (res as PlmVaultFile);
    return { ok: true, file };
  }

  async cadLock(input: {
    sapCode: string;
    fileName: string;
    action: 'checkout' | 'checkin';
    version?: string;
    note?: string;
  }): Promise<PlmCadLockResponse> {
    // Matches NocoBase CadLockInputSchema (.strict()): { sap, fileName, action, nextRev?, note? }
    return this.requestJson<PlmCadLockResponse>('POST', '/api/rdWorkbench:plmCadLock', {
      body: {
        sap: input.sapCode,
        fileName: input.fileName,
        action: input.action,
        ...(input.version ? { nextRev: input.version } : {}),
        ...(input.note ? { note: input.note.slice(0, 240) } : {}),
      },
    });
  }

  async importCadBom(input: {
    tool: string;
    parentMaterial: string;
    rows: PlmCadBomImportRowInput[];
  }): Promise<PlmCadBomImportResponse> {
    // Matches NocoBase CadBomImportSchema (.strict()): { tool, parentMaterial, rows }
    return this.requestJson<PlmCadBomImportResponse>('POST', '/api/rdWorkbench:plmCadBomImport', {
      body: {
        tool: input.tool,
        parentMaterial: input.parentMaterial,
        rows: input.rows,
      },
    });
  }
}
