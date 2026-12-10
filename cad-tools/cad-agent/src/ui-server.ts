import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PlmApiError } from './plm-client.js';
import { resolveWorkspaceContainedPath, type CadWorkspaceManager } from './workspace.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getAllowedHosts(boundPort: number): Set<string> {
  return new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`]);
}

function getAllowedOrigins(boundPort: number): Set<string> {
  return new Set([`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`]);
}

function parseOriginFromReferer(referer: string | undefined): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).origin.toLowerCase();
  } catch {
    return null;
  }
}

function validateRequestSecurity(
  req: http.IncomingMessage,
  boundPort: number,
): { ok: true } | { ok: false; code: string; message: string } {
  const allowedHosts = getAllowedHosts(boundPort);
  const allowedOrigins = getAllowedOrigins(boundPort);

  // 1. Strict Host header check (prevents DNS rebinding attacks against 127.0.0.1)
  const host = (req.headers.host ?? '').trim().toLowerCase();
  if (!host || !allowedHosts.has(host)) {
    return {
      ok: false,
      code: 'FORBIDDEN_HOST',
      message: `非法的 Host 请求头，仅允许 127.0.0.1:${boundPort} 或 localhost:${boundPort}`,
    };
  }

  // 2. Strict Origin check when Origin header is present (exact bound port & scheme)
  const rawOrigin = req.headers.origin;
  const normOrigin = typeof rawOrigin === 'string' && rawOrigin.trim() ? rawOrigin.trim().toLowerCase() : null;
  if (normOrigin !== null && !allowedOrigins.has(normOrigin)) {
    return {
      ok: false,
      code: 'FORBIDDEN_ORIGIN',
      message: `仅允许来自当前本地工作台源 (${Array.from(allowedOrigins).join(' / ')}) 的请求`,
    };
  }

  // 3. Strict Referer check when Referer header is present
  const rawReferer = req.headers.referer;
  const refererOrigin = typeof rawReferer === 'string' && rawReferer.trim() ? parseOriginFromReferer(rawReferer.trim()) : null;
  if (typeof rawReferer === 'string' && rawReferer.trim() && (!refererOrigin || !allowedOrigins.has(refererOrigin))) {
    return {
      ok: false,
      code: 'FORBIDDEN_REFERER',
      message: '非法的 Referer 来源，已阻断跨站请求',
    };
  }

  // 4. Mutating routes (POST) MUST supply a validated Origin or Referer matching exact bound origin
  if ((req.method ?? 'GET').toUpperCase() !== 'GET' && (req.method ?? 'GET').toUpperCase() !== 'HEAD') {
    if (!normOrigin && !refererOrigin) {
      return {
        ok: false,
        code: 'MISSING_ORIGIN',
        message: '变更操作必须携带匹配的本地 Origin 或 Referer 请求头',
      };
    }
  }

  return { ok: true };
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 1024 * 1024) {
      throw new Error('Request body exceeds 1MB limit');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  const parsed = JSON.parse(text);
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function renderDashboardHtml(workspaceDir: string, baseUrl: string): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SoundWorkbench 2.0 · CAD 轻量化桌面同步代理</title>
  <style>
    :root {
      --bg: #f4f6fa;
      --surface: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
      --primary: #1d4ed8;
      --primary-hover: #1e40af;
      --success: #059669;
      --warn: #d97706;
      --danger: #dc2626;
      --radius: 12px;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    header {
      background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
      color: #fff;
      padding: 18px 28px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    header h1 { margin: 0; font-size: 18px; font-weight: 600; letter-spacing: 0.3px; }
    header .meta { font-size: 12px; opacity: 0.85; }
    main { max-width: 1180px; margin: 22px auto; padding: 0 20px 40px; }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 14px;
      margin-bottom: 18px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px 18px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .card .label { font-size: 12px; color: var(--muted); }
    .card .value { font-size: 26px; font-weight: 700; margin-top: 4px; }
    .toolbar {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      align-items: center;
      margin-bottom: 16px;
      background: var(--surface);
      padding: 14px 16px;
      border-radius: var(--radius);
      border: 1px solid var(--border);
    }
    input[type="text"] {
      padding: 8px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      font-size: 13px;
      min-width: 210px;
    }
    button {
      border: none;
      border-radius: 8px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      background: var(--primary);
      color: #fff;
      transition: background 0.15s;
    }
    button:hover { background: var(--primary-hover); }
    button.secondary { background: #e2e8f0; color: #1e293b; }
    button.secondary:hover { background: #cbd5e1; }
    button.success { background: var(--success); }
    button.warn { background: var(--warn); }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow: hidden;
    }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 11px 14px; text-align: left; border-bottom: 1px solid var(--border); }
    th { background: #f8fafc; font-weight: 600; color: #334155; }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      margin-left: 4px;
    }
    .b-controlled { background: #dcfce7; color: #166534; }
    .b-checkout { background: #fef3c7; color: #92400e; }
    .b-ro { background: #e0f2fe; color: #075985; }
    .b-rw { background: #fee2e2; color: #991b1b; }
    .b-dirty { background: #ffedd5; color: #9a3412; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .empty-row { text-align: center; color: #64748b; }
    #toast {
      margin-bottom: 14px;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
      display: none;
    }
    #toast.ok { display: block; background: #dcfce7; color: #166534; border: 1px solid #86efac; }
    #toast.err { display: block; background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>SoundWorkbench 2.0 · SolidWorks / UG 轻量化图档协同工作站</h1>
      <div class="meta">工作区: ${escapeHtml(workspaceDir)} &nbsp;|&nbsp; PLM: ${escapeHtml(baseUrl)} &nbsp;|&nbsp; 仅本机 127.0.0.1 可访问</div>
    </div>
    <button id="btnRefresh" class="secondary" type="button">刷新状态</button>
  </header>
  <main>
    <div id="toast"></div>
    <section class="cards">
      <div class="card"><div class="label">受控图档总数</div><div class="value" id="cTotal">-</div></div>
      <div class="card"><div class="label">已检出锁定（可写 0644）</div><div class="value" id="cOut">-</div></div>
      <div class="card"><div class="label">只读保护中（0444）</div><div class="value" id="cRo">-</div></div>
      <div class="card"><div class="label">本地待检入变更</div><div class="value" id="cDirty">-</div></div>
    </section>
    <section class="toolbar">
      <input id="sapInput" type="text" placeholder="输入 SAP 料号拉取图档（留空拉取全部）" />
      <button id="btnPull" type="button">从 PLM 拉取图档 (Pull)</button>
      <button id="btnSyncProps" class="secondary" type="button">同步 SolidWorks/UG 属性字典</button>
    </section>
    <section class="panel">
      <table>
        <thead>
          <tr>
            <th>SAP 料号</th>
            <th>图档名称</th>
            <th>版本 / 工具</th>
            <th>PLM 锁态</th>
            <th>本地权限</th>
            <th>SHA-256</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody id="fileRows">
          <tr><td colspan="7" class="empty-row">加载中...</td></tr>
        </tbody>
      </table>
    </section>
  </main>
  <script>
    function showToast(msg, isErr) {
      const el = document.getElementById('toast');
      el.className = isErr ? 'err' : 'ok';
      el.textContent = msg;
    }

    function createBadge(text, cls) {
      const span = document.createElement('span');
      span.className = 'badge ' + cls;
      span.textContent = text;
      return span;
    }

    async function api(path, body) {
      const opts = body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : { method: 'GET' };
      const res = await fetch(path, opts);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || ('HTTP ' + res.status));
      return data;
    }

    function renderFileRows(files) {
      const tbody = document.getElementById('fileRows');
      tbody.replaceChildren();
      if (!files.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 7;
        td.className = 'empty-row';
        td.textContent = '当前工作区暂无受控图档，请先点击「从 PLM 拉取图档」';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      for (const f of files) {
        const tr = document.createElement('tr');

        const tdSap = document.createElement('td');
        tdSap.className = 'mono';
        tdSap.textContent = String(f.sapCode || '');
        tr.appendChild(tdSap);

        const tdName = document.createElement('td');
        const strong = document.createElement('strong');
        strong.textContent = String(f.fileName || '');
        tdName.appendChild(strong);
        if (f.dirty) {
          tdName.appendChild(createBadge('本地已改', 'b-dirty'));
        }
        tr.appendChild(tdName);

        const tdVer = document.createElement('td');
        tdVer.textContent = String(f.version || '') + ' · ' + String(f.cadTool || '');
        tr.appendChild(tdVer);

        const tdLock = document.createElement('td');
        if (f.lockState === 'checked_out') {
          tdLock.appendChild(createBadge('已检出 (' + String(f.checkedOutBy || '我') + ')', 'b-checkout'));
        } else {
          tdLock.appendChild(createBadge('受控锁定', 'b-controlled'));
        }
        tr.appendChild(tdLock);

        const tdPerm = document.createElement('td');
        tdPerm.appendChild(
          f.readOnlyOnDisk ? createBadge('只读 0444', 'b-ro') : createBadge('可写 0644', 'b-rw')
        );
        tr.appendChild(tdPerm);

        const tdSha = document.createElement('td');
        tdSha.className = 'mono';
        tdSha.textContent = String(f.currentSha256 || f.baseSha256 || '-').slice(0, 12);
        tr.appendChild(tdSha);

        const tdAction = document.createElement('td');
        const btn = document.createElement('button');
        btn.type = 'button';
        if (f.lockState === 'checked_out') {
          btn.className = 'success';
          btn.textContent = '检入升版 (Checkin)';
          btn.addEventListener('click', () => doCheckin(f.sapCode, f.fileName));
        } else {
          btn.className = 'warn';
          btn.textContent = '检出编辑 (Checkout)';
          btn.addEventListener('click', () => doCheckout(f.sapCode, f.fileName));
        }
        tdAction.appendChild(btn);
        tr.appendChild(tdAction);

        tbody.appendChild(tr);
      }
    }

    async function refreshStatus() {
      try {
        const s = await api('/api/status');
        document.getElementById('cTotal').textContent = String(s.totalFiles);
        document.getElementById('cOut').textContent = String(s.checkedOutCount);
        document.getElementById('cRo').textContent = String(s.readOnlyCount);
        document.getElementById('cDirty').textContent = String(s.dirtyCount);
        renderFileRows(s.files || []);
      } catch (e) {
        showToast('刷新失败: ' + e.message, true);
      }
    }

    async function doPull() {
      const sapCode = document.getElementById('sapInput').value.trim();
      try {
        const r = await api('/api/pull', { sapCode: sapCode || undefined });
        showToast('拉取完成：共同步 ' + r.total + ' 份受控图档（已自动施加 0444 只读保护）', false);
        refreshStatus();
      } catch (e) { showToast('拉取失败: ' + e.message, true); }
    }

    async function doCheckout(sapCode, fileName) {
      try {
        await api('/api/checkout', { sapCode, fileName });
        showToast('已获取 PLM 检出锁并解锁本地写权限：' + sapCode + '/' + fileName, false);
        refreshStatus();
      } catch (e) { showToast('检出被阻断: ' + e.message, true); }
    }

    async function doCheckin(sapCode, fileName) {
      const note = prompt('请输入本次检入变更说明（可选）:', '结构迭代更新');
      if (note === null) return;
      try {
        const r = await api('/api/checkin', { sapCode, fileName, note });
        showToast('检入成功：新版本 ' + r.version + '，本地文件已恢复 0444 只读保护', false);
        refreshStatus();
      } catch (e) { showToast('检入失败: ' + e.message, true); }
    }

    async function doSyncProps() {
      try {
        const r = await api('/api/sync-props', {});
        showToast('属性字典同步完成：' + r.rowCount + ' 条物料已写入 ' + r.filePath, false);
      } catch (e) { showToast('属性同步失败: ' + e.message, true); }
    }

    document.getElementById('btnRefresh').addEventListener('click', refreshStatus);
    document.getElementById('btnPull').addEventListener('click', doPull);
    document.getElementById('btnSyncProps').addEventListener('click', doSyncProps);
    refreshStatus();
  </script>
</body>
</html>`;
}

