import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCadBomFile, type ParsedCadBomResult } from './bom-parser.js';
import {
  WORKSPACE_CONFIG_FILENAME,
  WORKSPACE_META_DIR,
  WORKSPACE_STATE_FILENAME,
} from './config.js';
import { PlmApiError, type PlmClient } from './plm-client.js';
import type {
  CadToolName,
  PlmCadBomImportResponse,
  PlmCadLockResponse,
  PlmVaultFile,
  TrackedWorkspaceFile,
  VaultFileCategory,
  WorkspaceConfigFile,
  WorkspaceFileStatus,
  WorkspaceStateFile,
  WorkspaceStatusSummary,
} from './types.js';

export const READ_ONLY_MODE = 0o444;
export const WRITABLE_MODE = 0o644;

export function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function sha256File(filePath: string): string {
  return sha256Buffer(readFileSync(filePath));
}

export function setFileReadOnly(filePath: string): void {
  chmodSync(filePath, READ_ONLY_MODE);
}

export function setFileWritable(filePath: string): void {
  chmodSync(filePath, WRITABLE_MODE);
}

export function isFileReadOnly(filePath: string): boolean {
  const st = statSync(filePath);
  return (st.mode & 0o222) === 0;
}

export function makeTrackKey(sapCode: string, fileName: string): string {
  return `${sapCode.trim()}/${fileName.trim()}`;
}

export function sanitizeSegment(raw: string, label: string): string {
  const clean = raw.trim();
  if (
    !clean ||
    clean === '.' ||
    clean === '..' ||
    clean.includes('/') ||
    clean.includes('\\') ||
    clean.includes('\0') ||
    clean.includes('..')
  ) {
    throw new Error(`非法的${label}（包含路径穿越或非法字符）: ${raw}`);
  }
  return clean;
}

export function assertNoSymlinkPath(workspaceDir: string, targetPath: string): void {
  const root = path.resolve(workspaceDir);
  const resolved = path.resolve(targetPath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`路径越界保护拦截：${targetPath}`);
  }
  const rel = path.relative(root, resolved);
  if (!rel) return;
  const segments = rel.split(path.sep).filter(Boolean);
  let cursor = root;
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    if (existsSync(cursor)) {
      const lst = lstatSync(cursor);
      if (lst.isSymbolicLink()) {
        throw new Error(`符号链接保护拦截：禁止访问工作区内的符号链接路径 ${cursor}`);
      }
    }
  }
}

export function resolveWorkspaceContainedPath(
  workspaceDir: string,
  rawPath: string,
  label: string,
): string {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    throw new Error(`非法的 ${label} 路径`);
  }
  const root = path.resolve(workspaceDir);
  const rootReal = realpathSync(root);
  const candidate = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(root, trimmed);

  if (candidate === root || !candidate.startsWith(root + path.sep)) {
    throw new Error(`${label} 路径必须位于受控工作区内（已拦截越界路径）：${rawPath}`);
  }
  assertNoSymlinkPath(root, candidate);
  if (!existsSync(candidate)) {
    throw new Error(`指定的 ${label} 文件不存在：${candidate}`);
  }
  const candidateReal = realpathSync(candidate);
  if (candidateReal === rootReal || !candidateReal.startsWith(rootReal + path.sep)) {
    throw new Error(`${label} 真实路径逃逸受控工作区（已拦截符号链接逃逸）：${rawPath}`);
  }
  if (!statSync(candidateReal).isFile()) {
    throw new Error(`指定的 ${label} 不是普通文件：${candidateReal}`);
  }
  return candidateReal;
}

export function resolveManagedFilePath(
  workspaceDir: string,
  sapCode: string,
  fileName: string,
): { absPath: string; relPath: string } {
  const safeSap = sanitizeSegment(sapCode, 'SAP 料号');
  const safeFile = sanitizeSegment(fileName, '文件名');
  const root = path.resolve(workspaceDir);
  const relPath = path.join(safeSap, safeFile);
  const absPath = path.resolve(root, relPath);
  if (absPath !== root && !absPath.startsWith(root + path.sep)) {
    throw new Error(`路径越界保护拦截：${relPath}`);
  }
  assertNoSymlinkPath(root, absPath);
  return { absPath, relPath: `${safeSap}/${safeFile}` };
}

