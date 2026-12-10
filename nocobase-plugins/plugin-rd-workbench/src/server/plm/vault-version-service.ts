import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Database } from '@nocobase/database';
import type {
  PlmVaultFile,
  PlmVaultFileLifecycle,
  PlmVaultFilesListResponse,
  PlmVaultHistoryResponse,
} from '../../shared/plm/index';
import type { WorkbenchActor } from '../auth-helpers';
import { isPostgresDb, runPgSelect } from '../sap-plm-service';
import {
  createVaultStorageAdapter,
  getVaultRootDir,
  resolveSafeStoragePath,
} from '../vault-storage-adapter';
import {
  assertActiveEcnForMaterial,
  PlmServiceError,
  toPlain,
  unwrapStateMachineResult,
} from './common';
import {
  evaluateVaultFileTransition,
  evaluateVaultRevisionGuard,
} from './state-machines';
import {
  BUNDLED_SAMPLE_STEPS,
  compareVaultRevisionsAsc,
  type CreateVaultRevisionParams,
  deriveDefaultDocMasterId,
  findRowsByDocMasterId,
  is3dCadFileName,
  loadBundledSampleStepBuffer,
  mapVaultFileRow,
  nextMajorLetter,
  parseVersionParts,
  resolveBundledSampleStep,
  SAFE_EXTENSION_MIME,
  sanitizeVaultFileName,
  SUPPORTED_3D_EXTENSIONS,
  VaultHistoryQuerySchema,
  VaultReleaseInputSchema,
} from './vault-common';

export async function resolveNextRevisionPlan(
  db: Database,
  params: {
    sapCode: string;
    docMasterId?: string;
    requestedVersion?: string;
    revAction?: 'minor' | 'major';
    ecnNo?: string;
  },
  fileId: string,
  transaction?: any,
): Promise<{
  docMasterId: string;
  sapCode: string;
  majorRev: string;
  minorIter: number;
  version: string;
  ecnNo: string | null;
  supersedeWipFileId: string | null;
}> {
  const cleanSap = params.sapCode.trim();
  const cleanMaster = params.docMasterId?.trim();
  if (!cleanMaster) {
    const parsedVer = parseVersionParts(params.requestedVersion || 'A.1');
    return {
      docMasterId: deriveDefaultDocMasterId(cleanSap, fileId),
      sapCode: cleanSap,
      majorRev: parsedVer.majorRev,
      minorIter: parsedVer.minorIter,
      version: params.requestedVersion?.trim() || `${parsedVer.majorRev}.${parsedVer.minorIter}`,
      ecnNo: params.ecnNo?.trim() || null,
      supersedeWipFileId: null,
    };
  }

  const txOpts = transaction
    ? { transaction, lock: transaction?.LOCK?.UPDATE ?? 'UPDATE' }
    : {};
  const existingRows = await findRowsByDocMasterId(db, cleanMaster, txOpts, Boolean(transaction));

  if (existingRows.length === 0) {
    const parsedVer = parseVersionParts(params.requestedVersion || 'A.1');
    return {
      docMasterId: cleanMaster,
      sapCode: cleanSap,
      majorRev: parsedVer.majorRev,
      minorIter: parsedVer.minorIter,
      version: params.requestedVersion?.trim() || `${parsedVer.majorRev}.${parsedVer.minorIter}`,
      ecnNo: params.ecnNo?.trim() || null,
      supersedeWipFileId: null,
    };
  }

  const mapped = existingRows.map((r) => mapVaultFileRow(r)).sort(compareVaultRevisionsAsc);
  const latest = mapped[mapped.length - 1]!;
  const canonicalSapCode = latest.sapCode;

  const revGuardPlan = unwrapStateMachineResult(
    evaluateVaultRevisionGuard({
      docMasterId: cleanMaster,
      providedSapCode: cleanSap,
      canonicalSapCode,
      latestFileId: latest.fileId,
      latestVersion: latest.version,
      latestMajorRev: latest.majorRev,
      latestMinorIter: latest.minorIter,
      latestLifecycle: latest.lifecycle,
      latestEcnNo: latest.ecnNo,
      revAction: params.revAction,
      requestedEcnNo: params.ecnNo,
      nextMajorRev: nextMajorLetter(latest.majorRev),
    }),
  );

  let verifiedEcnNo = revGuardPlan.ecnNo;
  if (revGuardPlan.requiresActiveEcn) {
    verifiedEcnNo = await assertActiveEcnForMaterial(
      db,
      canonicalSapCode,
      params.ecnNo,
      transaction,
    );
  }

  return {
    docMasterId: cleanMaster,
    sapCode: canonicalSapCode,
    majorRev: revGuardPlan.majorRev,
    minorIter: revGuardPlan.minorIter,
    version: revGuardPlan.version,
    ecnNo: verifiedEcnNo,
    supersedeWipFileId: revGuardPlan.supersedeWipFileId,
  };
}

