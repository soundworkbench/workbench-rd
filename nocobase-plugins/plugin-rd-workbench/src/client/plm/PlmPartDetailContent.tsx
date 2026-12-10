import React, { useEffect, useState } from 'react';
import type {
  PlmCadFile,
  PlmPart,
  PlmVaultFile,
  PlmWhereUsedResult,
} from '../../shared/plm/index.js';
import { getSapTypeMeta } from './plmClientTypes.js';
import { fetchPlmWhereUsed } from './plmApi.js';
import { is3dViewableFileName, type Plm3dViewerFileRef } from './Plm3dViewerModal.js';
import { PlmPart3dCard, sortAttached3dFiles } from './PlmPart3dCard.js';

export interface PlmPartDetailProps {
  part: PlmPart;
  whereUsed?: PlmWhereUsedResult | null;
  vaultFiles?: PlmVaultFile[];
  busyFileKey?: string | null;
  onToggleCadLock: (part: PlmPart, file: PlmCadFile) => void;
  onOpen3dViewer?: (file: Plm3dViewerFileRef) => void;
  onVault3dUploaded?: (file: PlmVaultFile) => void;
  onSelectEcn?: (ecnId: string) => void;
  onJumpToProductTree?: (productName: string) => void;
  onSelectProductBom?: (
    productId: string,
    opts?: { plant?: string; bomKey?: string; label?: string },
  ) => void;
  onToast?: (msg: string) => void;
}