function getMetaDir(workspaceDir: string): string {
  return path.join(path.resolve(workspaceDir), WORKSPACE_META_DIR);
}

function getStatePath(workspaceDir: string): string {
  return path.join(getMetaDir(workspaceDir), WORKSPACE_STATE_FILENAME);
}

function getConfigPath(workspaceDir: string): string {
  return path.join(getMetaDir(workspaceDir), WORKSPACE_CONFIG_FILENAME);
}

export function loadWorkspaceState(workspaceDir: string): WorkspaceStateFile {
  const statePath = getStatePath(workspaceDir);
  if (!existsSync(statePath)) {
    return {
      schema: 'soundworkbench.cad_workspace_state.v1',
      updatedAt: new Date().toISOString(),
      files: {},
    };
  }
  const raw = JSON.parse(readFileSync(statePath, 'utf8')) as Partial<WorkspaceStateFile>;
  return {
    schema: 'soundworkbench.cad_workspace_state.v1',
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
    files: raw.files && typeof raw.files === 'object' ? raw.files : {},
  };
}

export function saveWorkspaceState(workspaceDir: string, state: WorkspaceStateFile): void {
  const metaDir = getMetaDir(workspaceDir);
  mkdirSync(metaDir, { recursive: true });
  state.updatedAt = new Date().toISOString();
  writeFileSync(getStatePath(workspaceDir), JSON.stringify(state, null, 2) + '\n', 'utf8');
}

export function inferCategoryFromExt(fileName: string): VaultFileCategory {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.step' || ext === '.stp' || ext === '.igs') return 'step_3d';
  if (ext === '.pdf') return 'pdf_2d';
  if (ext === '.zip' || ext === '.gbr' || ext === '.gerber') return 'gerber';
  return 'native_cad';
}

export function inferCadToolFromExt(fileName: string, fallback: CadToolName): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.sldprt' || ext === '.sldasm' || ext === '.slddrw') return 'SolidWorks';
  if (ext === '.prt') return 'UG';
  if (ext === '.dsn' || ext === '.brd') return 'Cadence';
  if (ext === '.schdoc' || ext === '.pcbdoc') return 'Altium';
  return fallback;
}

export interface PullResultItem {
  sapCode: string;
  fileName: string;
  fileId: string;
  version: string;
  relativePath: string;
  sha256: string;
  action: 'downloaded' | 'up_to_date' | 'skipped_checked_out';
  readOnly: boolean;
}

export interface CheckinResult {
  sapCode: string;
  fileName: string;
  version: string;
  sha256: string;
  readOnlyRestored: boolean;
  nativeUpload: { status: 'uploaded' | 'skipped_duplicate'; fileId: string; sha256: string };
  neutralUploads: Array<{
    fileCategory: VaultFileCategory;
    fileName: string;
    status: 'uploaded' | 'skipped_duplicate';
    fileId: string;
    sha256: string;
  }>;
  bomReconciliation: PlmCadBomImportResponse | null;
  lockResult: PlmCadLockResponse;
}

export class CadWorkspaceManager {
  readonly workspaceDir: string;
  readonly client: PlmClient;
  readonly defaultTool: CadToolName;

  constructor(workspaceDir: string, client: PlmClient, defaultTool: CadToolName = 'SolidWorks') {
    this.workspaceDir = path.resolve(workspaceDir);
    this.client = client;
    this.defaultTool = defaultTool;
  }

  /** Initialize a local managed CAD workspace (never persists secrets to disk). */
  init(): { workspaceDir: string; configPath: string; statePath: string } {
    const metaDir = getMetaDir(this.workspaceDir);
    mkdirSync(metaDir, { recursive: true });

    const configPath = getConfigPath(this.workspaceDir);
    const config: WorkspaceConfigFile = {
      schema: 'soundworkbench.cad_workspace_config.v1',
      baseUrl: this.client.baseUrl,
      defaultTool: this.defaultTool,
      createdAt: new Date().toISOString(),
    };
    writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');

    const statePath = getStatePath(this.workspaceDir);
    if (!existsSync(statePath)) {
      saveWorkspaceState(this.workspaceDir, {
        schema: 'soundworkbench.cad_workspace_state.v1',
        updatedAt: new Date().toISOString(),
        files: {},
      });
    }

    return { workspaceDir: this.workspaceDir, configPath, statePath };
  }