export async function createVaultFileRevisionInTx(
  db: Database,
  params: CreateVaultRevisionParams,
  actor: WorkbenchActor,
  nowMs: number,
): Promise<PlmVaultFile> {
  return db.sequelize.transaction(async (transaction: any) => {
    const model = db.getCollection('rd_plm_files')!.model;
    const plan = await resolveNextRevisionPlan(
      db,
      {
        sapCode: params.sapCode,
        docMasterId: params.docMasterId,
        requestedVersion: params.requestedVersion,
        revAction: params.revAction,
        ecnNo: params.ecnNo,
      },
      params.fileId,
      transaction,
    );

    if (plan.supersedeWipFileId) {
      await model.update(
        {
          is_latest: false,
          superseded_by_file_id: params.fileId,
        },
        { where: { file_id: plan.supersedeWipFileId }, transaction },
      );
    }

    const created = await model.create(
      {
        file_id: params.fileId,
        sap_code: plan.sapCode,
        file_name: params.safeName,
        file_category: params.fileCategory,
        cad_tool: params.cadTool,
        version: plan.version,
        doc_master_id: plan.docMasterId,
        major_rev: plan.majorRev,
        minor_iter: plan.minorIter,
        is_latest: true,
        superseded_by_file_id: null,
        ecn_no: plan.ecnNo,
        mime_type: params.mimeType,
        size_bytes: params.sizeBytes,
        sha256: params.sha256,
        storage_key: params.storageKey,
        lifecycle: 'WIP',
        uploaded_by: actor.name,
        uploaded_by_user_id: actor.userId,
        uploaded_at: new Date(nowMs),
        note: params.note,
      },
      { transaction },
    );
    return mapVaultFileRow(toPlain(created));
  });
}

// ==================== Vault File Actions ====================

export interface ListVaultFilesFilter {
  sapCode?: string;
  fileCategory?: string;
  lifecycle?: string;
  docMasterId?: string;
  latestOnly?: boolean;
  q?: string;
}