export interface LocalUiServerHandle {
  server: http.Server;
  url: string;
  port: number;
  close: () => Promise<void>;
}

/**
 * Start lightweight local SoundWorkbench 2.0 dashboard strictly bound to 127.0.0.1.
 */
export async function startLocalUiServer(
  manager: CadWorkspaceManager,
  port: number,
): Promise<LocalUiServerHandle> {
  let boundPort = port;

  const server = http.createServer(async (req, res) => {
    try {
      const sec = validateRequestSecurity(req, boundPort);
      if (!sec.ok) {
        sendJson(res, 403, { code: sec.code, message: sec.message });
        return;
      }

      const urlObj = new URL(req.url ?? '/', `http://127.0.0.1:${boundPort}`);
      const pathname = urlObj.pathname;

      if (req.method === 'GET' && pathname === '/') {
        const html = Buffer.from(
          renderDashboardHtml(manager.workspaceDir, manager.client.baseUrl),
          'utf8',
        );
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': String(html.length),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy':
            "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        sendJson(res, 200, manager.status());
        return;
      }

      if (req.method === 'POST' && pathname === '/api/pull') {
        const body = await readJsonBody(req);
        const result = await manager.pull({
          sapCode: typeof body.sapCode === 'string' ? body.sapCode : undefined,
          fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
          force: body.force === true,
        });
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/checkout') {
        const body = await readJsonBody(req);
        const sapCode = String(body.sapCode ?? '').trim();
        const fileName = String(body.fileName ?? '').trim();
        if (!sapCode || !fileName) {
          sendJson(res, 400, { code: 'INVALID_ARGS', message: '缺少 sapCode 或 fileName' });
          return;
        }
        const result = await manager.checkout(
          sapCode,
          fileName,
          typeof body.note === 'string' ? body.note : undefined,
        );
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/checkin') {
        const body = await readJsonBody(req);
        const sapCode = String(body.sapCode ?? '').trim();
        const fileName = String(body.fileName ?? '').trim();
        if (!sapCode || !fileName) {
          sendJson(res, 400, { code: 'INVALID_ARGS', message: '缺少 sapCode 或 fileName' });
          return;
        }

        // Security: restrict optional stepPath/pdfPath/bomPath strictly inside managed workspaceDir (blocking symlink escape)
        let safeStepPath: string | undefined;
        let safePdfPath: string | undefined;
        let safeBomPath: string | undefined;
        try {
          if (typeof body.stepPath === 'string' && body.stepPath.trim()) {
            safeStepPath = resolveWorkspaceContainedPath(
              manager.workspaceDir,
              body.stepPath,
              'stepPath',
            );
          }
          if (typeof body.pdfPath === 'string' && body.pdfPath.trim()) {
            safePdfPath = resolveWorkspaceContainedPath(
              manager.workspaceDir,
              body.pdfPath,
              'pdfPath',
            );
          }
          if (typeof body.bomPath === 'string' && body.bomPath.trim()) {
            safeBomPath = resolveWorkspaceContainedPath(
              manager.workspaceDir,
              body.bomPath,
              'bomPath',
            );
          }
        } catch (pathErr) {
          sendJson(res, 400, {
            code: 'PATH_OUTSIDE_WORKSPACE',
            message: pathErr instanceof Error ? pathErr.message : String(pathErr),
          });
          return;
        }

        const result = await manager.checkin(sapCode, fileName, {
          version: typeof body.version === 'string' ? body.version : undefined,
          stepPath: safeStepPath,
          pdfPath: safePdfPath,
          bomPath: safeBomPath,
          note: typeof body.note === 'string' ? body.note : undefined,
        });
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/sync-props') {
        const body = await readJsonBody(req);
        const result = await manager.syncProps({
          q: typeof body.q === 'string' ? body.q : undefined,
          limit: typeof body.limit === 'number' ? body.limit : undefined,
        });
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { code: 'NOT_FOUND', message: `未知路径：${pathname}` });
    } catch (err) {
      if (err instanceof PlmApiError) {
        sendJson(res, err.status || 502, {
          code: err.code,
          message: err.message,
          details: err.details,
        });
        return;
      }
      sendJson(res, 500, {
        code: 'AGENT_ERROR',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  boundPort = addr.port;
  return {
    server,
    port: boundPort,
    url: `http://127.0.0.1:${boundPort}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