  /** Pull controlled CAD files from PLM Vault into local workspace and set OS read-only (0444). */
  async pull(
    options: { sapCode?: string; fileName?: string; fileCategory?: string; force?: boolean } = {},
  ): Promise<{ total: number; items: PullResultItem[] }> {
    const state = loadWorkspaceState(this.workspaceDir);
    const vaultRes = await this.client.listAllVaultFiles({
      sapCode: options.sapCode,
      fileCategory: options.fileCategory,
      q: options.fileName,
    });

    // Keep latest revision per (sapCode, fileName) since listVaultFiles is ordered DESC
    const latestByKey = new Map<string, PlmVaultFile>();
    for (const f of vaultRes.items) {
      if (f.lifecycle === '已作废') continue;
      if (options.fileName && f.fileName !== options.fileName) continue;
      const key = makeTrackKey(f.sapCode, f.fileName);
      if (!latestByKey.has(key)) {
        latestByKey.set(key, f);
      }
    }

    const results: PullResultItem[] = [];
    const nowIso = new Date().toISOString();

    for (const [key, remote] of latestByKey.entries()) {
      const existing = state.files[key];
      const { absPath, relPath } = resolveManagedFilePath(
        this.workspaceDir,
        remote.sapCode,
        remote.fileName,
      );

      // Protect locally checked-out file from accidental overwrite unless --force
      if (existing && existing.lockState === 'checked_out' && !options.force) {
        results.push({
          sapCode: remote.sapCode,
          fileName: remote.fileName,
          fileId: existing.fileId,
          version: existing.version,
          relativePath: relPath,
          sha256: existing.baseSha256,
          action: 'skipped_checked_out',
          readOnly: existsSync(absPath) ? isFileReadOnly(absPath) : false,
        });
        continue;
      }

      // Skip download if local disk already matches exact remote SHA-256
      if (existsSync(absPath) && remote.sha256) {
        const localSha = sha256File(absPath);
        if (localSha.toLowerCase() === remote.sha256.toLowerCase()) {
          setFileReadOnly(absPath);
          state.files[key] = {
            sapCode: remote.sapCode,
            fileName: remote.fileName,
            relativePath: relPath,
            fileId: remote.fileId,
            fileCategory: remote.fileCategory,
            cadTool: remote.cadTool || inferCadToolFromExt(remote.fileName, this.defaultTool),
            version: remote.version,
            baseSha256: localSha,
            sizeBytes: remote.sizeBytes || statSync(absPath).size,
            lockState: 'controlled',
            checkedOutBy: null,
            checkedOutAt: null,
            pulledAt: existing?.pulledAt ?? nowIso,
            lastSyncedAt: nowIso,
          };
          results.push({
            sapCode: remote.sapCode,
            fileName: remote.fileName,
            fileId: remote.fileId,
            version: remote.version,
            relativePath: relPath,
            sha256: localSha,
            action: 'up_to_date',
            readOnly: true,
          });
          continue;
        }
      }

      const downloaded = await this.client.downloadVaultFile(remote.fileId);
      const actualSha = sha256Buffer(downloaded.buffer);
      const expectedSha = downloaded.sha256Header || remote.sha256;
      if (expectedSha && actualSha.toLowerCase() !== expectedSha.toLowerCase()) {
        throw new Error(
          `图档 ${remote.fileName} SHA-256 完整性校验失败：期望 ${expectedSha}，实际 ${actualSha}`,
        );
      }

      mkdirSync(path.dirname(absPath), { recursive: true });
      assertNoSymlinkPath(this.workspaceDir, absPath);
      if (existsSync(absPath) && isFileReadOnly(absPath)) {
        setFileWritable(absPath);
      }
      writeFileSync(absPath, downloaded.buffer);
      setFileReadOnly(absPath);

      state.files[key] = {
        sapCode: remote.sapCode,
        fileName: remote.fileName,
        relativePath: relPath,
        fileId: remote.fileId,
        fileCategory: remote.fileCategory,
        cadTool: remote.cadTool || inferCadToolFromExt(remote.fileName, this.defaultTool),
        version: remote.version,
        baseSha256: actualSha,
        sizeBytes: downloaded.buffer.length,
        lockState: 'controlled',
        checkedOutBy: null,
        checkedOutAt: null,
        pulledAt: nowIso,
        lastSyncedAt: nowIso,
      };

      results.push({
        sapCode: remote.sapCode,
        fileName: remote.fileName,
        fileId: remote.fileId,
        version: remote.version,
        relativePath: relPath,
        sha256: actualSha,
        action: 'downloaded',
        readOnly: isFileReadOnly(absPath),
      });
    }

    saveWorkspaceState(this.workspaceDir, state);
    return { total: results.length, items: results };
  }