export async function listVaultFiles(
  db: Database,
  filter: ListVaultFilesFilter = {},
): Promise<PlmVaultFilesListResponse> {
  const sapCode = (filter.sapCode ?? '').trim();
  const fileCategory = (filter.fileCategory ?? '').trim();
  const lifecycle = (filter.lifecycle ?? '').trim();
  const docMasterId = (filter.docMasterId ?? '').trim();
  const latestOnly = filter.latestOnly === true;
  const q = (filter.q ?? '').trim();

  let rawRows: Record<string, any>[] = [];
  if (isPostgresDb(db)) {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (sapCode) {
      params.push(sapCode);
      clauses.push(`sap_code = $${params.length}`);
    }
    if (fileCategory && fileCategory !== 'ALL') {
      params.push(fileCategory);
      clauses.push(`file_category = $${params.length}`);
    }
    if (lifecycle && lifecycle !== 'ALL') {
      params.push(lifecycle);
      clauses.push(`lifecycle = $${params.length}`);
    }
    if (docMasterId) {
      params.push(docMasterId);
      clauses.push(`doc_master_id = $${params.length}`);
    }
    if (latestOnly) {
      clauses.push(`COALESCE(is_latest, TRUE) = TRUE`);
    }
    if (q) {
      params.push(`%${q}%`);
      const idx = params.length;
      clauses.push(
        `(file_id ILIKE $${idx} OR sap_code ILIKE $${idx} OR file_name ILIKE $${idx} OR COALESCE(doc_master_id, '') ILIKE $${idx} OR COALESCE(note, '') ILIKE $${idx})`,
      );
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    rawRows = await runPgSelect(
      db,
      `SELECT * FROM rd_plm_files ${whereSql} ORDER BY uploaded_at DESC, id DESC LIMIT 500`,
      params,
    );
  } else {
    const col = db.getCollection('rd_plm_files');
    const all = col ? await col.model.findAll({ order: [['id', 'DESC']] }) : [];
    const qLower = q.toLowerCase();
    rawRows = all.map(toPlain).filter((r) => {
      if (sapCode && String(r.sap_code) !== sapCode) return false;
      if (fileCategory && fileCategory !== 'ALL' && String(r.file_category) !== fileCategory) {
        return false;
      }
      if (lifecycle && lifecycle !== 'ALL' && String(r.lifecycle) !== lifecycle) return false;
      if (docMasterId && String(r.doc_master_id ?? '') !== docMasterId) return false;
      if (latestOnly && r.is_latest === false) return false;
      if (qLower) {
        const hit =
          String(r.file_id ?? '').toLowerCase().includes(qLower) ||
          String(r.sap_code ?? '').toLowerCase().includes(qLower) ||
          String(r.file_name ?? '').toLowerCase().includes(qLower) ||
          String(r.doc_master_id ?? '').toLowerCase().includes(qLower) ||
          String(r.note ?? '').toLowerCase().includes(qLower);
        if (!hit) return false;
      }
      return true;
    });
  }

  const items = rawRows.map(mapVaultFileRow);
  return { total: items.length, items };
}

export async function getVaultFileHistory(
  db: Database,
  docMasterIdRaw: string,
): Promise<PlmVaultHistoryResponse> {
  const parsed = VaultHistoryQuerySchema.safeParse({ docMasterId: docMasterIdRaw });
  if (!parsed.success) {
    throw new PlmServiceError('INVALID_DOC_MASTER_ID', 400, '缺少有效的 docMasterId 参数');
  }
  const docMasterId = parsed.data.docMasterId;
  const rows = await findRowsByDocMasterId(db, docMasterId);

  if (rows.length === 0) {
    throw new PlmServiceError(
      'DOC_MASTER_NOT_FOUND',
      404,
      `未找到文档主对象的版本履历：${docMasterId}`,
    );
  }

  const items = rows.map((r) => mapVaultFileRow(r)).sort(compareVaultRevisionsAsc);
  const latestReleased =
    [...items].reverse().find((item) => item.lifecycle === '已发布' && item.isLatest) ??
    [...items].reverse().find((item) => item.lifecycle === '已发布') ??
    null;
  const latestOverall = items[items.length - 1] ?? null;

  return {
    docMasterId,
    total: items.length,
    latestFileId: latestOverall?.fileId ?? null,
    latestReleasedFileId: latestReleased?.fileId ?? null,
    items,
  };
}


// ==================== On-Read Integrity Verification & Download ====================

export interface VaultDownloadPayload {
  file: PlmVaultFile;
  buffer: Buffer;
  contentType: string;
  contentDisposition: string;
  headers: Record<string, string>;
}

export async function readAndVerifyVaultBlob(
  plain: Record<string, any>,
  file: PlmVaultFile,
  env: Record<string, string | undefined> = process.env,
): Promise<{ buffer: Buffer; effectiveSha256: string; isSeedSynthetic: boolean }> {
  const storageKey = String(plain.storage_key ?? '');
  const vaultRoot = getVaultRootDir(env);
  const matchedSampleStep = resolveBundledSampleStep(file.fileId, storageKey, file.fileName);
  const isSeededSampleStep =
    Boolean(matchedSampleStep) || (storageKey.startsWith('seed/') && is3dCadFileName(file.fileName));

  if (isSeededSampleStep) {
    const spec = matchedSampleStep ?? BUNDLED_SAMPLE_STEPS[0]!;
    const targetKey =
      !storageKey || storageKey.startsWith('seed/') ? spec.materializedKey : storageKey;
    const targetPath = resolveSafeStoragePath(vaultRoot, targetKey);
    let buffer: Buffer;
    if (existsSync(targetPath)) {
      buffer = readFileSync(targetPath);
    } else {
      buffer = loadBundledSampleStepBuffer(spec.bundledFileName);
      writeFileSync(targetPath, buffer);
    }
    if (file.lifecycle === '已发布') {
      try {
        chmodSync(targetPath, 0o444);
      } catch {
        // ignore on filesystems without POSIX mode bits
      }
    }
    const effectiveSha256 = createHash('sha256').update(buffer).digest('hex');
    const expectedSha256 = String(plain.sha256 ?? '').trim().toLowerCase();
    if (expectedSha256 && effectiveSha256 !== expectedSha256) {
      throw new PlmServiceError(
        'VAULT_INTEGRITY_MISMATCH',
        500,
        '受控文件完整性校验失败（SHA-256 不一致），已阻断下载',
        { fileId: file.fileId, expectedSha256, actualSha256: effectiveSha256 },
      );
    }
    return { buffer, effectiveSha256, isSeedSynthetic: false };
  }

  if (storageKey.startsWith('seed/')) {
    const syntheticText = [
      `SoundWorkbench PLM 受控电子仓示范文件`,
      `文件编号: ${file.fileId}`,
      `SAP 料号: ${file.sapCode}`,
      `文件名称: ${file.fileName}`,
      `受控版本: ${file.version} (${file.lifecycle})`,
      `SHA-256: ${file.sha256}`,
      `备注: ${file.note || '研发工作台受控文档'}`,
    ].join('\n');
    return {
      buffer: Buffer.from(syntheticText, 'utf8'),
      effectiveSha256: file.sha256,
      isSeedSynthetic: true,
    };
  }

  const adapter = createVaultStorageAdapter(env);
  const buffer = await adapter.getObject(storageKey);

  // Pillar 2: Strict On-Read SHA-256 Integrity Verification for all real disk files!
  const actualSha256 = createHash('sha256').update(buffer).digest('hex');
  const expectedSha256 = String(plain.sha256 ?? '').trim().toLowerCase();
  if (expectedSha256 && actualSha256 !== expectedSha256) {
    throw new PlmServiceError(
      'VAULT_INTEGRITY_MISMATCH',
      500,
      '受控文件完整性校验失败（SHA-256 不一致），已阻断下载',
      { fileId: file.fileId, expectedSha256, actualSha256 },
    );
  }

  return { buffer, effectiveSha256: actualSha256, isSeedSynthetic: false };
}

export async function downloadVaultFile(
  db: Database,
  fileId: string,
  inline = false,
  env: Record<string, string | undefined> = process.env,
): Promise<VaultDownloadPayload> {
  const cleanId = fileId.trim();
  if (!cleanId) {
    throw new PlmServiceError('INVALID_FILE_ID', 400, '缺少 fileId 参数');
  }
  const model = db.getCollection('rd_plm_files')!.model;
  const row = await model.findOne({ where: { file_id: cleanId } });
  if (!row) {
    throw new PlmServiceError('VAULT_FILE_NOT_FOUND', 404, `未找到受控电子仓文件：${cleanId}`);
  }
  const plain = toPlain(row);
  const file = mapVaultFileRow(plain);
  const { safeName, ext } = sanitizeVaultFileName(file.fileName);

  const { buffer, effectiveSha256 } = await readAndVerifyVaultBlob(plain, file, env);

  const contentType = SUPPORTED_3D_EXTENSIONS.has(ext)
    ? 'application/octet-stream'
    : (SAFE_EXTENSION_MIME[ext] ?? 'application/octet-stream');
  const asciiFallback = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const dispositionType = inline ? 'inline' : 'attachment';
  const contentDisposition = `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`;

  return {
    file: { ...file, sizeBytes: buffer.length, sha256: effectiveSha256 },
    buffer,
    contentType,
    contentDisposition,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': contentDisposition,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
      'Cache-Control': 'private, no-store',
      'X-PLM-File-SHA256': effectiveSha256,
    },
  };
}

