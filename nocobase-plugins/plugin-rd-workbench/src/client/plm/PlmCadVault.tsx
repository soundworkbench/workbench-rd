import React from 'react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  PlmCadFile,
  PlmPart,
  PlmReleasePackage,
  PlmVaultFile,
} from '../../shared/plm/index.js';
import { PlmVaultPanel, type PlmVaultPanelMode } from './PlmVaultPanel.js';

export type PlmVaultSubTab = PlmVaultPanelMode;

const VAULT_SUBTABS: Array<{ key: PlmVaultSubTab; label: string }> = [
  { key: 'vault', label: '受控电子仓' },
  { key: 'packages', label: '外发受控包' },
  { key: 'bridge', label: 'CAD 集成桥' },
];

const CAD_TOOLS = ['ALL', 'SolidWorks', 'UG', 'Cadence', 'Altium'] as const;
const LOCK_FILTERS = [
  { value: 'ALL', label: '全部' },
  { value: 'checked_out', label: '已检出' },
  { value: 'controlled', label: '已受控' },
] as const;

export interface PlmCadVaultProps {
  parts: PlmPart[];
  vaultFiles: PlmVaultFile[];
  releasePkgs: PlmReleasePackage[];
  subTab: PlmVaultSubTab;
  searchQuery: string;
  busyFileKey: string | null;
  loading?: boolean;
  onChangeSubTab: (next: PlmVaultSubTab) => void;
  onToggleLock: (part: PlmPart, file: PlmCadFile) => void;
  onSelectPart: (part: PlmPart) => void;
  onRefreshVault: () => void;
  onVaultFileUpdated: (file: PlmVaultFile) => void;
  onOpenUploadDrawer: (reviseTarget?: PlmVaultFile) => void;
  onOpenPreviewDrawer: (file: PlmVaultFile) => void;
  onOpen3dViewer?: (file: PlmVaultFile) => void;
  onOpenCreatePkgDrawer: () => void;
  onSelectPkg: (pkg: PlmReleasePackage) => void;
  onOpenCadImport: () => void;
  onToast?: (msg: string) => void;
}

interface FlatCadRow {
  part: PlmPart;
  file: PlmCadFile;
  isNative: boolean;
}

function usePillThumb(depKey: string) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rect, setRect] = useState({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const sync = () => {
      const box = containerRef.current;
      if (!box) return;
      const active = box.querySelector<HTMLElement>('.cs-tab-pill[data-state="active"]');
      if (!active) return;
      setRect({ left: active.offsetLeft, width: active.offsetWidth, ready: true });
    };
    sync();
    const raf = requestAnimationFrame(sync);
    window.addEventListener('resize', sync);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', sync);
    };
  }, [depKey]);

  return { containerRef, rect };
}

function isNativeCadFile(file: PlmCadFile): boolean {
  if (file.category === 'native') return true;
  return /\.(sldasm|sldprt|prt|dsn|brd|schdoc|pcbdoc|olb|intlib)$/i.test(file.fileName);
}

