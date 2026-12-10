import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Database } from '@nocobase/database';
import type { SeedResult } from './seed';
import { getVaultRootDir, resolveSafeStoragePath } from './vault-storage-adapter';

export async function seedPlmP2P3Collections(
  db: Database,
  result: SeedResult,
  resolveBundledDataPath: (fileName: string) => string,
  logger?: { info?(...args: unknown[]): void; warn?(...args: unknown[]): void },
): Promise<void> {
  // 3. Idempotent P2+P3 PLM collections seed (checks each table independently so existing prod DBs get demo rows ONLY when empty)
  const nowMs = Date.now();
  const daysFromNow = (d: number) => new Date(nowMs + d * 24 * 60 * 60 * 1000);

  const baselineCol = db.getCollection('rd_plm_bom_baselines');
  if (baselineCol && (await baselineCol.model.count()) === 0) {
    const rows = [
      {
        baseline_no: 'BL-EVT-20261015-001',
        product_id: 'DemoDevice-X1',
        material: 'DEMO-X1-001',
        name: 'DemoDevice-X1 EVT 工程样机冻结基线',
        stage_tag: 'EVT',
        plant: '1000',
        bom_key: '',
        snapshot_json: [
          { lvl: 0, sap: 'DEMO-X1-001', name: 'DemoDevice-X1 声暴露计整机总成', rev: 'A.2', qty: 1, unit: '套', parentSap: null },
          { lvl: 1, sap: 'DEMO-X1-010', name: '铝合金防爆外壳组件', rev: 'A.2', qty: 1, unit: '套', parentSap: 'DEMO-X1-001' },
          { lvl: 2, sap: '401-0082-001', name: 'O型氟橡胶密封圈 Ø24×1.8', rev: 'A.1', qty: 1, unit: '只', parentSap: 'DEMO-X1-010' },
          { lvl: 1, sap: '301-MIC-012', name: '1/2" 自由场测量传声器模组', rev: 'B.1', qty: 1, unit: '支', parentSap: 'DEMO-X1-001' },
          { lvl: 1, sap: 'DEMO-X1-030', name: '主控与信号处理 PCBA', rev: 'A.2', qty: 1, unit: '片', parentSap: 'DEMO-X1-001' },
        ],
        row_count: 5,
        frozen_by: '结构负责人',
        frozen_by_user_id: null,
        frozen_at: daysFromNow(-45),
        note: 'EVT 试装评审冻结，未含导热硅胶垫片与 T0 修模前壳',
      },
      {
        baseline_no: 'BL-DVT-20261201-002',
        product_id: 'DemoDevice-X1',
        material: 'DEMO-X1-001',
        name: 'DemoDevice-X1 DVT 设计验证基线',
        stage_tag: 'DVT',
        plant: '1000',
        bom_key: '',
        snapshot_json: [
          { lvl: 0, sap: 'DEMO-X1-001', name: 'DemoDevice-X1 声暴露计整机总成', rev: 'B.1', qty: 1, unit: '套', parentSap: null },
          { lvl: 1, sap: 'DEMO-X1-010', name: '铝合金防爆外壳组件', rev: 'A.3', qty: 1, unit: '套', parentSap: 'DEMO-X1-001' },
          { lvl: 2, sap: '401-0082-001', name: 'O型氟橡胶密封圈 Ø24×1.8', rev: 'A.1', qty: 2, unit: '只', parentSap: 'DEMO-X1-010' },
          { lvl: 2, sap: '402-0155-002', name: '导热硅胶垫片 20×20×1.5mm', rev: 'A.1', qty: 2, unit: '片', parentSap: 'DEMO-X1-010' },
          { lvl: 1, sap: '301-MIC-012', name: '1/2" 自由场测量传声器模组', rev: 'B.1', qty: 1, unit: '支', parentSap: 'DEMO-X1-001' },
          { lvl: 1, sap: 'DEMO-X1-030', name: '主控与信号处理 PCBA', rev: 'B.1', qty: 1, unit: '片', parentSap: 'DEMO-X1-001' },
        ],
        row_count: 6,
        frozen_by: '结构负责人',
        frozen_by_user_id: null,
        frozen_at: daysFromNow(-8),
        note: 'TR4A 冻结基线：双道密封圈升级 + 新增主控导热硅胶垫片',
      },
      {
        baseline_no: 'BL-DVT-20261205-003',
        product_id: 'DemoArray-A1',
        material: 'DEMO-A1-001',
        name: 'DemoArray-A1 声像派 DVT 冻结基线',
        stage_tag: 'DVT',
        plant: '1000',
        bom_key: '',
        snapshot_json: [
          { lvl: 0, sap: 'DEMO-A1-001', name: 'DemoArray-A1 声像派声学相机整机', rev: 'C.1', qty: 1, unit: '台', parentSap: null },
          { lvl: 1, sap: '301-ARR-208', name: '208 通道 MEMS 声学阵列板（CBB）', rev: 'C.2', qty: 1, unit: '块', parentSap: 'DEMO-A1-001' },
          { lvl: 1, sap: 'DEMO-A1-015', name: '碳纤维轻量阵列支架', rev: 'A.2', qty: 1, unit: '套', parentSap: 'DEMO-A1-001' },
        ],
        row_count: 3,
        frozen_by: '研发工程师',
        frozen_by_user_id: null,
        frozen_at: daysFromNow(-4),
        note: '208 通道阵列板 CBB 复用基线',
      },
    ];
    await baselineCol.model.bulkCreate(rows);
    result.counts.plmBaselines = rows.length;
    result.seededPlmP2P3 = true;
  }

  const partReqCol = db.getCollection('rd_plm_part_requests');
  if (partReqCol && (await partReqCol.model.count()) === 0) {
    const rows = [
      {
        request_no: 'PRQ-2026-0001',
        proposed_name: '超低功耗本安型防爆电池保护板',
        spec: '3.7V / 2200mAh · 双重过流保护 · Ex ib IIC T4',
        product_type: '9006',
        product_group: 'PCBA-PWR',
        base_unit: 'EA',
        reuse_grade: 'CBB 复用',
        similar_hits_json: [
          {
            sap: 'DEMO-X1-040',
            name: '采集与供电前端 PCBA',
            spec: '超低噪声本安供电前端',
            productType: 'HALB',
            unit: '片',
            lifecycle: '已发布',
            reuse: '专用件',
            score: 0.42,
          },
        ],
        generated_sap_code: '9006-PLM-0001',
        status: 'review',
        applicant: '硬件工程师',
        applicant_user_id: 'seed_role_ee',
        reviewer: null,
        reviewer_user_id: null,
        review_comment: null,
        created_at: daysFromNow(-2),
      },
      {
        request_no: 'PRQ-2026-0002',
        proposed_name: '工业级防水透气声学膜 Ø12mm',
        spec: 'ePTFE · IP67 · 声插损 < 0.8dB @ 1kHz',
        product_type: '9004',
        product_group: 'ACOUSTIC-MEM',
        base_unit: 'EA',
        reuse_grade: '优选标准件',
        similar_hits_json: [],
        generated_sap_code: '9004-PLM-0001',
        status: 'review',
        applicant: '结构负责人',
        applicant_user_id: 'seed_role_me_lead',
        reviewer: null,
        reviewer_user_id: null,
        review_comment: null,
        created_at: daysFromNow(-1),
      },
    ];
    await partReqCol.model.bulkCreate(rows);
    result.counts.plmPartRequests = rows.length;
    result.seededPlmP2P3 = true;
  }

  const ecrCol = db.getCollection('rd_plm_ecrs');
  if (ecrCol && (await ecrCol.model.count()) === 0) {
    const rows = [
      {
        ecr_no: 'ECR-2026-001',
        title: 'DemoDevice-X1 防爆前壳加强筋修模与双道 O 型圈密封升级',
        reason_type: '品质整改',
        target_materials_json: ['DEMO-X1-010', '401-0082-001'],
        affected_products_json: [
          {
            material: 'DEMO-X1-001',
            name: 'DemoDevice-X1 声暴露计整机总成',
            sourceSap: 'DEMO-X1-010',
            productType: '9001',
            safetyCertNos: ['CERT-2026-001'],
          },
        ],
        safety_impact_flag: true,
        mold_cost_est: 18500,
        obsolete_stock_est: 4200,
        cycle_days_est: 12,
        status: 'evaluating',
        converted_ecn_no: null,
        applicant: '结构负责人',
        applicant_user_id: 'seed_role_me_lead',
        evaluator: null,
        evaluator_user_id: null,
        eval_note: 'DVT 跌落及 IP65 喷淋测试发现卡扣间隙偏大，涉及防爆外壳安规关键件，需同步备案防爆结构复核',
        created_at: daysFromNow(-3),
      },
      {
        ecr_no: 'ECR-2026-002',
        title: '24-bit 低噪声 ADC 引入二供替代方案以降低交期风险',
        reason_type: '供应替代',
        target_materials_json: ['302-IC-2408'],
        affected_products_json: [
          {
            material: 'DEMO-X1-001',
            name: 'DemoDevice-X1 声暴露计整机总成',
            sourceSap: '302-IC-2408',
            productType: '9001',
          },
        ],
        safety_impact_flag: false,
        mold_cost_est: 0,
        obsolete_stock_est: 0,
        cycle_days_est: 10,
        status: 'approved',
        converted_ecn_no: null,
        applicant: '硬件工程师',
        applicant_user_id: 'u_seed_hw',
        evaluator: 'CCB 预审组',
        evaluator_user_id: 'u_seed_ccb',
        eval_note: '本底噪声与动态范围实测达标，可直接转为正式 ECN 扩充 AVL',
        created_at: daysFromNow(-5),
      },
    ];
    await ecrCol.model.bulkCreate(rows);
    result.counts.plmEcrs = rows.length;
    result.seededPlmP2P3 = true;
  }

  const materializeBundledStep = (
    bundledFileName: string,
    materializedKey: string,
    fallbackSeedKey: string,
    fallbackSize: number,
    fallbackSha: string,
  ) => {
    let sizeBytes = fallbackSize;
    let sha256 = fallbackSha;
    let storageKey = fallbackSeedKey;
    try {
      const vaultRoot = getVaultRootDir(process.env);
      const matPath = resolveSafeStoragePath(vaultRoot, materializedKey);
      let effectiveBuf: Buffer;
      if (existsSync(matPath)) {
        effectiveBuf = readFileSync(matPath);
      } else {
        const stepPath = resolveBundledDataPath(bundledFileName);
        effectiveBuf = readFileSync(stepPath);
        writeFileSync(matPath, effectiveBuf);
      }
      // Enforce physical 0444 read-only immutability on released sample STEP artifacts
      try {
        chmodSync(matPath, 0o444);
      } catch {
        // Ignore on filesystems without POSIX mode bits
      }
      sizeBytes = effectiveBuf.length;
      sha256 = createHash('sha256').update(effectiveBuf).digest('hex');
      storageKey = materializedKey;
    } catch {
      // Fall back to on-demand materialization during plmVaultDownload
    }
    return { sizeBytes, sha256, storageKey };
  };

  const isUniqueConstraintError = (err: unknown): boolean => {
    const e = err as Record<string, any> | null | undefined;
    if (!e || typeof e !== 'object') return false;
    const name = String(e.name ?? '');
    const code = String(e.code ?? e.original?.code ?? e.parent?.code ?? '');
    const msg = String(e.message ?? '');
    return (
      name === 'SequelizeUniqueConstraintError' ||
      code === '23505' ||
      code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      /unique constraint|duplicate key/i.test(msg)
    );
  };

  const vaultCol = db.getCollection('rd_plm_files');
  if (vaultCol && (await vaultCol.model.count()) === 0) {
    const demoX1Mat = materializeBundledStep(
      'sample-demo-x1.step',
      'seed-demo-x1-hsg-a3.step',
      'seed/DEMO_X1_HSG_A3.step',
      28121,
      '66deed75f2e24fa7ea258f12b2b664f563e51c7e0fcebf800ccec2d43aaec933',
    );

    const rows = [
      {
        file_id: 'VLT-20261201-DEMOX1A',
        sap_code: 'DEMO-X1-001',
        file_name: 'DemoDevice-X1_ASSY_B1.pdf',
        file_category: 'pdf_2d',
        cad_tool: 'SolidWorks',
        version: 'B.1',
        doc_master_id: 'DOC-DEMO-X1-001-ASSY',
        major_rev: 'B',
        minor_iter: 1,
        is_latest: true,
        superseded_by_file_id: null,
        ecn_no: null,
        mime_type: 'application/pdf',
        size_bytes: 245760,
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        storage_key: 'seed/DemoDevice-X1_ASSY_B1.pdf',
        lifecycle: '已发布',
        uploaded_by: '结构负责人',
        uploaded_by_user_id: null,
        uploaded_at: daysFromNow(-7),
        note: 'DVT 整机装配受控工程图（可外发）',
      },
      {
        file_id: 'VLT-20261201-DEMOX1B',
        sap_code: 'DEMO-X1-010',
        file_name: 'DEMO_X1_HSG_A3.step',
        file_category: 'step_3d',
        cad_tool: 'UG',
        version: 'A.3',
        doc_master_id: 'DOC-DEMO-X1-010-HSG',
        major_rev: 'A',
        minor_iter: 3,
        is_latest: true,
        superseded_by_file_id: null,
        ecn_no: null,
        mime_type: 'application/octet-stream',
        size_bytes: demoX1Mat.sizeBytes,
        sha256: demoX1Mat.sha256,
        storage_key: demoX1Mat.storageKey,
        lifecycle: '已发布',
        uploaded_by: '结构负责人',
        uploaded_by_user_id: null,
        uploaded_at: daysFromNow(-6),
        note: '铝合金防爆外壳 3D STEP 压铸模具发包基线（含主壳体、Ø24 传感器颈部、视窗边框、背面挂扣凸台）',
      },
      {
        file_id: 'VLT-20261204-DemoArray-A1C',
        sap_code: '301-ARR-208',
        file_name: 'DemoArray-A1_ARR208_GERBER_C2.zip',
        file_category: 'gerber',
        cad_tool: 'Cadence',
        version: 'C.2',
        doc_master_id: 'DOC-301-ARR-208-GERBER',
        major_rev: 'C',
        minor_iter: 2,
        is_latest: true,
        superseded_by_file_id: null,
        ecn_no: null,
        mime_type: 'application/zip',
        size_bytes: 912340,
        sha256: '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae',
        storage_key: 'seed/DemoArray-A1_ARR208_GERBER_C2.zip',
        lifecycle: '已发布',
        uploaded_by: '硬件工程师',
        uploaded_by_user_id: null,
        uploaded_at: daysFromNow(-4),
        note: '208 通道声学阵列板 8 层盲埋孔 Gerber 生产包',
      },
      {
        file_id: 'VLT-20261208-DemoDevice-X1W',
        sap_code: 'DEMO-X1-011',
        file_name: 'DEMO_X1_FRONT_T0_WIP.pdf',
        file_category: 'pdf_2d',
        cad_tool: 'UG',
        version: 'A.4-wip',
        doc_master_id: 'DOC-DEMO-X1-011-FRONT',
        major_rev: 'A',
        minor_iter: 4,
        is_latest: true,
        superseded_by_file_id: null,
        ecn_no: null,
        mime_type: 'application/pdf',
        size_bytes: 198400,
        sha256: '4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a',
        storage_key: 'seed/DEMO_X1_FRONT_T0_WIP.pdf',
        lifecycle: 'WIP',
        uploaded_by: '结构负责人',
        uploaded_by_user_id: null,
        uploaded_at: daysFromNow(-1),
        note: 'T0 修模草图（WIP 未发布，系统严禁纳入外发包）',
      },
    ];
    await vaultCol.model.bulkCreate(rows);
    result.counts.plmVaultFiles = rows.length;
    result.seededPlmP2P3 = true;
  }

  // Idempotent upgrade seed for additional multi-part 3D STEP models (runs even when rd_plm_files already has rows!)
  if (vaultCol) {
    const upgradeStepSeeds = [
      {
        file_id: 'VLT-20261202-DEMODAQB2',
        sap_code: 'DEMO-DAQ-001',
        file_name: 'DEMO_DAQ_GO_B2.step',
        doc_master_id: 'DOC-DEMO-DAQ-001-ASSY',
        major_rev: 'B',
        minor_iter: 2,
        version: 'B.2',
        cad_tool: 'SolidWorks',
        bundledFileName: 'sample-demo-daq.step',
        materializedKey: 'seed-demo-daq-go-b2.step',
        legacySeedKey: 'seed/DEMO_DAQ_GO_B2.step',
        fallbackSize: 66579,
        fallbackSha: '3a4170c052803880c2f0d16317c71fa156d104078298be8f703335738b316e81',
        uploaded_at: daysFromNow(-5),
        note: 'DemoDAQ-Go 便携数采仪整机 3D STEP（含铝合金机身、前 8 通道 BNC/IEPE 面板、侧边 USB-C/Wi-Fi 端盖及顶部状态视窗）',
      },
      {
        file_id: 'VLT-20261203-DEMOA1A3',
        sap_code: 'DEMO-A1-001',
        file_name: 'DEMO_A1_ARRAY_A3.step',
        doc_master_id: 'DOC-DEMO-A1-001-ARRAY',
        major_rev: 'A',
        minor_iter: 3,
        version: 'A.3',
        cad_tool: 'SolidWorks',
        bundledFileName: 'sample-demo-a1.step',
        materializedKey: 'seed-demo-a1-array-a3.step',
        legacySeedKey: 'seed/DEMO_A1_ARRAY_A3.step',
        fallbackSize: 49026,
        fallbackSha: '962b0d0b4e638909b342f730664508b32947af1fa2cb0443d5a33f20242b01e7',
        uploaded_at: daysFromNow(-3),
        note: 'DemoArray-A1 声像派声学相机整机 3D STEP（含八边形 208 通道阵列面板、光学镜头、主机身、后触控屏与握把总成）',
      },
    ];

    for (const spec of upgradeStepSeeds) {
      const existing = await vaultCol.model.findOne({ where: { file_id: spec.file_id } });
      if (existing) continue;
      const mat = materializeBundledStep(
        spec.bundledFileName,
        spec.materializedKey,
        spec.legacySeedKey,
        spec.fallbackSize,
        spec.fallbackSha,
      );
      try {
        await vaultCol.model.create({
          file_id: spec.file_id,
          sap_code: spec.sap_code,
          file_name: spec.file_name,
          file_category: 'step_3d',
          cad_tool: spec.cad_tool,
          version: spec.version,
          doc_master_id: spec.doc_master_id,
          major_rev: spec.major_rev,
          minor_iter: spec.minor_iter,
          is_latest: true,
          superseded_by_file_id: null,
          ecn_no: null,
          mime_type: 'application/octet-stream',
          size_bytes: mat.sizeBytes,
          sha256: mat.sha256,
          storage_key: mat.storageKey,
          lifecycle: '已发布',
          uploaded_by: '结构负责人',
          uploaded_by_user_id: null,
          uploaded_at: spec.uploaded_at,
          note: spec.note,
        });
        result.counts.plmVaultFiles += 1;
        result.seededPlmP2P3 = true;
      } catch (err) {
        // Multi-worker / concurrent restart safety: ignore unique key race if another worker just inserted this file_id
        if (isUniqueConstraintError(err)) {
          logger?.info?.(
            `[@soundworkbench/plugin-rd-workbench] Upgrade seed ${spec.file_id} already created concurrently, skipping.`,
          );
          continue;
        }
        throw err;
      }
    }
  }

  const pkgCol = db.getCollection('rd_plm_release_packages');
  if (pkgCol && (await pkgCol.model.count()) === 0) {
    const todayStr = new Date(nowMs).toISOString().slice(0, 10);
    const rows = [
      {
        pkg_no: 'PKG-2026-001',
        supplier_name: '华东精密压铸有限公司（示例）',
        sap_codes_json: ['DEMO-X1-001', 'DEMO-X1-010'],
        file_ids_json: ['VLT-20261201-DEMOX1A', 'VLT-20261201-DEMOX1B'],
        watermark_text: `华东精密压铸有限公司（示例） · ${todayStr} · 受控资料严禁外传`,
        expires_at: daysFromNow(14),
        download_count: 1,
        max_downloads: 5,
        status: 'active',
        created_by: '结构负责人',
        created_by_user_id: null,
        created_at: daysFromNow(-2),
        audit_log_json: [
          {
            downloadedAt: daysFromNow(-1).toISOString(),
            byUser: '采购外发专员',
            byUserId: null,
            ip: '10.10.2.18',
          },
        ],
      },
    ];
    await pkgCol.model.bulkCreate(rows);
    result.counts.plmReleasePackages = rows.length;
    result.seededPlmP2P3 = true;
  }

  const qualityCol = db.getCollection('rd_plm_quality_issues');
  if (qualityCol && (await qualityCol.model.count()) === 0) {
    const rows = [
      {
        issue_no: 'QIS-2026-001',
        title: 'DemoDevice-X1 高低温冲击后 IP65 喷淋出现微量渗水',
        project_work_item_id: 'DEMO-PROJ-001',
        material: 'DEMO-X1-010',
        stage: 'DVT',
        severity: 'S1严重',
        status: 'capa_pending',
        root_cause: '压铸前壳密封槽局部拔模角偏大 0.4°，单道 O 型圈压缩率不足 15%',
        capa_action: '修模收紧密封槽公差并升级为双道氟橡胶密封圈（ECR-2026-001）',
        linked_ecr_no: 'ECR-2026-001',
        linked_ecn_no: null,
        resolved_rev: null,
        owner_name: '结构负责人',
        reported_by_user_id: null,
        closed_at: null,
        created_at: daysFromNow(-5),
      },
      {
        issue_no: 'QIS-2026-002',
        title: 'DemoArray-A1 连续满载录像 2 小时主控温升超标 6°C',
        project_work_item_id: 'DEMO-PROJ-001',
        material: 'DEMO-X1-030',
        stage: 'DVT',
        severity: 'S2一般',
        status: 'analyzing',
        root_cause: 'RK3576 屏蔽罩与压铸壳体间导热路径接触热阻偏高',
        capa_action: '评估更换 6W/m·K 导热硅胶垫片并优化散热筋接触面积',
        linked_ecr_no: null,
        linked_ecn_no: null,
        resolved_rev: null,
        owner_name: '热设计工程师',
        reported_by_user_id: null,
        closed_at: null,
        created_at: daysFromNow(-2),
      },
      {
        issue_no: 'QIS-2026-003',
        title: 'DemoDAQ-Go 通道 4 IEPE 恒流源上电瞬态毛刺',
        project_work_item_id: '',
        material: 'DEMO-DAQ-AFE',
        stage: 'EVT',
        severity: 'S1严重',
        status: 'closed',
        root_cause: '前端缓启动 RC 时间常数偏小导致基准电压建立过快',
        capa_action: '调整缓启动电容至 10uF 并回归 500 次冷热启机测试通过',
        linked_ecr_no: null,
        linked_ecn_no: null,
        resolved_rev: 'B.1',
        owner_name: '模拟硬件工程师',
        reported_by_user_id: null,
        closed_at: daysFromNow(-10),
        created_at: daysFromNow(-20),
      },
    ];
    await qualityCol.model.bulkCreate(rows);
    result.counts.plmQualityIssues = rows.length;
    result.seededPlmP2P3 = true;
  }

  const certCol = db.getCollection('rd_plm_compliance_certs');
  if (certCol && (await certCol.model.count()) === 0) {
    const rows = [
      {
        cert_no: 'CERT-2026-001',
        cert_type: '防爆Ex',
        material: 'DEMO-X1-001',
        product_name: 'DemoDevice-X1 声暴露计',
        authority: '国家防爆电气产品质量检验检测中心（CQST）',
        issued_at: daysFromNow(-300),
        expires_at: daysFromNow(320),
        safety_critical: true,
        status: 'valid',
        file_id: 'VLT-20261201-DEMOX1A',
        note: 'Ex ib IIC T4 Gb 本安防爆认证（外壳与供电电路属安规关键件）',
      },
      {
        cert_no: 'CERT-2026-002',
        cert_type: '计量型式批准',
        material: 'DEMO-X1-001',
        product_name: 'DemoDevice-X1 声暴露计',
        authority: '浙江省市场监督管理局（CPA）',
        issued_at: daysFromNow(-680),
        expires_at: daysFromNow(42),
        safety_critical: true,
        status: 'expiring_soon',
        file_id: null,
        note: 'IEC 61252 个人声暴露计型式批准证书（距到期 < 90 天，请提前续证）',
      },
      {
        cert_no: 'CERT-2026-003',
        cert_type: 'CE',
        material: 'DEMO-A1-001',
        product_name: 'DemoArray-A1 声像派声学相机',
        authority: 'TÜV Rheinland',
        issued_at: daysFromNow(-180),
        expires_at: daysFromNow(540),
        safety_critical: false,
        status: 'valid',
        file_id: null,
        note: 'EN 61326-1 工业环境 EMC / CE 符合性声明',
      },
      {
        cert_no: 'CERT-2026-004',
        cert_type: 'RoHS',
        material: 'DEMO-DAQ-001',
        product_name: 'DemoDAQ-Go 便携数采仪',
        authority: 'SGS 通标标准技术服务',
        issued_at: daysFromNow(-90),
        expires_at: daysFromNow(275),
        safety_critical: false,
        status: 'valid',
        file_id: null,
        note: 'RoHS 2.0 十项有害物质检测报告',
      },
    ];
    await certCol.model.bulkCreate(rows);
    result.counts.plmComplianceCerts = rows.length;
    result.seededPlmP2P3 = true;
  }

  const reqCol = db.getCollection('rd_plm_requirements');
  if (reqCol && (await reqCol.model.count()) === 0) {
    const rows = [
      {
        req_no: 'RTM-001',
        record_type: 'rtm',
        product_id: 'DemoDevice-X1',
        material: 'DEMO-X1-001',
        title: '频率响应与线性动态范围满足 IEC 61252 1 级标准',
        category: '声学性能',
        spec_target: '20Hz~12.5kHz ±1.0dB，动态范围 55dB~140dB(A)',
        design_ref: 'DemoDevice-X1_ACOUSTIC_SPEC_B1',
        test_case_ref: 'TC-AC-001（消声室扫频实测）',
        test_result: 'pass',
        supplier_name: '',
        mpn: '',
        status: 'verified',
        owner_name: '声学测试工程师',
        note: '消声室 10 台样机全检通过',
        updated_at: daysFromNow(-6),
      },
      {
        req_no: 'RTM-002',
        record_type: 'rtm',
        product_id: 'DemoDevice-X1',
        material: 'DEMO-X1-010',
        title: '整机防尘防水等级达到 IP65 且通过 1.5m 六面跌落',
        category: '结构与环境',
        spec_target: 'GB/T 4208 IP65 喷淋 30min 无进水',
        design_ref: 'DEMO_X1_HSG_A3.step',
        test_case_ref: 'TC-ENV-012（IP65 喷淋+高低温循环）',
        test_result: 'fail',
        supplier_name: '',
        mpn: '',
        status: 'rework',
        owner_name: '结构负责人',
        note: '关联缺陷 QIS-2026-001，待双道密封圈修模后复测',
        updated_at: daysFromNow(-3),
      },
      {
        req_no: 'RTM-003',
        record_type: 'rtm',
        product_id: 'DemoArray-A1',
        material: '301-ARR-208',
        title: '208 通道 MEMS 阵列定位刷新率 ≥ 30fps @ 2kHz~60kHz',
        category: '算法与 FPGA',
        spec_target: '延迟 < 35ms，声源定位精度 ≤ 1.5°',
        design_ref: 'DemoArray-A1_ARR208_C2',
        test_case_ref: 'TC-ALG-008（多声源波束成形基准）',
        test_result: 'pass',
        supplier_name: '',
        mpn: '',
        status: 'verified',
        owner_name: '算法负责人',
        note: '实测 34fps，满足 PVT 准入',
        updated_at: daysFromNow(-4),
      },
      {
        req_no: 'RTM-004',
        record_type: 'rtm',
        product_id: 'DemoDevice-X1',
        material: 'DEMO-X1-001',
        title: '本安防爆电池连续工作续航 ≥ 24 小时',
        category: '电源与低功耗',
        spec_target: '25°C 满电连续采集记录 ≥ 24h',
        design_ref: 'DemoDevice-X1_PWR_SCH_B1',
        test_case_ref: 'TC-PWR-003（连续满载放电测试）',
        test_result: 'pending',
        supplier_name: '',
        mpn: '',
        status: 'in_progress',
        owner_name: '硬件工程师',
        note: 'DVT 第二轮低功耗固件待合入后复测',
        updated_at: daysFromNow(-1),
      },
      {
        req_no: 'AVLQ-001',
        record_type: 'avl_qual',
        product_id: 'DemoDevice-X1',
        material: '302-IC-2408',
        title: '24-bit 精密 ADC 国产二供替代验证（圣邦微 SGM58201）',
        category: '二供认证',
        spec_target: 'SNR ≥ 108dB，THD ≤ -100dB，引脚兼容',
        design_ref: 'EVB-ADC-2ND-V1',
        test_case_ref: 'AVL-RPT-2026-019',
        test_result: 'pass',
        supplier_name: '圣邦微电子（SG Micro）',
        mpn: 'SGM58201-24B',
        status: 'qualified_pending_approve',
        owner_name: '器件工程师',
        note: '温漂与信噪比测试已通过，等待批准正式入库 AVL',
        updated_at: daysFromNow(-2),
      },
      {
        req_no: 'AVLQ-002',
        record_type: 'avl_qual',
        product_id: 'DemoDevice-X1',
        material: '401-0082-001',
        title: '氟橡胶密封圈二供样品耐油耐老化验证',
        category: '二供认证',
        spec_target: '邵氏硬度 70±5A，-30°C~+150°C 压缩永久变形 < 12%',
        design_ref: 'DWG-401-0082-001',
        test_case_ref: 'AVL-RPT-2026-021',
        test_result: 'pending',
        supplier_name: '苏州瑞通密封件有限公司',
        mpn: 'FKM-2418-70A',
        status: 'testing',
        owner_name: '品质工程师',
        note: '72h 热老化试验进行中',
        updated_at: daysFromNow(-1),
      },
    ];
    await reqCol.model.bulkCreate(rows);
    result.counts.plmRequirements = rows.length;
    result.seededPlmP2P3 = true;
  }

  const markupCol = db.getCollection('rd_plm_file_markups');
  if (markupCol && (await markupCol.model.count()) === 0) {
    const rows = [
      {
        markup_no: 'MKP-2026-001',
        file_id: 'VLT-20261201-DEMOX1B',
        sap_code: 'DEMO-X1-010',
        title: '传感器颈部 Ø24 密封槽公差核对',
        comment:
          'DVT 跌落与 IP65 喷淋测试发现 Ø24 传感器颈部单道密封压缩率偏低，建议收紧槽底公差至 ±0.05mm 并预留双道氟橡胶 O 型圈位。',
        category: '尺寸核对',
        status: 'open',
        anchor_json: { x: 0, y: 54, z: 25 },
        camera_json: { pos: [68, 92, 112], target: [0, 54, 15] },
        linked_issue_no: 'QIS-2026-001',
        author_user_id: 'seed_role_me_lead',
        author_name: '结构负责人',
        resolved_by_user_id: null,
        resolved_at: null,
      },
      {
        markup_no: 'MKP-2026-002',
        file_id: 'VLT-20261201-DEMOX1B',
        sap_code: 'DEMO-X1-010',
        title: '背面防爆挂扣凸台与沉头螺钉间隙核验',
        comment:
          '背面挂扣安装凸台右侧壁厚 2.2mm，装配 M3 防爆沉头螺钉后与主板屏蔽罩间隙仅 0.8mm，建议评审外扩 1.5mm 或调整沉孔深度。',
        category: '装配干涉',
        status: 'open',
        anchor_json: { x: 18, y: -2, z: -5 },
        camera_json: { pos: [96, 26, -86], target: [8, -2, -5] },
        linked_issue_no: null,
        author_user_id: 'u_seed_me',
        author_name: '结构工程师',
        resolved_by_user_id: null,
        resolved_at: null,
      },
    ];
    await markupCol.model.bulkCreate(rows);
    result.counts.plmFileMarkups = rows.length;
    result.seededPlmP2P3 = true;
  }

}