export async function transitionVaultFileLifecycle(
  db: Database,
  input: unknown,
  actor: WorkbenchActor,
  env: Record<string, string | undefined> = process.env,
): Promise<PlmVaultFile> {
  const parsed = VaultReleaseInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new PlmServiceError('INVALID_VAULT_RELEASE', 400, '图档状态流转参数无效', {
      issues: parsed.error.issues.slice(0, 6),
    });
  }
  const { fileId, action, note, overrideReason } = parsed.data;

  let releasedStorageKey: string | null = null;

  const updatedFile = await db.sequelize.transaction(async (transaction: any) => {
    const model = db.getCollection('rd_plm_files')!.model;
    const row = await model.findOne({
      where: { file_id: fileId },
      transaction,
      lock: transaction?.LOCK?.UPDATE ?? 'UPDATE',
    });
    if (!row) {
      throw new PlmServiceError('VAULT_FILE_NOT_FOUND', 404, `未找到受控图档：${fileId}`);
    }
    const plain = toPlain(row);
    const current = String(plain.lifecycle ?? 'WIP') as PlmVaultFileLifecycle;

    const transitionPlan = unwrapStateMachineResult(
      evaluateVaultFileTransition({
        fileId,
        currentLifecycle: current,
        action,
        isLatest: plain.is_latest !== false,
        supersededByFileId: plain.superseded_by_file_id ? String(plain.superseded_by_file_id) : null,
        createdByUserId: plain.uploaded_by_user_id ? String(plain.uploaded_by_user_id) : null,
        actor,
        overrideReason,
        env,
        illegalTransitionStatus: 409,
        allowIdempotentObsolete: true,
      }),
    );

    const nextLifecycle = transitionPlan.nextLifecycle as PlmVaultFileLifecycle;
    const sodAuditNote = transitionPlan.sodAuditNote;

    const noteParts = [
      String(plain.note ?? '').trim(),
      note?.trim() ? `[${actor.name}] ${note.trim()}` : '',
      sodAuditNote ?? '',
    ].filter(Boolean);
    const nextNote = noteParts.join(' · ');

    // Pillar 1: On release, automatically supersede any active prior revision of the same doc_master_id
    if (nextLifecycle === '已发布') {
      const hasExplicitMaster = Boolean(plain.doc_master_id && String(plain.doc_master_id).trim());
      const docMasterId = hasExplicitMaster ? String(plain.doc_master_id).trim() : `DOC-${fileId}`;
      const parsedVer = parseVersionParts(String(plain.version ?? 'A.1'));

      const siblings = await findRowsByDocMasterId(
        db,
        docMasterId,
        { transaction, lock: transaction?.LOCK?.UPDATE ?? 'UPDATE' },
        true,
      );
      for (const sibPlain of siblings) {
        const sibId = String(sibPlain.file_id);
        if (sibId === fileId) continue;
        // P2-1: Only supersede revisions that are still marked is_latest !== false (never re-append notes onto already-superseded history)
        if (sibPlain.is_latest !== false) {
          const sibNoteParts = [
            String(sibPlain.note ?? '').trim(),
            String(sibPlain.lifecycle ?? '') === '已发布'
              ? `[自动替代] 已被新发布版本 ${String(plain.version ?? '')} (${fileId}) 替代`
              : '',
          ].filter(Boolean);
          await model.update(
            {
              is_latest: false,
              superseded_by_file_id: sibPlain.superseded_by_file_id || fileId,
              note: sibNoteParts.join(' · '),
            },
            { where: { file_id: sibId }, transaction },
          );
        }
      }

      const updateFields: Record<string, unknown> = {
        lifecycle: nextLifecycle,
        is_latest: true,
        note: nextNote,
      };
      if (!hasExplicitMaster) {
        updateFields.doc_master_id = docMasterId;
        updateFields.major_rev = parsedVer.majorRev;
        updateFields.minor_iter = parsedVer.minorIter;
      }

      await model.update(updateFields, { where: { file_id: fileId }, transaction });

      const storageKey = String(plain.storage_key ?? '');
      if (storageKey && !storageKey.startsWith('seed/')) {
        releasedStorageKey = storageKey;
      }

      return mapVaultFileRow({
        ...plain,
        ...updateFields,
      });
    }

    await model.update(
      { lifecycle: nextLifecycle, note: nextNote },
      { where: { file_id: fileId }, transaction },
    );

    return mapVaultFileRow({ ...plain, lifecycle: nextLifecycle, note: nextNote });
  });

  // Pillar 2: Physical OS read-only lock (chmod 0444) immediately after commit for real released disk files
  if (releasedStorageKey) {
    const adapter = createVaultStorageAdapter(env);
    await adapter.lockReadOnly(releasedStorageKey);
  }

  return updatedFile;
}

