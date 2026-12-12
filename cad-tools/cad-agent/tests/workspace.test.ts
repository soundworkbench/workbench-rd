import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PlmApiError, PlmClient } from '../src/plm-client.js';
import { startLocalUiServer } from '../src/ui-server.js';
import { CadWorkspaceManager, isFileReadOnly, sha256Buffer } from '../src/workspace.js';
import { startMockPlmServer, type MockPlmServerContext } from './mock-plm-server.js';

describe('CadWorkspaceManager End-to-End Lifecycle & OS Read-Only Guard', () => {
  let mockServer: MockPlmServerContext;
  let tmpDir: string;
  let manager: CadWorkspaceManager;

  beforeEach(async () => {
    mockServer = await startMockPlmServer();
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'soundworkbench-cad-agent-test-'));
    const client = new PlmClient(mockServer.baseUrl, mockServer.expectedToken);
    manager = new CadWorkspaceManager(tmpDir, client, 'SolidWorks');
  });

  afterEach(async () => {
    await mockServer.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('executes full init -> pull(0444) -> checkout(0644) -> modify -> checkin(upload+STEP+PDF+BOM+unlock+0444)', async () => {
    const initialContent = Buffer.from('SOLIDWORKS-SLDASM-REV-A1-BINARY-DATA');
    mockServer.seedVaultFile({
      sapCode: '101-ASM-X1',
      fileName: 'DemoDevice-X1_Housing.sldasm',
      fileCategory: 'native_cad',
      cadTool: 'SolidWorks',
      version: 'A.1',
      content: initialContent,
    });

    // 1. init
    const initRes = manager.init();
    expect(initRes.workspaceDir).toBe(path.resolve(tmpDir));
    const savedConfig = readFileSync(initRes.configPath, 'utf8');
    expect(savedConfig).not.toContain(mockServer.expectedToken);

    // 2. pull -> downloads file and enforces OS read-only (0444)
    const pullRes = await manager.pull({ sapCode: '101-ASM-X1' });
    expect(pullRes.total).toBe(1);
    expect(pullRes.items[0]?.action).toBe('downloaded');
    expect(pullRes.items[0]?.readOnly).toBe(true);

    const localFile = path.join(tmpDir, '101-ASM-X1', 'DemoDevice-X1_Housing.sldasm');
    expect(isFileReadOnly(localFile)).toBe(true);

    // Verify status detects controlled + read-only + clean
    const statusAfterPull = manager.status();
    expect(statusAfterPull.totalFiles).toBe(1);
    expect(statusAfterPull.readOnlyCount).toBe(1);
    expect(statusAfterPull.checkedOutCount).toBe(0);
    expect(statusAfterPull.dirtyCount).toBe(0);

    // 3. checkout -> acquires remote FOR UPDATE lock and flips local file writable (0644)
    const checkoutRes = await manager.checkout('101-ASM-X1', 'DemoDevice-X1_Housing.sldasm', '修改壳体筋位');
    expect(checkoutRes.lockResult.file.lockState).toBe('checked_out');
    expect(checkoutRes.readOnly).toBe(false);
    expect(isFileReadOnly(localFile)).toBe(false);

    // 4. modify local file -> status detects dirty SHA-256
    const modifiedContent = Buffer.from('SOLIDWORKS-SLDASM-REV-B1-UPDATED-RIBS');
    writeFileSync(localFile, modifiedContent);

    const statusAfterEdit = manager.status();
    expect(statusAfterEdit.checkedOutCount).toBe(1);
    expect(statusAfterEdit.dirtyCount).toBe(1);
    expect(statusAfterEdit.files[0]?.currentSha256).toBe(sha256Buffer(modifiedContent));

    // Prepare optional neutral STEP, 2D PDF, and BOM JSON for checkin
    const stagingDir = path.join(tmpDir, '_staging');
    const stepFile = path.join(stagingDir, 'DemoDevice-X1_Housing.step');
    const pdfFile = path.join(stagingDir, 'DemoDevice-X1_Housing.pdf');
    const bomFile = path.join(stagingDir, 'bom_manifest.json');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(stagingDir, { recursive: true });
    writeFileSync(stepFile, 'ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n');
    writeFileSync(pdfFile, '%PDF-1.4\n% 2D Drawing\n%%EOF\n');
    writeFileSync(
      bomFile,
      JSON.stringify({
        schema: 'soundworkbench.cad.bom_manifest.v1',
        sourceTool: 'SolidWorks',
        parentSapCode: '101-ASM-X1',
        items: [
          { sapCode: 'HALB-HSG-001', name: '压铸铝合金前壳体', qty: 1, unit: 'EA' },
          { sapCode: 'ROH-SCR-M3', name: '不锈钢防松螺钉 M3x8', qty: 4, unit: 'EA' },
        ],
      }),
    );

    // 5. checkin -> uploads native + STEP + PDF, reconciles BOM, releases lock, restores 0444 read-only
    const checkinRes = await manager.checkin('101-ASM-X1', 'DemoDevice-X1_Housing.sldasm', {
      version: 'B.1',
      stepPath: stepFile,
      pdfPath: pdfFile,
      bomPath: bomFile,
      note: '加强壳体防跌落筋位并导出 STEP/PDF',
    });

    expect(checkinRes.version).toBe('B.1');
    expect(checkinRes.sha256).toBe(sha256Buffer(modifiedContent));
    expect(checkinRes.nativeUpload.status).toBe('uploaded');
    expect(checkinRes.neutralUploads).toHaveLength(2);
    expect(checkinRes.neutralUploads.map((u) => u.fileCategory)).toEqual(['step_3d', 'pdf_2d']);
    expect(checkinRes.bomReconciliation?.matchedCount).toBe(2);
    expect(checkinRes.lockResult.file.lockState).toBe('controlled');
    expect(checkinRes.readOnlyRestored).toBe(true);
    expect(isFileReadOnly(localFile)).toBe(true);

    // Verify final status is controlled, clean, and 0444 read-only
    const finalStatus = manager.status();
    expect(finalStatus.checkedOutCount).toBe(0);
    expect(finalStatus.dirtyCount).toBe(0);
    expect(finalStatus.readOnlyCount).toBe(1);
    expect(finalStatus.files[0]?.version).toBe('B.1');

    // Verify exact calls on mock PLM server
    expect(mockServer.uploadCalls).toHaveLength(3);
    expect(mockServer.bomImports).toHaveLength(1);
    expect(mockServer.lockCalls.map((c) => c.action)).toEqual(['checkout', 'checkin']);
  });

  it('handles 409 CAD_LOCK_CONFLICT strictly without unlocking local 0444 read-only file', async () => {
    mockServer.seedVaultFile({
      sapCode: '101-ASM-X1',
      fileName: 'DemoDevice-X1_Shell.prt',
      fileCategory: 'native_cad',
      cadTool: 'UG',
      version: 'A.2',
      content: Buffer.from('NX-PRT-CONTENT-LOCKED-BY-PEER'),
      lockedByOther: { name: '结构主管-张工', userId: 'usr_other_engineer' },
    });

    manager.init();
    await manager.pull({ sapCode: '101-ASM-X1' });
    const localFile = path.join(tmpDir, '101-ASM-X1', 'DemoDevice-X1_Shell.prt');
    expect(isFileReadOnly(localFile)).toBe(true);

    let caught: unknown = null;
    try {
      await manager.checkout('101-ASM-X1', 'DemoDevice-X1_Shell.prt');
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(PlmApiError);
    expect((caught as PlmApiError).status).toBe(409);
    expect((caught as PlmApiError).code).toBe('CAD_LOCK_CONFLICT');

    // CRITICAL: local file MUST remain strictly 0444 read-only and state controlled!
    expect(isFileReadOnly(localFile)).toBe(true);
    const st = manager.status();
    expect(st.checkedOutCount).toBe(0);
    expect(st.files[0]?.lockState).toBe('controlled');
  });

  it('syncs SolidWorks custom properties dictionary and enforces localhost-only security & XSS-free UI', async () => {
    manager.init();
    const syncRes = await manager.syncProps();
    expect(syncRes.rowCount).toBe(4);
    const propsJson = JSON.parse(readFileSync(syncRes.filePath, 'utf8'));
    expect(propsJson.schema).toBe('soundworkbench.solidworks.custom_properties.v1');
    expect(propsJson.properties.length).toBe(4);

    // Start local UI server on ephemeral 127.0.0.1 port
    const ui = await startLocalUiServer(manager, 0);
    try {
      expect(ui.url.startsWith('http://127.0.0.1:')).toBe(true);

      // 1. Zero DOM XSS: HTML contains no innerHTML and no inline onclick handlers, plus strict CSP
      const pageRes = await fetch(ui.url);
      expect(pageRes.status).toBe(200);
      expect(pageRes.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      const html = await pageRes.text();
      expect(html).toContain('SoundWorkbench 2.0');
      expect(html).not.toContain('innerHTML');
      expect(html).not.toContain('onclick=');

      const statusRes = await fetch(`${ui.url}/api/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { totalFiles: number };
      expect(statusJson.totalFiles).toBe(0);

      // 2. DNS Rebinding defense: foreign Host header must be rejected with 403 FORBIDDEN_HOST
      const badHostStatus = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port: ui.port,
            path: '/api/status',
            method: 'GET',
            headers: { Host: 'evil.rebind.example:1234' },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () =>
              resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
            );
          },
        );
        req.on('error', reject);
        req.end();
      });
      expect(badHostStatus.status).toBe(403);
      expect(badHostStatus.body).toContain('FORBIDDEN_HOST');

      // 3. Cross-origin and cross-port localhost Origin must be rejected
      const foreignOriginRes = await fetch(`${ui.url}/api/status`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(foreignOriginRes.status).toBe(403);

      const otherPortOriginRes = await fetch(`${ui.url}/api/sync-props`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:9999' },
        body: '{}',
      });
      expect(otherPortOriginRes.status).toBe(403);

      // 4. Mutating POST without Origin or Referer must be rejected
      const noOriginPostRes = await fetch(`${ui.url}/api/sync-props`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      expect(noOriginPostRes.status).toBe(403);

      // 5. Mutating POST with foreign Referer must be rejected
      const badRefererPostRes = await fetch(`${ui.url}/api/sync-props`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Referer: 'https://evil.example.com/attack' },
        body: '{}',
      });
      expect(badRefererPostRes.status).toBe(403);

      // 6. Mutating POST with exact bound Origin succeeds
      const validPostRes = await fetch(`${ui.url}/api/sync-props`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ui.url },
        body: '{}',
      });
      expect(validPostRes.status).toBe(200);
    } finally {
      await ui.close();
    }
  });

  it('blocks arbitrary filesystem & symlink escape paths in HTTP POST /api/checkin', async () => {
    mockServer.seedVaultFile({
      sapCode: '101-ASM-X1',
      fileName: 'DemoDevice-X1_Housing.sldasm',
      fileCategory: 'native_cad',
      cadTool: 'SolidWorks',
      version: 'A.1',
      content: Buffer.from('INITIAL-ASM'),
    });
    manager.init();
    await manager.pull({ sapCode: '101-ASM-X1' });
    await manager.checkout('101-ASM-X1', 'DemoDevice-X1_Housing.sldasm');

    // Create sensitive file OUTSIDE managed workspace + symlink INSIDE workspace pointing outside
    const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'soundworkbench-outside-'));
    const outsidePdf = path.join(outsideDir, 'secret.pdf');
    writeFileSync(outsidePdf, '%PDF-1.4\n% SECRET OUTSIDE WORKSPACE\n%%EOF\n');
    const symlinkInsideWs = path.join(tmpDir, 'escape-link.pdf');
    symlinkSync(outsidePdf, symlinkInsideWs);

    const ui = await startLocalUiServer(manager, 0);
    try {
      // Attempt 1: direct outside path
      const resOutside = await fetch(`${ui.url}/api/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ui.url },
        body: JSON.stringify({
          sapCode: '101-ASM-X1',
          fileName: 'DemoDevice-X1_Housing.sldasm',
          pdfPath: outsidePdf,
        }),
      });
      expect(resOutside.status).toBe(400);
      expect(await resOutside.text()).toContain('PATH_OUTSIDE_WORKSPACE');
      expect(mockServer.uploadCalls).toHaveLength(0);

      // Attempt 2: symlink inside workspace escaping outside
      const resSymlink = await fetch(`${ui.url}/api/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ui.url },
        body: JSON.stringify({
          sapCode: '101-ASM-X1',
          fileName: 'DemoDevice-X1_Housing.sldasm',
          pdfPath: 'escape-link.pdf',
        }),
      });
      expect(resSymlink.status).toBe(400);
      expect(await resSymlink.text()).toContain('PATH_OUTSIDE_WORKSPACE');
      expect(mockServer.uploadCalls).toHaveLength(0);
    } finally {
      await ui.close();
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it('prevents orphan vault uploads on checkin without lock and blocks managed path symlinks', async () => {
    mockServer.seedVaultFile({
      sapCode: '101-ASM-X1',
      fileName: 'DemoDevice-X1_Bracket.sldprt',
      fileCategory: 'native_cad',
      cadTool: 'SolidWorks',
      version: 'A.1',
      content: Buffer.from('BRACKET-V1'),
    });
    manager.init();
    await manager.pull({ sapCode: '101-ASM-X1' });

    // Attempt checkin without checkout -> must fail 409 BEFORE any vault upload!
    await expect(manager.checkin('101-ASM-X1', 'DemoDevice-X1_Bracket.sldprt')).rejects.toMatchObject({
      status: 409,
      code: 'CAD_NOT_CHECKED_OUT',
    });
    expect(mockServer.uploadCalls).toHaveLength(0);

    // Symlink placed at managed file location must be blocked
    const outsideTarget = path.join(os.tmpdir(), `soundworkbench-sym-${Date.now()}.txt`);
    writeFileSync(outsideTarget, 'OUTSIDE');
    const symSapDir = path.join(tmpDir, '101-SYM-001');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(symSapDir, { recursive: true });
    symlinkSync(outsideTarget, path.join(symSapDir, 'evil.sldprt'));
    try {
      await expect(manager.checkout('101-SYM-001', 'evil.sldprt')).rejects.toThrow('符号链接');
    } finally {
      rmSync(outsideTarget, { force: true });
    }
  });

  it('paginates beyond 50 vault files for both CAD pull and check-in SHA-256 deduplication (P1-1)', async () => {
    // Seed target file FIRST so it lands at index 64 (page 2 when server returns 50 rows/page)
    const targetBuf = Buffer.from('DEEP-PAGE-TARGET-CAD-BYTES-V65');
    mockServer.seedVaultFile({
      sapCode: '101-DEEP-50',
      fileName: 'DeepPage_Target.sldprt',
      fileCategory: 'native_cad',
      cadTool: 'SolidWorks',
      version: 'A.1',
      content: targetBuf,
    });
    // Seed 64 newer files on the same sapCode so DeepPage_Target sits past the first 50 rows
    for (let i = 1; i <= 64; i++) {
      mockServer.seedVaultFile({
        sapCode: '101-DEEP-50',
        fileName: `Filler_${String(i).padStart(3, '0')}.sldprt`,
        fileCategory: 'native_cad',
        cadTool: 'SolidWorks',
        version: 'A.1',
        content: Buffer.from(`FILLER-${i}`),
      });
    }

    manager.init();

    // 1. Pull ALL 65 files for sapCode (must fetch page 1 + page 2 and include DeepPage_Target!)
    const pullRes = await manager.pull({ sapCode: '101-DEEP-50' });
    expect(pullRes.total).toBe(65);
    expect(pullRes.items.some((i) => i.fileName === 'DeepPage_Target.sldprt')).toBe(true);

    // 2. Check out DeepPage_Target without modifying bytes, then check in:
    //    check-in must paginate all 65 existing files, match SHA-256 on row #65, and skip duplicate upload!
    await manager.checkout('101-DEEP-50', 'DeepPage_Target.sldprt');
    const checkinRes = await manager.checkin('101-DEEP-50', 'DeepPage_Target.sldprt');
    expect(checkinRes.nativeUpload.status).toBe('skipped_duplicate');
    expect(mockServer.uploadCalls).toHaveLength(0);
  });
});