  /** Inspect local workspace status, SHA-256 dirty detection, and OS read-only flags. */
  status(): WorkspaceStatusSummary {
    const state = loadWorkspaceState(this.workspaceDir);
    const items: WorkspaceFileStatus[] = [];

    for (const tracked of Object.values(state.files)) {
      const { absPath } = resolveManagedFilePath(
        this.workspaceDir,
        tracked.sapCode,
        tracked.fileName,
      );
      const existsOnDisk = existsSync(absPath);
      const readOnlyOnDisk = existsOnDisk ? isFileReadOnly(absPath) : false;
      const currentSha256 = existsOnDisk ? sha256File(absPath) : null;
      const dirty = Boolean(
        existsOnDisk &&
          currentSha256 &&
          tracked.baseSha256 &&
          currentSha256.toLowerCase() !== tracked.baseSha256.toLowerCase(),
      );

      items.push({
        ...tracked,
        existsOnDisk,
        readOnlyOnDisk,
        currentSha256,
        dirty,
      });
    }

    items.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

    return {
      workspaceDir: this.workspaceDir,
      baseUrl: this.client.baseUrl,
      totalFiles: items.length,
      checkedOutCount: items.filter((i) => i.lockState === 'checked_out').length,
      dirtyCount: items.filter((i) => i.dirty).length,
      missingCount: items.filter((i) => !i.existsOnDisk).length,
      readOnlyCount: items.filter((i) => i.readOnlyOnDisk).length,
      files: items,
    };
  }

  /**
   * Acquire remote PLM FOR UPDATE lock via plmCadLock.
   * Local file is flipped writable (0644) ONLY if remote lock acquisition succeeds!
   * On 409 conflict, the local file remains strictly read-only (0444).
   */
  async checkout(
    sapCode: string,
    fileName: string,
    note?: string,
  ): Promise<{ lockResult: PlmCadLockResponse; localPath: string; readOnly: boolean }> {
    const { absPath, relPath } = resolveManagedFilePath(this.workspaceDir, sapCode, fileName);

    // Acquire remote PLM lock FIRST — never flip writable before lock succeeds
    const lockResult = await this.client.cadLock({
      sapCode,
      fileName,
      action: 'checkout',
      note,
    });

    if (existsSync(absPath)) {
      assertNoSymlinkPath(this.workspaceDir, absPath);
      setFileWritable(absPath);
    }

    const state = loadWorkspaceState(this.workspaceDir);
    const key = makeTrackKey(sapCode, fileName);
    const existing = state.files[key];
    const nowIso = new Date().toISOString();
    const diskSha = existsSync(absPath) ? sha256File(absPath) : existing?.baseSha256 ?? '';
    const diskSize = existsSync(absPath) ? statSync(absPath).size : existing?.sizeBytes ?? 0;

    state.files[key] = {
      sapCode,
      fileName,
      relativePath: relPath,
      fileId: existing?.fileId ?? '',
      fileCategory: existing?.fileCategory ?? inferCategoryFromExt(fileName),
      cadTool: existing?.cadTool ?? inferCadToolFromExt(fileName, this.defaultTool),
      version: lockResult.file.rev || existing?.version || 'A.1',
      baseSha256: existing?.baseSha256 || diskSha,
      sizeBytes: diskSize,
      lockState: 'checked_out',
      checkedOutBy: lockResult.file.checkedOutBy,
      checkedOutAt: lockResult.file.checkedOutAt ?? nowIso,
      pulledAt: existing?.pulledAt ?? nowIso,
      lastSyncedAt: nowIso,
    };
    saveWorkspaceState(this.workspaceDir, state);

    return {
      lockResult,
      localPath: absPath,
      readOnly: existsSync(absPath) ? isFileReadOnly(absPath) : false,
    };
  }