export function PlmPartDetailContent({
  part,
  whereUsed: initialWhereUsed,
  vaultFiles = [],
  busyFileKey,
  onToggleCadLock,
  onOpen3dViewer,
  onVault3dUploaded,
  onSelectEcn,
  onJumpToProductTree,
  onSelectProductBom,
  onToast,
}: PlmPartDetailProps) {
  const [whereUsed, setWhereUsed] = useState<PlmWhereUsedResult | null>(
    initialWhereUsed ?? null,
  );
  const [loadingWu, setLoadingWu] = useState(false);

  useEffect(() => {
    setWhereUsed(initialWhereUsed ?? null);
    if (initialWhereUsed) return;
    let cancelled = false;
    setLoadingWu(true);
    fetchPlmWhereUsed(part.sap, { maxDepth: 5 })
      .then((res) => {
        if (!cancelled) setWhereUsed(res);
      })
      .catch(() => {
        // Fallback to part.usedIn gracefully
      })
      .finally(() => {
        if (!cancelled) setLoadingWu(false);
      });
    return () => {
      cancelled = true;
    };
  }, [part.sap, initialWhereUsed]);

  const lifecycleBadgeClass =
    part.lifecycle === '已发布'
      ? 'cs-badge cs-badge--success'
      : part.lifecycle === '变更中'
        ? 'cs-badge cs-badge--warning'
        : part.lifecycle === '已停用'
          ? 'cs-badge cs-badge--danger'
          : 'cs-badge';

  const sapType = getSapTypeMeta(part.productType);
  const isSapLive = part.dataSource === 'sap_live';
  const usedProducts = whereUsed?.usedInProducts ?? part.usedIn;
  const sapParents = whereUsed?.sapParents ?? [];
  const topLevelProducts = whereUsed?.topLevelProducts ?? [];
  const bomRefs = whereUsed?.bomRefs ?? [];
  const hasAnyWhereUsed =
    sapParents.length > 0 ||
    topLevelProducts.length > 0 ||
    bomRefs.length > 0 ||
    usedProducts.length > 0;

  const attached3dFiles = sortAttached3dFiles(
    vaultFiles.filter(
      (vf) =>
        vf.sapCode === part.sap &&
        vf.lifecycle !== '已作废' &&
        is3dViewableFileName(vf.fileName),
    ),
  );
  const primary3dFile = attached3dFiles[0] ?? null;

  const findMatchingVault3dForCadRow = (cadFileName: string): PlmVaultFile | null => {
    if (!is3dViewableFileName(cadFileName) || attached3dFiles.length === 0) return null;
    const lower = cadFileName.trim().toLowerCase();
    return (
      attached3dFiles.find((vf) => vf.fileName.trim().toLowerCase() === lower) ??
      primary3dFile
    );
  };

  return (
    <div data-plm-part-detail={part.sap}>
      <PlmPart3dCard
        part={part}
        attached3dFiles={attached3dFiles}
        onOpen3dViewer={onOpen3dViewer}
        onVault3dUploaded={onVault3dUploaded}
        onToast={onToast}
      />

      <div className="cs-node-row">
        <div className="cs-node-head">
          <div className="cs-node-name">主数据与 SAP S/4HANA 属性</div>
          <span className={lifecycleBadgeClass}>
            <i className="cs-dot" />
            {part.lifecycle}
          </span>
        </div>
        <div className="cs-deliv-row">
          <span className="plm-muted">SAP 料号</span>
          <strong className="plm-code">{part.sap}</strong>
        </div>
        {sapType && (
          <div className="cs-deliv-row">
            <span className="plm-muted">物料类型</span>
            <span className={sapType.className}>{sapType.label}</span>
          </div>
        )}
        {part.productGroup && (
          <div className="cs-deliv-row">
            <span className="plm-muted">物料组</span>
            <strong className="plm-code">{part.productGroup}</strong>
          </div>
        )}
        <div className="cs-deliv-row">
          <span className="plm-muted">基本单位</span>
          <strong>{part.baseUnit || part.unit || '—'}</strong>
        </div>
        {part.plants && part.plants.length > 0 && (
          <div className="cs-deliv-row">
            <span className="plm-muted">所属工厂</span>
            <strong className="plm-code">{part.plants.join(' / ')}</strong>
          </div>
        )}
        {part.spec && part.spec !== part.name && (
          <div className="cs-deliv-row">
            <span className="plm-muted">规格描述</span>
            <span style={{ textAlign: 'right' }}>{part.spec}</span>
          </div>
        )}
        {!isSapLive && (
          <>
            <div className="cs-deliv-row">
              <span className="plm-muted">复用等级</span>
              <strong>{part.reuse}</strong>
            </div>
            <div className="cs-deliv-row">
              <span className="plm-muted">图档锁定</span>
              <strong>{part.lockLabel}</strong>
            </div>
          </>
        )}
        <div className="cs-deliv-row">
          <span className="plm-muted">SAP 同步</span>
          <strong>{part.sapSyncStatus}</strong>
        </div>
        {part.owner && part.owner !== 'SAP S/4HANA' && (
          <div className="cs-deliv-row">
            <span className="plm-muted">责任归属</span>
            <span>{part.owner}</span>
          </div>
        )}
      </div>

      {part.files.length > 0 && (
        <div className="cs-node-row">
          <div className="cs-node-name">受控图档与检入锁定（{part.files.length}）</div>
          {part.files.map((file) => {
            const fileKey = `${part.sap}:${file.fileName}`;
            const isBusy = busyFileKey === fileKey;
            const isCheckedOut = file.lockState === 'checked_out';
            const matchedVault3d = findMatchingVault3dForCadRow(file.fileName);
            return (
              <div className="plm-detail-file" key={file.fileName}>
                <div className="plm-detail-file-meta">
                  <span className="plm-file-name">{file.fileName}</span>
                  <span className="plm-file-sub">
                    <span>{file.fileType}</span>
                    <span>·</span>
                    <span>{file.rev}</span>
                    {isCheckedOut && file.checkedOutBy && (
                      <>
                        <span>·</span>
                        <span style={{ color: 'var(--cs-warning-fg)' }}>
                          {file.checkedOutBy} 检出
                        </span>
                      </>
                    )}
                  </span>
                </div>
                <div className="plm-row-actions">
                  {matchedVault3d && onOpen3dViewer && (
                    <button
                      type="button"
                      className="cs-btn cs-btn--primary plm-btn-sm"
                      data-plm-drawer-cad-3d={file.fileName}
                      onClick={() => onOpen3dViewer(matchedVault3d)}
                    >
                      3D 看图
                    </button>
                  )}
                  <button
                    type="button"
                    className={`cs-btn plm-btn-sm ${
                      isCheckedOut ? 'cs-btn--primary' : 'cs-btn--secondary'
                    }`}
                    data-plm-drawer-lock={file.fileName}
                    disabled={isBusy}
                    onClick={() => onToggleCadLock(part, file)}
                  >
                    {isBusy ? '处理中…' : isCheckedOut ? '检入升版' : '检出锁定'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {part.avl.length > 0 && (
        <div className="cs-node-row">
          <div className="cs-node-name">优选供应商 / 替代料（AVL）</div>
          {part.avl.map((sup, i) => (
            <div className="cs-deliv-row" key={`${sup.vendor}-${i}`}>
              <span>
                {sup.vendor}
                {sup.mpn ? ` · ${sup.mpn}` : ''}
              </span>
              <span
                className={`cs-badge ${
                  sup.status === 'approved'
                    ? 'cs-badge--success'
                    : sup.status === 'pending_ecn'
                      ? 'cs-badge--warning'
                      : 'cs-badge--danger'
                }`}
              >
                {sup.role}
                {sup.status === 'pending_ecn' ? ' · 待 ECN' : ''}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="cs-node-row" data-plm-where-used="true">
        <div className="cs-node-head">
          <div className="cs-node-name">
            Where-Used 反向追溯
            {sapParents.length > 0
              ? `（${sapParents.length} 条父级）`
              : usedProducts.length > 0
                ? `（${usedProducts.length} 款产品）`
                : ''}
          </div>
          {loadingWu && <span className="plm-muted">反查中…</span>}
        </div>

        {topLevelProducts.length > 0 && (
          <div style={{ marginTop: 4 }} data-plm-top-level-products="true">
            <div className="cs-node-meta" style={{ marginBottom: 6 }}>
              顶层受影响成品（{topLevelProducts.length}）
            </div>
            <div className="cs-rel-chips">
              {topLevelProducts.map((prod) => {
                const pType = getSapTypeMeta(prod.productType);
                return (
                  <button
                    key={`${prod.material}-${prod.plant ?? ''}`}
                    type="button"
                    className="cs-rel-chip"
                    title={`点击展开 ${prod.material} · ${prod.name} 的 EBOM`}
                    onClick={() => {
                      if (onSelectProductBom) {
                        onSelectProductBom(prod.material, {
                          plant: prod.plant,
                          label: prod.name,
                        });
                      } else if (onJumpToProductTree) {
                        onJumpToProductTree(prod.name);
                      }
                    }}
                  >
                    <span>{prod.name || prod.material}</span>
                    <span className="plm-code" style={{ marginLeft: 4, fontSize: 11 }}>
                      {prod.material}
                    </span>
                    {pType && (
                      <span className={pType.className} style={{ marginLeft: 4, fontSize: 10 }}>
                        {pType.code}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {sapParents.length > 0 && (
          <div className="plm-wu-table-wrap" data-plm-where-used-sap-parents="true">
            <table className="plm-wu-table">
              <thead>
                <tr>
                  <th>层级</th>
                  <th>父级物料（点击展开 EBOM）</th>
                  <th>工厂</th>
                  <th>用量</th>
                </tr>
              </thead>
              <tbody>
                {sapParents.map((p, idx) => {
                  const pType = getSapTypeMeta(p.productType);
                  return (
                    <tr
                      key={`${p.bomKey}-${p.level}-${idx}`}
                      title={`展开 ${p.parentMaterial} (${p.parentName}) 的多级 EBOM`}
                      onClick={() =>
                        onSelectProductBom?.(p.parentMaterial, {
                          plant: p.plant,
                          bomKey: p.bomKey,
                          label: p.parentName,
                        })
                      }
                    >
                      <td>
                        <span className="plm-lvl-chip">L{p.level}</span>
                      </td>
                      <td>
                        <span className="plm-wu-parent-name">
                          {p.parentName || p.parentMaterial}
                        </span>
                        <span className="plm-code" style={{ fontSize: 11 }}>
                          {p.parentMaterial}
                        </span>
                        {pType && (
                          <span className={pType.className} style={{ marginLeft: 5, fontSize: 10 }}>
                            {pType.code}
                          </span>
                        )}
                      </td>
                      <td className="plm-muted">{p.plant ?? '—'}</td>
                      <td className="plm-qty">
                        {p.qty} {p.unit}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {(bomRefs.length > 0 || (sapParents.length === 0 && usedProducts.length > 0)) && (
          <div className="cs-rel-chips" style={{ marginTop: sapParents.length > 0 ? 8 : 0 }}>
            {bomRefs.length > 0
              ? bomRefs.map((ref) => (
                  <button
                    key={`${ref.productId}-${ref.lvl}`}
                    type="button"
                    className="cs-rel-chip"
                    onClick={() => {
                      if (onSelectProductBom) {
                        onSelectProductBom(ref.productId, { label: ref.productName });
                      } else if (onJumpToProductTree) {
                        onJumpToProductTree(ref.productName);
                      }
                    }}
                  >
                    {ref.productName} ×{ref.qty}
                  </button>
                ))
              : usedProducts.map((u) => (
                  <button
                    key={u}
                    type="button"
                    className="cs-rel-chip"
                    onClick={() => onJumpToProductTree?.(u)}
                  >
                    {u}
                  </button>
                ))}
          </div>
        )}

        {!loadingWu && !hasAnyWhereUsed && (
          <div className="cs-node-meta">未在任何上级 BOM 中被引用（顶层成品或独立物料）</div>
        )}

        {whereUsed && whereUsed.ecnRefs.length > 0 && (
          <div className="cs-rel-chips" style={{ marginTop: 6 }}>
            {whereUsed.ecnRefs.map((ref) => (
              <button
                key={ref.id}
                type="button"
                className="cs-rel-chip"
                onClick={() => onSelectEcn?.(ref.id)}
              >
                {ref.id} · {ref.op}（{ref.status}）
              </button>
            ))}
          </div>
        )}
      </div>

      {part.history.length > 0 && (
        <div className="cs-node-row">
          <div className="cs-node-name">版本演进</div>
          <div className="plm-history-list">
            {part.history.map((h, i) => (
              <div className="plm-history-item" key={`${h.rev}-${i}`}>
                <span className="plm-rev">{h.rev}</span>
                <span>{h.summary}</span>
                <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{h.date}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