export function PlmCadVault({
  parts,
  vaultFiles,
  releasePkgs,
  subTab,
  searchQuery,
  busyFileKey,
  loading = false,
  onChangeSubTab,
  onToggleLock,
  onSelectPart,
  onRefreshVault,
  onVaultFileUpdated,
  onOpenUploadDrawer,
  onOpenPreviewDrawer,
  onOpen3dViewer,
  onOpenCreatePkgDrawer,
  onSelectPkg,
  onOpenCadImport,
  onToast,
}: PlmCadVaultProps) {
  const [vaultView, setVaultView] = useState<'files' | 'locks'>('files');
  const [toolFilter, setToolFilter] = useState<(typeof CAD_TOOLS)[number]>('ALL');
  const [lockFilter, setLockFilter] = useState<'ALL' | 'checked_out' | 'controlled'>('ALL');

  const subPill = usePillThumb(`vault-sub:${subTab}:${vaultFiles.length}:${releasePkgs.length}`);
  const toolPill = usePillThumb(`cad-tool:${toolFilter}:${vaultView}:${subTab}`);
  const lockPill = usePillThumb(`cad-lock:${lockFilter}:${vaultView}:${subTab}`);

  const query = searchQuery.trim().toLowerCase();

  const rows = useMemo<FlatCadRow[]>(() => {
    const list: FlatCadRow[] = [];
    for (const part of parts) {
      for (const file of part.files) {
        if (toolFilter !== 'ALL' && file.tool !== toolFilter && part.tool !== toolFilter) {
          continue;
        }
        if (lockFilter !== 'ALL' && file.lockState !== lockFilter) {
          continue;
        }
        if (query) {
          const hay =
            `${file.fileName} ${file.fileType} ${file.rev} ${part.sap} ${part.name} ${file.checkedOutBy ?? ''}`.toLowerCase();
          if (!hay.includes(query)) continue;
        }
        list.push({
          part,
          file,
          isNative: isNativeCadFile(file),
        });
      }
    }
    return list;
  }, [parts, toolFilter, lockFilter, query]);

  const checkedOutCount = useMemo(
    () =>
      parts.reduce(
        (acc, p) => acc + p.files.filter((f) => f.lockState === 'checked_out').length,
        0,
      ),
    [parts],
  );

  return (
    <section className="cs-sheet-panel cs-enter" data-plm-panel="cad">
      {/* 3-Way Sub-Pill: 受控电子仓 | 外发受控包 | CAD 集成桥 */}
      <div className="plm-bar plm-bar--subhead">
        <div className="plm-bar-left">
          <div className="cs-tabs-pill" ref={subPill.containerRef} data-plm-vault-subtab="true">
            {subPill.rect.ready && (
              <i
                className="cs-tab-pill-thumb"
                aria-hidden="true"
                style={{
                  width: `${subPill.rect.width}px`,
                  transform: `translate3d(${subPill.rect.left}px, 0, 0)`,
                }}
              />
            )}
            {VAULT_SUBTABS.map((t) => (
              <button
                key={t.key}
                type="button"
                className="cs-tab-pill"
                data-plm-subtab={t.key}
                data-state={subTab === t.key ? 'active' : 'inactive'}
                onClick={() => onChangeSubTab(t.key)}
              >
                {t.label}
                {t.key === 'vault' && vaultFiles.length > 0 && (
                  <span className="plm-facet-cnt">{vaultFiles.length}</span>
                )}
                {t.key === 'packages' && releasePkgs.length > 0 && (
                  <span className="plm-facet-cnt">{releasePkgs.length}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'vault' && (
          <div className="plm-bar-right">
            <div className="plm-seg-inline">
              <button
                type="button"
                className={`plm-seg-btn ${vaultView === 'files' ? 'is-active' : ''}`}
                onClick={() => setVaultView('files')}
              >
                电子仓文件
              </button>
              <button
                type="button"
                className={`plm-seg-btn ${vaultView === 'locks' ? 'is-active' : ''}`}
                onClick={() => setVaultView('locks')}
              >
                CAD 检入锁{checkedOutCount > 0 ? ` (${checkedOutCount})` : ''}
              </button>
            </div>
          </div>
        )}
      </div>

      {subTab === 'vault' && vaultView === 'locks' ? (
        <>
          <div className="plm-bar">
            <div className="plm-bar-left">
              <div className="cs-tabs-pill" ref={toolPill.containerRef} data-plm-vault-tool="true">
                {toolPill.rect.ready && (
                  <i
                    className="cs-tab-pill-thumb"
                    aria-hidden="true"
                    style={{
                      width: `${toolPill.rect.width}px`,
                      transform: `translate3d(${toolPill.rect.left}px, 0, 0)`,
                    }}
                  />
                )}
                {CAD_TOOLS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="cs-tab-pill"
                    data-plm-cad-filter-tool={t}
                    data-state={toolFilter === t ? 'active' : 'inactive'}
                    onClick={() => setToolFilter(t)}
                  >
                    {t === 'ALL' ? '全部' : t}
                  </button>
                ))}
              </div>
            </div>

            <div className="plm-bar-right">
              <div className="cs-tabs-pill" ref={lockPill.containerRef} data-plm-vault-lock="true">
                {lockPill.rect.ready && (
                  <i
                    className="cs-tab-pill-thumb"
                    aria-hidden="true"
                    style={{
                      width: `${lockPill.rect.width}px`,
                      transform: `translate3d(${lockPill.rect.left}px, 0, 0)`,
                    }}
                  />
                )}
                {LOCK_FILTERS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className="cs-tab-pill"
                    data-plm-lock-filter={opt.value}
                    data-state={lockFilter === opt.value ? 'active' : 'inactive'}
                    onClick={() => setLockFilter(opt.value)}
                  >
                    {opt.label}
                    {opt.value === 'checked_out' && checkedOutCount > 0
                      ? ` (${checkedOutCount})`
                      : ''}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading && rows.length === 0 ? (
            <div className="plm-empty">正在加载 CAD 检入锁定…</div>
          ) : (
            <div className="cs-table-wrap">
              <table className="cs-table" data-plm-table="cad">
                <thead>
                  <tr>
                    <th>图档名称与类型</th>
                    <th>归属物料</th>
                    <th>设计工具</th>
                    <th>版本</th>
                    <th>检入锁定状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="plm-empty">
                        当前筛选条件下无匹配受控图档
                      </td>
                    </tr>
                  ) : (
                    rows.map(({ part, file, isNative }) => {
                      const key = `${part.sap}:${file.fileName}`;
                      const isBusy = busyFileKey === key;
                      const isCheckedOut = file.lockState === 'checked_out';

                      return (
                        <tr
                          key={key}
                          className="is-click"
                          data-plm-cad-row={file.fileName}
                          data-plm-lock-state={file.lockState}
                          onClick={() => onSelectPart(part)}
                        >
                          <td>
                            <div className="plm-file-cell">
                              <span className="plm-file-name">{file.fileName}</span>
                              <span className="plm-file-sub">
                                <span
                                  className={`plm-cad-kind ${
                                    isNative ? 'plm-cad-kind--native' : 'plm-cad-kind--neutral'
                                  }`}
                                >
                                  {isNative ? '原生 CAD' : '受控派生'}
                                </span>
                                <span>{file.fileType}</span>
                              </span>
                            </div>
                          </td>
                          <td>
                            <strong>{part.name}</strong>
                            <small className="plm-code">{part.sap}</small>
                          </td>
                          <td>
                            <span className="plm-tool">{file.tool}</span>
                          </td>
                          <td>
                            <span className="plm-rev">{file.rev}</span>
                          </td>
                          <td>
                            {isCheckedOut ? (
                              <span className="cs-badge cs-badge--warning">
                                <i className="cs-dot" />
                                {file.checkedOutBy ? `${file.checkedOutBy} 检出` : '已检出'}
                              </span>
                            ) : (
                              <span className="cs-badge cs-badge--success">
                                <i className="cs-dot" />
                                已受控
                              </span>
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`cs-btn plm-btn-sm ${
                                isCheckedOut ? 'cs-btn--primary' : 'cs-btn--secondary'
                              }`}
                              data-plm-cad-lock-btn={file.fileName}
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleLock(part, file);
                              }}
                            >
                              {isBusy ? '处理中…' : isCheckedOut ? '检入升版' : '检出锁定'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <PlmVaultPanel
          mode={subTab}
          vaultFiles={vaultFiles}
          releasePkgs={releasePkgs}
          searchQuery={searchQuery}
          loading={loading}
          onRefreshVault={onRefreshVault}
          onFileUpdated={onVaultFileUpdated}
          onOpenUploadDrawer={onOpenUploadDrawer}
          onOpenPreviewDrawer={onOpenPreviewDrawer}
          onOpen3dViewer={onOpen3dViewer}
          onOpenCreatePkgDrawer={onOpenCreatePkgDrawer}
          onSelectPkg={onSelectPkg}
          onOpenCadImport={onOpenCadImport}
          onToast={onToast}
        />
      )}
    </section>
  );
}