  private async uploadFileIdempotent(
    existingVaultFiles: PlmVaultFile[],
    params: {
      sapCode: string;
      filePath: string;
      fileCategory: VaultFileCategory;
      cadTool: string;
      version?: string;
      note?: string;
    },
  ): Promise<{ status: 'uploaded' | 'skipped_duplicate'; fileId: string; sha256: string }> {
    const content = readFileSync(params.filePath);
    const digest = sha256Buffer(content);
    const baseName = path.basename(params.filePath);

    const dup = existingVaultFiles.find(
      (f) =>
        f.lifecycle !== '已作废' &&
        f.fileCategory === params.fileCategory &&
        f.sha256.toLowerCase() === digest.toLowerCase(),
    );
    if (dup) {
      return { status: 'skipped_duplicate', fileId: dup.fileId, sha256: digest };
    }

    const uploaded = await this.client.uploadVaultFile({
      sapCode: params.sapCode,
      fileName: baseName,
      fileCategory: params.fileCategory,
      cadTool: params.cadTool,
      version: params.version,
      content,
      note: params.note,
    });
    return {
      status: 'uploaded',
      fileId: uploaded.file.fileId,
      sha256: uploaded.file.sha256 || digest,
    };
  }

  /**
   * Check in modified CAD file:
   *  1. Compute SHA-256 & idempotently upload native CAD revision to PLM Vault
   *  2. Upload optional neutral STEP (--step) and 2D PDF (--pdf)
   *  3. Import optional CAD BOM (--bom) for SAP reconciliation & redline diff
   *  4. Release remote lock & bump version via plmCadLock (action: 'checkin')
   *  5. Restore OS read-only guard (0444) & update state.json
   */
  async checkin(
    sapCode: string,
    fileName: string,
    options: {
      version?: string;
      stepPath?: string;
      pdfPath?: string;
      bomPath?: string;
      cadTool?: string;
      note?: string;
    } = {},
  ): Promise<CheckinResult> {
    const { absPath, relPath } = resolveManagedFilePath(this.workspaceDir, sapCode, fileName);
    if (!existsSync(absPath)) {
      throw new Error(`本地工作区找不到待检入图档：${absPath}`);
    }

    const state = loadWorkspaceState(this.workspaceDir);
    const key = makeTrackKey(sapCode, fileName);
    const existing = state.files[key];
    const cadTool =
      options.cadTool || existing?.cadTool || inferCadToolFromExt(fileName, this.defaultTool);

    // 0. Pre-verify local & remote lock ownership BEFORE uploading any Vault blobs (prevents orphan WIP blobs on 409)
    if (!existing || existing.lockState !== 'checked_out') {
      throw new PlmApiError(
        409,
        'CAD_NOT_CHECKED_OUT',
        `图档 ${fileName} 当前未在本机处于检出锁定态，已阻断上传；请先执行 checkout 获取 PLM 行锁`,
      );
    }
    try {
      const partsRes = await this.client.searchParts({ q: sapCode, pageSize: 20 });
      const matchedPart = partsRes.items?.find((p) => p.sap === sapCode);
      const remoteFile = matchedPart?.files?.find((f) => f.fileName === fileName);
      if (remoteFile) {
        if (remoteFile.lockState !== 'checked_out') {
          throw new PlmApiError(
            409,
            'CAD_NOT_CHECKED_OUT',
            `远端 PLM 图档 ${fileName} 当前未处于检出态，已阻断孤儿文件上传`,
          );
        }
        if (
          existing.checkedOutBy &&
          remoteFile.checkedOutBy &&
          remoteFile.checkedOutBy !== existing.checkedOutBy
        ) {
          throw new PlmApiError(
            409,
            'CAD_LOCK_CONFLICT',
            `远端 PLM 图档 ${fileName} 当前已被 ${remoteFile.checkedOutBy} 检出锁定，已阻断上传`,
            { checkedOutBy: remoteFile.checkedOutBy },
          );
        }
      }
    } catch (err) {
      if (err instanceof PlmApiError && err.status === 409) {
        throw err;
      }
      // Best-effort remote preflight when plmParts metadata is unavailable; local lock check still enforced above.
    }

    const vaultList = await this.client.listAllVaultFiles({ sapCode });
    const existingVaultFiles = vaultList.items ?? [];

    // 1. Upload native CAD file (idempotent SHA-256 check)
    const nativeUpload = await this.uploadFileIdempotent(existingVaultFiles, {
      sapCode,
      filePath: absPath,
      fileCategory: existing?.fileCategory ?? inferCategoryFromExt(fileName),
      cadTool,
      version: options.version,
      note: options.note || `桌面代理检入原生图档 ${fileName}`,
    });

    // 2. Upload optional neutral STEP / PDF deliverables
    const neutralUploads: CheckinResult['neutralUploads'] = [];
    if (options.stepPath) {
      const resolvedStep = path.resolve(options.stepPath);
      if (!existsSync(resolvedStep)) {
        throw new Error(`指定的 STEP 中性模型文件不存在：${resolvedStep}`);
      }
      const res = await this.uploadFileIdempotent(existingVaultFiles, {
        sapCode,
        filePath: resolvedStep,
        fileCategory: 'step_3d',
        cadTool,
        version: options.version,
        note: options.note || `随 ${fileName} 检入自动上传 3D STEP`,
      });
      neutralUploads.push({
        fileCategory: 'step_3d',
        fileName: path.basename(resolvedStep),
        ...res,
      });
    }
    if (options.pdfPath) {
      const resolvedPdf = path.resolve(options.pdfPath);
      if (!existsSync(resolvedPdf)) {
        throw new Error(`指定的 2D 工程图 PDF 文件不存在：${resolvedPdf}`);
      }
      const res = await this.uploadFileIdempotent(existingVaultFiles, {
        sapCode,
        filePath: resolvedPdf,
        fileCategory: 'pdf_2d',
        cadTool,
        version: options.version,
        note: options.note || `随 ${fileName} 检入自动上传 2D 工程图 PDF`,
      });
      neutralUploads.push({
        fileCategory: 'pdf_2d',
        fileName: path.basename(resolvedPdf),
        ...res,
      });
    }

    // 3. Import optional CAD BOM for SAP reconciliation
    let bomReconciliation: PlmCadBomImportResponse | null = null;
    if (options.bomPath) {
      const resolvedBom = path.resolve(options.bomPath);
      if (!existsSync(resolvedBom)) {
        throw new Error(`指定的 BOM 文件不存在：${resolvedBom}`);
      }
      const parsedBom = parseCadBomFile(resolvedBom, { toolHint: cadTool });
      if (parsedBom.rows.length > 0) {
        bomReconciliation = await this.client.importCadBom({
          tool: parsedBom.sourceTool || cadTool,
          parentMaterial: sapCode,
          rows: parsedBom.rows,
        });
      }
    }

    // 4. Release remote lock & bump version
    const lockResult = await this.client.cadLock({
      sapCode,
      fileName,
      action: 'checkin',
      version: options.version,
      note: options.note,
    });

    // 5. Restore OS-level read-only protection (0444)
    setFileReadOnly(absPath);
    const finalSha = sha256File(absPath);
    const finalVer = lockResult.file.rev || options.version || existing?.version || 'A.1';
    const nowIso = new Date().toISOString();

    state.files[key] = {
      sapCode,
      fileName,
      relativePath: relPath,
      fileId: nativeUpload.fileId || existing?.fileId || '',
      fileCategory: existing?.fileCategory ?? inferCategoryFromExt(fileName),
      cadTool,
      version: finalVer,
      baseSha256: finalSha,
      sizeBytes: statSync(absPath).size,
      lockState: 'controlled',
      checkedOutBy: null,
      checkedOutAt: null,
      pulledAt: existing?.pulledAt ?? nowIso,
      lastSyncedAt: nowIso,
    };
    saveWorkspaceState(this.workspaceDir, state);

    return {
      sapCode,
      fileName,
      version: finalVer,
      sha256: finalSha,
      readOnlyRestored: isFileReadOnly(absPath),
      nativeUpload,
      neutralUploads,
      bomReconciliation,
      lockResult,
    };
  }

