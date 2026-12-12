import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PlmVaultFile } from '../src/types.js';

export interface MockCadLockRecord {
  sap: string;
  fileName: string;
  rev: string;
  lockState: 'controlled' | 'checked_out';
  checkedOutBy: string | null;
  lockedByUserId: string | null;
  checkedOutAt: string | null;
}

export interface MockPlmServerContext {
  baseUrl: string;
  expectedToken: string;
  actorName: string;
  actorUserId: string;
  vaultFiles: PlmVaultFile[];
  vaultBlobs: Map<string, Buffer>;
  cadLocks: Map<string, MockCadLockRecord>;
  bomImports: Array<Record<string, unknown>>;
  uploadCalls: Array<Record<string, unknown>>;
  lockCalls: Array<Record<string, unknown>>;
  seedVaultFile: (params: {
    sapCode: string;
    fileName: string;
    fileCategory: PlmVaultFile['fileCategory'];
    cadTool: string;
    version: string;
    content: Buffer;
    lockedByOther?: { name: string; userId: string };
  }) => PlmVaultFile;
  close: () => Promise<void>;
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function startMockPlmServer(
  options: { expectedToken?: string; actorName?: string; actorUserId?: string } = {},
): Promise<MockPlmServerContext> {
  const expectedToken = options.expectedToken ?? 'ephemeral-test-token-cad-agent';
  const actorName = options.actorName ?? '测试结构工程师';
  const actorUserId = options.actorUserId ?? 'usr_local_tester';

  const vaultFiles: PlmVaultFile[] = [];
  const vaultBlobs = new Map<string, Buffer>();
  const cadLocks = new Map<string, MockCadLockRecord>();
  const bomImports: Array<Record<string, unknown>> = [];
  const uploadCalls: Array<Record<string, unknown>> = [];
  const lockCalls: Array<Record<string, unknown>> = [];

  const sapParts = new Map<string, { sap: string; name: string; rev: string; lifecycle: string }>([
    ['101-ASM-X1', { sap: '101-ASM-X1', name: 'DemoDevice-X1 示例设备整机结构', rev: 'A.1', lifecycle: '已发布' }],
    ['HALB-HSG-001', { sap: 'HALB-HSG-001', name: '压铸铝合金前壳体', rev: 'B.1', lifecycle: '已发布' }],
    ['ROH-SCR-M3', { sap: 'ROH-SCR-M3', name: '不锈钢防松螺钉 M3x8', rev: 'A.1', lifecycle: '已发布' }],
    ['HAWA-MIC-ARR', { sap: 'HAWA-MIC-ARR', name: '传感模组', rev: 'A.2', lifecycle: '已发布' }],
  ]);

  const seedVaultFile: MockPlmServerContext['seedVaultFile'] = (params) => {
    const fileId = `VLT-20261209-${String(vaultFiles.length + 1).padStart(4, '0')}`;
    const sha256 = createHash('sha256').update(params.content).digest('hex');
    const record: PlmVaultFile = {
      id: vaultFiles.length + 1,
      fileId,
      sapCode: params.sapCode,
      fileName: params.fileName,
      fileCategory: params.fileCategory,
      cadTool: params.cadTool,
      version: params.version,
      mimeType: 'application/octet-stream',
      sizeBytes: params.content.length,
      sha256,
      lifecycle: 'WIP',
      uploadedBy: actorName,
      uploadedAt: new Date().toISOString(),
    };
    vaultFiles.unshift(record);
    vaultBlobs.set(fileId, params.content);
    cadLocks.set(`${params.sapCode}/${params.fileName}`, {
      sap: params.sapCode,
      fileName: params.fileName,
      rev: params.version,
      lockState: params.lockedByOther ? 'checked_out' : 'controlled',
      checkedOutBy: params.lockedByOther ? params.lockedByOther.name : null,
      lockedByUserId: params.lockedByOther ? params.lockedByOther.userId : null,
      checkedOutAt: params.lockedByOther ? new Date().toISOString() : null,
    });
    return record;
  };

  const sendJson = (res: http.ServerResponse, status: number, data: unknown) => {
    const body = Buffer.from(JSON.stringify({ data }), 'utf8');
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(body.length),
    });
    res.end(body);
  };

  const sendErr = (
    res: http.ServerResponse,
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) => {
    const body = Buffer.from(JSON.stringify({ code, message, details }), 'utf8');
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(body.length),
    });
    res.end(body);
  };

  const server = http.createServer(async (req, res) => {
    const auth = req.headers.authorization ?? '';
    if (auth !== `Bearer ${expectedToken}`) {
      sendErr(res, 401, 'UNAUTHORIZED', 'Invalid Bearer token');
      return;
    }

    const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = urlObj.pathname;

    if (req.method === 'GET' && pathname === '/api/rdWorkbench:plmParts') {
      const q = (urlObj.searchParams.get('q') ?? '').trim().toLowerCase();
      const items = Array.from(sapParts.values())
        .filter((p) => !q || p.sap.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
        .map((p) => ({
          ...p,
          tool: 'SolidWorks',
          category: '结构件',
          reuse: '专用件',
          spec: '',
          unit: 'EA',
          files: Array.from(cadLocks.values())
            .filter((l) => l.sap === p.sap)
            .map((l) => ({
              fileName: l.fileName,
              rev: l.rev,
              lockState: l.lockState,
              checkedOutBy: l.checkedOutBy,
              lockedByUnionId: l.lockedByUserId,
              checkedOutAt: l.checkedOutAt,
            })),
        }));
      sendJson(res, 200, { total: items.length, page: 1, pageSize: 20, items });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/rdWorkbench:plmVaultFiles') {
      const sapCode = urlObj.searchParams.get('sapCode') ?? '';
      const cat = urlObj.searchParams.get('fileCategory') ?? '';
      const q = (urlObj.searchParams.get('q') ?? '').trim().toLowerCase();
      const page = Math.max(1, Number.parseInt(urlObj.searchParams.get('page') ?? '1', 10) || 1);
      const requestedPageSize =
        Number.parseInt(urlObj.searchParams.get('pageSize') ?? '50', 10) || 50;
      const pageSize = Math.min(50, Math.max(1, requestedPageSize));
      const matched = vaultFiles.filter(
        (f) =>
          (!sapCode || f.sapCode === sapCode) &&
          (!cat || f.fileCategory === cat) &&
          (!q ||
            f.fileName.toLowerCase().includes(q) ||
            f.sapCode.toLowerCase().includes(q) ||
            f.fileId.toLowerCase().includes(q)),
      );
      const total = matched.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const start = (page - 1) * pageSize;
      const items = matched.slice(start, start + pageSize);
      sendJson(res, 200, {
        total,
        totalAll: vaultFiles.length,
        page,
        pageSize,
        totalPages,
        items,
        files: items,
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/rdWorkbench:plmVaultDownload') {
      const fileId = urlObj.searchParams.get('fileId') ?? '';
      const file = vaultFiles.find((f) => f.fileId === fileId);
      const blob = vaultBlobs.get(fileId);
      if (!file || !blob) {
        sendErr(res, 404, 'VAULT_FILE_NOT_FOUND', `Missing file ${fileId}`);
        return;
      }
      res.writeHead(200, {
        'Content-Type': file.mimeType,
        'Content-Length': String(blob.length),
        'X-PLM-File-SHA256': file.sha256,
      });
      res.end(blob);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/rdWorkbench:plmCadBridgeExport') {
      const format = urlObj.searchParams.get('format') ?? 'solidworks_props';
      const payload = {
        schema: 'soundworkbench.solidworks.custom_properties.v1',
        generatedAt: new Date().toISOString(),
        count: sapParts.size,
        properties: Array.from(sapParts.values()).map((p) => ({
          PartNumber: p.sap,
          Description: p.name,
          Revision: p.rev,
          Lifecycle: p.lifecycle,
        })),
      };
      sendJson(res, 200, {
        format,
        fileName: 'soundworkbench-solidworks-props-2026-12-09.json',
        mimeType: 'application/json; charset=utf-8',
        rowCount: sapParts.size,
        generatedAt: payload.generatedAt,
        content: JSON.stringify(payload, null, 2),
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/rdWorkbench:plmVaultUpload') {
      const body = JSON.parse(await readBody(req)) as Record<string, unknown>;
      const allowed = new Set([
        'sapCode',
        'fileName',
        'fileCategory',
        'cadTool',
        'version',
        'mimeType',
        'contentBase64',
        'note',
      ]);
      for (const k of Object.keys(body)) {
        if (!allowed.has(k)) {
          sendErr(res, 400, 'INVALID_VAULT_UPLOAD', `Unexpected key ${k}`);
          return;
        }
      }
      const buf = Buffer.from(String(body.contentBase64 ?? ''), 'base64');
      const sha256 = createHash('sha256').update(buf).digest('hex');
      const fileId = `VLT-20261209-${String(vaultFiles.length + 1).padStart(4, '0')}`;
      const record: PlmVaultFile = {
        id: vaultFiles.length + 1,
        fileId,
        sapCode: String(body.sapCode),
        fileName: String(body.fileName),
        fileCategory: String(body.fileCategory) as PlmVaultFile['fileCategory'],
        cadTool: String(body.cadTool ?? ''),
        version: String(body.version ?? 'A.1'),
        mimeType: String(body.mimeType ?? 'application/octet-stream'),
        sizeBytes: buf.length,
        sha256,
        lifecycle: 'WIP',
        uploadedBy: actorName,
        uploadedAt: new Date().toISOString(),
        note: String(body.note ?? ''),
      };
      vaultFiles.unshift(record);
      vaultBlobs.set(fileId, buf);
      uploadCalls.push(body);
      sendJson(res, 201, { ok: true, file: record });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/rdWorkbench:plmCadLock') {
      const body = JSON.parse(await readBody(req)) as Record<string, unknown>;
      const allowed = new Set(['sap', 'fileName', 'action', 'nextRev', 'note']);
      for (const k of Object.keys(body)) {
        if (!allowed.has(k)) {
          sendErr(res, 400, 'INVALID_CAD_LOCK_INPUT', `Unexpected key ${k}`);
          return;
        }
      }
      lockCalls.push(body);
      const sap = String(body.sap);
      const fileName = String(body.fileName);
      const action = String(body.action);
      const key = `${sap}/${fileName}`;
      const rec = cadLocks.get(key);
      if (!rec) {
        sendErr(res, 404, 'CAD_FILE_NOT_FOUND', `未找到图档：${fileName}`);
        return;
      }

      if (action === 'checkout') {
        if (rec.lockState === 'checked_out' && rec.lockedByUserId !== actorUserId) {
          sendErr(
            res,
            409,
            'CAD_LOCK_CONFLICT',
            `图档 ${fileName} 已被 ${rec.checkedOutBy} 检出锁定，禁止并发修改`,
            { checkedOutBy: rec.checkedOutBy, lockedByUserId: rec.lockedByUserId },
          );
          return;
        }
        rec.lockState = 'checked_out';
        rec.checkedOutBy = actorName;
        rec.lockedByUserId = actorUserId;
        rec.checkedOutAt = new Date().toISOString();
      } else if (action === 'checkin') {
        if (rec.lockState !== 'checked_out') {
          sendErr(res, 409, 'CAD_NOT_CHECKED_OUT', `图档 ${fileName} 当前未处于检出状态`);
          return;
        }
        if (rec.lockedByUserId !== actorUserId) {
          sendErr(res, 409, 'CAD_LOCK_CONFLICT', `图档 ${fileName} 由 ${rec.checkedOutBy} 检出`);
          return;
        }
        rec.lockState = 'controlled';
        rec.checkedOutBy = null;
        rec.lockedByUserId = null;
        rec.checkedOutAt = null;
        rec.rev = typeof body.nextRev === 'string' && body.nextRev.trim() ? body.nextRev.trim() : 'A.2';
      }

      sendJson(res, 200, {
        ok: true,
        part: sapParts.get(sap) ?? { sap, name: sap, rev: rec.rev, lifecycle: 'WIP' },
        file: {
          fileName: rec.fileName,
          rev: rec.rev,
          lockState: rec.lockState,
          checkedOutBy: rec.checkedOutBy,
          lockedByUnionId: rec.lockedByUserId,
          checkedOutAt: rec.checkedOutAt,
        },
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/rdWorkbench:plmCadBomImport') {
      const body = JSON.parse(await readBody(req)) as {
        tool: string;
        parentMaterial: string;
        rows?: Array<{ sapCode: string; name?: string; qty: number; unit?: string; designator?: string }>;
      };
      bomImports.push(body);
      const rows = body.rows ?? [];
      let matchedCount = 0;
      let unmatchedCount = 0;
      const analyzed = rows.map((r, idx) => {
        const part = sapParts.get(r.sapCode);
        if (part) matchedCount++;
        else unmatchedCount++;
        return {
          lineNo: idx + 1,
          sapCode: r.sapCode,
          inputName: r.name ?? r.sapCode,
          sapName: part?.name ?? null,
          sapLifecycle: part?.lifecycle ?? null,
          qty: r.qty,
          unit: r.unit ?? 'EA',
          designator: r.designator,
          matchedInSap: Boolean(part),
          bomDiff: part ? 'matched' : 'unmatched_sap',
          currentBomQty: part ? r.qty : null,
          detail: part ? '与当前受控 EBOM 一致' : 'SAP 全库未命中该料号',
        };
      });
      sendJson(res, 200, {
        tool: body.tool,
        parentMaterial: body.parentMaterial,
        totalRows: analyzed.length,
        matchedCount,
        unmatchedCount,
        addedCount: 0,
        qtyChangedCount: 0,
        removedFromCurrentBom: [],
        rows: analyzed,
      });
      return;
    }

    sendErr(res, 404, 'NOT_FOUND', `Unknown route ${req.method} ${pathname}`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as AddressInfo).port;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    expectedToken,
    actorName,
    actorUserId,
    vaultFiles,
    vaultBlobs,
    cadLocks,
    bomImports,
    uploadCalls,
    lockCalls,
    seedVaultFile,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