  /** Pull SolidWorks / UG custom property dictionary from PLM via plmCadBridgeExport. */
  async syncProps(
    options: { q?: string; limit?: number; outFile?: string } = {},
  ): Promise<{ filePath: string; rowCount: number; generatedAt: string }> {
    const exported = await this.client.exportCadBridge('solidworks_props', {
      q: options.q,
      limit: options.limit,
    });
    const outPath = options.outFile
      ? path.resolve(options.outFile)
      : path.join(getMetaDir(this.workspaceDir), 'solidworks-props.json');
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, exported.content, 'utf8');
    return {
      filePath: outPath,
      rowCount: exported.rowCount,
      generatedAt: exported.generatedAt,
    };
  }

  /**
   * Extract standardized BOM rows from CSV/TSV/JSON (cross-platform) or invoke
   * Windows SolidWorks Document Manager / NXOpen headless helpers for .sldasm/.prt.
   */
  extractBom(filePath: string, options: { toolHint?: string } = {}): ParsedCadBomResult {
    const resolved = path.resolve(filePath);
    if (!existsSync(resolved)) {
      throw new Error(`待提取 BOM 文件不存在：${resolved}`);
    }
    const ext = path.extname(resolved).toLowerCase();

    if (ext === '.csv' || ext === '.tsv' || ext === '.txt' || ext === '.json') {
      return parseCadBomFile(resolved, { toolHint: options.toolHint });
    }

    const thisDir = path.dirname(fileURLToPath(import.meta.url));
    const windowsDir = path.resolve(thisDir, '..', 'windows');

    if (ext === '.sldasm' || ext === '.sldprt') {
      if (process.platform !== 'win32') {
        throw new Error(
          `原生 ${ext} 无界面解析依赖 Windows SolidWorks Document Manager (SwDocumentMgr.dll)。` +
            `请先在 Windows 运行 windows/Extract-SolidWorksBom.ps1 生成 JSON/CSV 清单后再执行。`,
        );
      }
      const script = path.join(windowsDir, 'Extract-SolidWorksBom.ps1');
      const outJson = path.join(getMetaDir(this.workspaceDir), 'extracted-sw-bom.json');
      mkdirSync(path.dirname(outJson), { recursive: true });
      const res = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-InputPath', resolved, '-OutputJson', outJson],
        { encoding: 'utf8' },
      );
      if (res.status !== 0) {
        throw new Error(`Extract-SolidWorksBom.ps1 执行失败: ${res.stderr || res.stdout}`);
      }
      return parseCadBomFile(outJson, { toolHint: 'SolidWorks' });
    }

    if (ext === '.prt') {
      const nxJournal = path.join(windowsDir, 'nx_extract_bom.py');
      const nxRunner = process.env.UGII_BASE_DIR
        ? path.join(process.env.UGII_BASE_DIR, 'NXBIN', 'run_journal.exe')
        : 'run_journal';
      const outJson = path.join(getMetaDir(this.workspaceDir), 'extracted-nx-bom.json');
      mkdirSync(path.dirname(outJson), { recursive: true });
      const res = spawnSync(
        nxRunner,
        [nxJournal, '-args', resolved, outJson],
        { encoding: 'utf8' },
      );
      if (res.status !== 0) {
        throw new Error(
          `NXOpen BOM 提取失败（请确认 UG/NX 环境或导出 UG BOM CSV）：${res.stderr || res.stdout}`,
        );
      }
      return parseCadBomFile(outJson, { toolHint: 'UG' });
    }

    throw new Error(`不支持的 BOM 文件格式：${ext}（支持 .csv/.tsv/.json/.sldasm/.prt）`);
  }
}
